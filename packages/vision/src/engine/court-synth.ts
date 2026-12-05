// Synthetic court pictures with exact ground truth, for testing (and
// training) the court detector. Nothing here is real footage: it is a floor
// ray-cast through a pinhole camera and a division-model lens, painted with
// the court lines (anti-aliased analytically), then dirtied the way a hall
// dirties it: floor and line colours, lamps, glare, shadows, a net, players
// standing on lines, a neighbouring court, wall clutter, noise and blur.
//
// Everything is derived from one integer seed. Coordinates in `truth` are
// pixels of the rendered picture; multiply by `truth.to1920` for a 1920-wide
// equivalent.

import { COURT, type Pt } from "../match-analyzer.ts";
import {
  crossings,
  fpxFromEquivalent,
  lookAt,
  makePose,
  OUTER_CORNERS,
  paintedLines,
  projectCourt,
  projectWorld,
  type PaintedLine,
  type PoseCamera,
  type V3,
} from "./court-camera.ts";
import { undistort } from "./lens.ts";

export type SynthImage = { data: Uint8ClampedArray; width: number; height: number };

export type SceneKind = "court" | "tennis" | "basketball" | "grid" | "stripes";

export type SynthMeta = {
  kind: SceneKind;
  feq: number;
  lambda: number;
  camHeight: number;
  /** Camera tilt below the horizon, degrees. */
  pitchDeg: number;
  /** Direction of view relative to the court's length axis, degrees (0 = from behind a baseline, 90 = from the side). */
  azimuthDeg: number;
  floor: string;
  lineColour: string;
  light: "dark" | "normal" | "bright";
  glare: boolean;
  shadow: boolean;
  players: number;
  net: boolean;
  neighbour: boolean;
  /** Fraction of the 30 line crossings that are in the picture and not hidden. */
  visibleFrac: number;
  crop: "full" | "partial";
  noise: number;
  clean: boolean;
};

export type SynthTruth = {
  cam: PoseCamera;
  to1920: number;
  crossings: { court: Pt; image: Pt; visible: boolean }[];
  corners: { court: Pt; image: Pt }[];
};

export type SynthScene = { image: SynthImage; truth: SynthTruth; meta: SynthMeta; /** 1 where a court line is visible, 0 elsewhere (hidden lines and everything that is not a court line). */ lineMask: Float32Array };

export type SynthOptions = {
  w?: number;
  h?: number;
  /** 35 mm-equivalent focal length; random (13…120 mm, log-uniform) when omitted. */
  feq?: number;
  /** No nuisances: plain floor, even light, no one on the court, no net. */
  clean?: boolean;
  kind?: SceneKind;
  /** Force one nuisance on or off (otherwise random). */
  force?: Partial<{ light: SynthMeta["light"]; players: number; net: boolean; neighbour: boolean; glare: boolean; shadow: boolean; partial: boolean; floor: string }>;
};

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Rgb = [number, number, number];
const FLOORS: Record<string, { inner: Rgb; outer: Rgb; hall: Rgb; wood?: boolean }> = {
  green: { inner: [44, 112, 74], outer: [60, 90, 70], hall: [120, 118, 112] },
  blue: { inner: [48, 92, 150], outer: [38, 70, 120], hall: [150, 120, 90] },
  teal: { inner: [40, 130, 130], outer: [30, 100, 105], hall: [130, 120, 110] },
  red: { inner: [150, 70, 62], outer: [120, 60, 55], hall: [160, 130, 100] },
  grey: { inner: [118, 120, 126], outer: [100, 102, 108], hall: [140, 130, 120] },
  woodLight: { inner: [204, 164, 112], outer: [196, 156, 106], hall: [196, 156, 106], wood: true },
  woodDark: { inner: [150, 104, 68], outer: [142, 98, 64], hall: [142, 98, 64], wood: true },
  purple: { inner: [100, 70, 140], outer: [80, 56, 112], hall: [150, 130, 110] },
};
const LINE_COLOURS: Record<string, Rgb> = { white: [236, 236, 232], yellow: [232, 208, 66], pale: [196, 202, 208], cream: [224, 214, 190] };

function hash2(ix: number, iy: number): number {
  let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x: number, y: number): number {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy), b = hash2(ix + 1, iy), c = hash2(ix, iy + 1), d = hash2(ix + 1, iy + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/** Lines of the other floor markings used as "not a badminton court" scenes. */
function otherLines(kind: SceneKind, r: () => number): { lines: PaintedLine[]; centre: Pt; size: Pt } {
  const H = (y: number, a: number, b: number): PaintedLine => ({ axis: "y", at: y, from: a, to: b });
  const V = (x: number, a: number, b: number): PaintedLine => ({ axis: "x", at: x, from: a, to: b });
  if (kind === "tennis") {
    const W = 10.97, L = 23.77;
    return { lines: [V(0, 0, L), V(1.37, 0, L), V(W - 1.37, 0, L), V(W, 0, L), H(0, 0, W), H(L, 0, W), H(L / 2 - 6.4, 1.37, W - 1.37), H(L / 2 + 6.4, 1.37, W - 1.37), V(W / 2, L / 2 - 6.4, L / 2 + 6.4)], centre: { x: W / 2, y: L / 2 }, size: { x: W, y: L } };
  }
  if (kind === "basketball") {
    const W = 15, L = 28;
    return { lines: [V(0, 0, L), V(W, 0, L), H(0, 0, W), H(L, 0, W), H(L / 2, 0, W), V(W / 2 - 2.45, 0, 5.8), V(W / 2 + 2.45, 0, 5.8), H(5.8, W / 2 - 2.45, W / 2 + 2.45), V(W / 2 - 2.45, L - 5.8, L), V(W / 2 + 2.45, L - 5.8, L), H(L - 5.8, W / 2 - 2.45, W / 2 + 2.45)], centre: { x: W / 2, y: L / 2 }, size: { x: W, y: L } };
  }
  if (kind === "grid") {
    const s = 0.6 + r() * 0.8;
    const lines: PaintedLine[] = [];
    for (let k = -4; k <= 14; k++) lines.push(V(k * s, -4, 18));
    for (let k = -4; k <= 22; k++) lines.push(H(k * s, -4, 14));
    return { lines, centre: { x: 3, y: 7 }, size: { x: 6.1, y: 13.4 } };
  }
  // stripes: irregular parallel lines
  const lines: PaintedLine[] = [];
  let x = -2;
  while (x < 9) {
    lines.push(V(x, -2, 16));
    x += 0.5 + r() * 1.8;
  }
  return { lines, centre: { x: 3, y: 7 }, size: { x: 6.1, y: 13.4 } };
}

/** A random camera that looks at the court, with the field of view chosen by `feq`. */
function sampleCamera(r: () => number, w: number, h: number, feq: number, partial: boolean, centre: Pt, size: Pt) {
  const u = (a: number, b: number) => a + (b - a) * r();
  const side = r() < 0.28;
  const azimuth = side ? (r() < 0.5 ? -1 : 1) * u(52, 92) : u(-1, 1) * 30 * (0.4 + 0.6 * r());
  const phi = (azimuth * Math.PI) / 180;
  const z0 = r() < 0.5 ? u(1.3, 2.7) : r() < 0.7 ? u(2.7, 5) : u(5, 9);
  const m = partial ? u(0.45, 0.9) : u(0.85, 1.5);
  const latW = Math.abs(Math.cos(phi)) * size.x + Math.abs(Math.sin(phi)) * size.y;
  const halfDepth = Math.abs(Math.cos(phi)) * size.y * 0.5 + Math.abs(Math.sin(phi)) * size.x * 0.5;
  const dh = Math.min(34, Math.max(3.2, (latW * m * feq) / 36 + halfDepth));
  // Nobody films a court from the floor: at least a 7° look down.
  const z = Math.min(14, Math.max(z0, dh * Math.tan((7 * Math.PI) / 180)));
  const T: V3 = [centre.x + u(-0.8, 0.8) * (partial ? 2.5 : 1), centre.y + u(-1.5, 1.5) * (partial ? 2.2 : 1), 0];
  const C: V3 = [T[0] - dh * Math.sin(phi), T[1] - dh * Math.cos(phi), z];
  const roll = ((r() < 0.5 ? 0 : u(-2.5, 2.5)) * Math.PI) / 180;
  // A little pan/tilt away from the target, so the court is not always centred.
  const aim: V3 = [T[0] + u(-0.5, 0.5), T[1] + u(-0.8, 0.8), 0];
  const R = lookAt(C, aim, roll);
  const lambda = feq < 20 ? -u(0.05, 0.34) : feq < 30 ? -u(0, 0.14) : feq < 50 ? -u(0, 0.04) + u(0, 0.01) : u(-0.02, 0.01);
  const cam = makePose(w, h, fpxFromEquivalent(feq, w), R, C, lambda);
  const fwdZ = R[8]; // z component of the forward axis (negative when looking down)
  return { cam, azimuth, pitchDeg: (-Math.asin(fwdZ) * 180) / Math.PI };
}

export function renderScene(seed: number, opts: SynthOptions = {}): SynthScene {
  const r = mulberry32(seed * 7919 + 13);
  const u = (a: number, b: number) => a + (b - a) * r();
  const pick = <T,>(xs: T[]): T => xs[Math.floor(r() * xs.length) % xs.length];
  const w = opts.w ?? 960, h = opts.h ?? 540;
  const clean = !!opts.clean;
  const kind: SceneKind = opts.kind ?? "court";
  const feq = opts.feq ?? Math.exp(u(Math.log(13), Math.log(120)));
  const f = opts.force ?? {};

  const other = kind === "court" ? null : otherLines(kind, r);
  const lines = other ? other.lines : paintedLines();
  const centre = other ? other.centre : { x: COURT.width / 2, y: COURT.length / 2 };
  const size = other ? other.size : { x: COURT.width, y: COURT.length };
  const partial = f.partial ?? (!clean && r() < 0.3);

  // Camera that actually sees enough of the court.
  let cam!: PoseCamera, azimuth = 0, pitchDeg = 0;
  let visibleCount = 0;
  const cross = crossings();
  for (let attempt = 0; attempt < 30; attempt++) {
    const s = sampleCamera(r, w, h, feq, partial && attempt < 20, centre, size);
    cam = s.cam;
    azimuth = s.azimuth;
    pitchDeg = s.pitchDeg;
    visibleCount = 0;
    for (const c of cross) {
      const p = projectCourt(cam, c);
      if (p && p.x > 2 && p.x < w - 2 && p.y > 2 && p.y < h - 2) visibleCount++;
    }
    if (visibleCount >= (kind === "court" ? 12 : 6)) break;
  }

  // Look.
  const floorName = f.floor ?? pick(Object.keys(FLOORS));
  const fl = FLOORS[floorName];
  const lineName = pick(floorName.startsWith("wood") ? ["white", "white", "yellow", "cream"] : ["white", "white", "white", "yellow", "pale"]);
  const lineCol = LINE_COLOURS[lineName];
  const lineHalf = u(0.019, 0.03);
  const lightClass: SynthMeta["light"] = f.light ?? (clean ? "normal" : pick(["dark", "normal", "normal", "normal", "bright"]));
  const gain = lightClass === "dark" ? u(0.24, 0.45) : lightClass === "bright" ? u(1.15, 1.45) : u(0.7, 1.05);
  const lightTilt: [number, number] = clean ? [0, 0] : [u(-0.3, 0.3), u(-0.3, 0.3)];
  const glare = f.glare ?? (!clean && r() < 0.3);
  const shadow = f.shadow ?? (!clean && r() < 0.35);
  const noiseSigma = clean ? 1 : u(1.5, lightClass === "dark" ? 9 : 5);
  const blur = clean ? 0 : r() < 0.4 ? u(0.3, 0.8) : 0;
  const neighbourOn = kind === "court" && (f.neighbour ?? (!clean && r() < 0.25));
  const netOn = kind === "court" && (f.net ?? (!clean && r() < 0.6));
  const nPlayers = f.players ?? (clean ? 0 : r() < 0.35 ? 0 : Math.floor(u(1, 7)));
  const contrastLine = u(0.82, 1);
  const wallCol: Rgb = [u(70, 190), u(70, 190), u(70, 190)];
  const boardY = u(0.3, 0.45);
  const planks = u(0.07, 0.13);
  const plankPhase = u(0, 10);
  const noiseFreq = u(0.25, 0.6);

  const glares = glare ? Array.from({ length: Math.floor(u(1, 4)) }, () => ({ x: u(0.1, 0.9) * w, y: u(0.35, 0.95) * h, rad: u(0.05, 0.16) * w, a: u(60, 150) })) : [];
  const shadows = shadow ? Array.from({ length: Math.floor(u(1, 3)) }, () => ({ ang: u(0, Math.PI), off: u(-4, 8), wd: u(0.8, 3.5), depth: u(0.5, 0.8), cx: centre.x, cy: centre.y })) : [];

  // Pixel → court-floor coordinates.
  const N = w * h;
  const X = new Float32Array(N), Y = new Float32Array(N);
  const Rt = [cam.R[0], cam.R[3], cam.R[6], cam.R[1], cam.R[4], cam.R[7], cam.R[2], cam.R[5], cam.R[8]];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const p = cam.lens.lambda ? undistort(cam.lens, { x: x + 0.5, y: y + 0.5 }) : { x: x + 0.5, y: y + 0.5 };
      const dx = (p.x - w / 2) / cam.f, dy = (p.y - h / 2) / cam.f;
      const wz = Rt[6] * dx + Rt[7] * dy + Rt[8];
      if (wz >= -0.004) {
        X[i] = NaN;
        Y[i] = NaN;
        continue;
      }
      const s = -cam.C[2] / wz;
      X[i] = cam.C[0] + s * (Rt[0] * dx + Rt[1] * dy + Rt[2]);
      Y[i] = cam.C[1] + s * (Rt[3] * dx + Rt[4] * dy + Rt[5]);
    }
  }

  const rgb = new Float32Array(N * 3);
  const lineMask = new Float32Array(N);
  const hallBounds = { x0: centre.x - size.x / 2 - 7, x1: centre.x + size.x / 2 + 7, y0: centre.y - size.y / 2 - 6, y1: centre.y + size.y / 2 + 9 };
  const copies: Pt[] = [{ x: 0, y: 0 }];
  if (neighbourOn) {
    const gap = u(0.9, 2.2);
    const sgn = r() < 0.5 ? -1 : 1;
    copies.push({ x: sgn * (COURT.width + gap), y: u(-0.6, 0.6) });
    if (r() < 0.4) copies.push({ x: -sgn * (COURT.width + gap), y: u(-0.6, 0.6) });
  }
  const cover = (d: number, hw: number, fp: number) => {
    const v = (hw + fp / 2 - Math.abs(d)) / fp;
    return v <= 0 ? 0 : v >= 1 ? 1 : v;
  };
  const span = (t: number, a: number, b: number, fp: number) => {
    const lo = (t - a) / fp + 0.5, hi = (b - t) / fp + 0.5;
    const v = Math.min(lo, hi);
    return v <= 0 ? 0 : v >= 1 ? 1 : v;
  };
  const reach = other ? 6 : 1;
  const inner = other ? { x0: centre.x - size.x / 2, x1: centre.x + size.x / 2, y0: centre.y - size.y / 2, y1: centre.y + size.y / 2 } : { x0: 0, x1: COURT.width, y0: 0, y1: COURT.length };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const gx = x / w - 0.5, gy = y / h - 0.5;
      const lightF = Math.max(0.15, gain * (1 + lightTilt[0] * gx + lightTilt[1] * gy) * (1 - 0.35 * (gx * gx + gy * gy) * (clean ? 0 : 1)));
      const wx = X[i], wy = Y[i];
      let cr: number, cg: number, cb: number;
      if (Number.isNaN(wx) || wx < hallBounds.x0 || wx > hallBounds.x1 || wy < hallBounds.y0 || wy > hallBounds.y1) {
        // Wall or stands: a band of advertising boards, bright patches, a gradient.
        const t = y / h;
        const band = clean ? 0 : Math.abs(t - boardY) < 0.04 ? 0.55 : 0;
        const stripe = clean ? 0 : vnoise(x * 0.04, y * 0.12) * 0.35;
        cr = wallCol[0] * (0.55 + stripe + band);
        cg = wallCol[1] * (0.55 + stripe + band);
        cb = wallCol[2] * (0.55 + stripe + band);
        lineMask[i] = 0;
      } else {
        // Floor colour by zone.
        const inCourt = wx >= inner.x0 - 0.001 && wx <= inner.x1 + 0.001 && wy >= inner.y0 - 0.001 && wy <= inner.y1 + 0.001;
        const nearCourt = wx >= inner.x0 - 2.5 && wx <= inner.x1 + 2.5 && wy >= inner.y0 - 2.5 && wy <= inner.y1 + 2.5;
        let base = inCourt ? fl.inner : nearCourt ? fl.outer : fl.hall;
        let br = 1;
        if (fl.wood) {
          const idx = Math.floor((wx + plankPhase) / planks);
          br = 0.93 + 0.14 * hash2(idx, 7);
          const fr = (wx + plankPhase) / planks - idx;
          if (fr < 0.05 || fr > 0.95) br *= 0.8;
          const sy = Math.floor((wy + hash2(idx, 3) * 2) / 1.2);
          if (Math.abs(((wy + hash2(idx, 3) * 2) / 1.2) - sy) < 0.01) br *= 0.85;
        }
        br *= 0.96 + 0.08 * vnoise(wx * noiseFreq * 3, wy * noiseFreq * 3);
        cr = base[0] * br;
        cg = base[1] * br;
        cb = base[2] * br;
        // Footprint of this pixel on the floor.
        const xr = x + 1 < w ? X[i + 1] : X[i - 1], xd = y + 1 < h ? X[i + w] : X[i - w];
        const yr = x + 1 < w ? Y[i + 1] : Y[i - 1], yd = y + 1 < h ? Y[i + w] : Y[i - w];
        let fpx = Math.abs(xr - wx) + Math.abs(xd - wx), fpy = Math.abs(yr - wy) + Math.abs(yd - wy);
        if (!Number.isFinite(fpx) || fpx > 3) fpx = 3;
        if (!Number.isFinite(fpy) || fpy > 3) fpy = 3;
        fpx = Math.max(fpx, 0.004);
        fpy = Math.max(fpy, 0.004);
        let covAll = 0;
        let covMain = 0;
        for (let ci = 0; ci < copies.length; ci++) {
          const ox = copies[ci].x, oy = copies[ci].y;
          const lx = wx - ox, ly = wy - oy;
          if (!other && (lx < -0.3 || lx > COURT.width + 0.3 || ly < -0.3 || ly > COURT.length + 0.3)) continue;
          if (other && (lx < inner.x0 - reach || lx > inner.x1 + reach || ly < inner.y0 - reach || ly > inner.y1 + reach)) continue;
          let keep = 1;
          for (let k = 0; k < lines.length; k++) {
            const L = lines[k];
            let c: number;
            if (L.axis === "x") {
              if (Math.abs(lx - L.at) > lineHalf + fpx + 0.01) continue;
              c = cover(lx - L.at, lineHalf, fpx) * span(ly, L.from - lineHalf, L.to + lineHalf, fpy);
            } else {
              if (Math.abs(ly - L.at) > lineHalf + fpy + 0.01) continue;
              c = cover(ly - L.at, lineHalf, fpy) * span(lx, L.from - lineHalf, L.to + lineHalf, fpx);
            }
            keep *= 1 - c;
          }
          const cc = 1 - keep;
          covAll = 1 - (1 - covAll) * (1 - cc);
          if (ci === 0) covMain = cc;
        }
        if (covAll > 0) {
          const wear = clean ? 1 : 0.88 + 0.12 * vnoise(wx * 4 + 3, wy * 4);
          const a = Math.min(1, covAll * contrastLine * wear);
          cr = cr * (1 - a) + lineCol[0] * a;
          cg = cg * (1 - a) + lineCol[1] * a;
          cb = cb * (1 - a) + lineCol[2] * a;
        }
        lineMask[i] = covMain;
        // Shadows on the floor.
        let sh = 1;
        for (const S of shadows) {
          const d = (wx - S.cx) * Math.cos(S.ang) + (wy - S.cy) * Math.sin(S.ang) - S.off;
          const t = Math.max(0, Math.min(1, 1 - Math.abs(d) / S.wd));
          sh *= 1 - (1 - S.depth) * Math.min(1, t * 3);
        }
        cr *= sh;
        cg *= sh;
        cb *= sh;
      }
      let gl = 0;
      for (const G of glares) {
        const d2 = ((x - G.x) ** 2 + (y - G.y) ** 2) / (G.rad * G.rad);
        if (d2 < 9) gl += G.a * Math.exp(-d2);
      }
      rgb[i * 3] = cr * lightF + gl;
      rgb[i * 3 + 1] = cg * lightF + gl;
      rgb[i * 3 + 2] = cb * lightF + gl;
    }
  }

  // Net and players, far to near.
  type Item = { depth: number; draw: () => void };
  const items: Item[] = [];
  const alphaAt = (i: number, a: number) => {
    lineMask[i] *= 1 - a;
  };
  const blend = (i: number, c: Rgb, a: number) => {
    rgb[i * 3] = rgb[i * 3] * (1 - a) + c[0] * a;
    rgb[i * 3 + 1] = rgb[i * 3 + 1] * (1 - a) + c[1] * a;
    rgb[i * 3 + 2] = rgb[i * 3 + 2] * (1 - a) + c[2] * a;
    alphaAt(i, a);
  };
  const depthOf = (P: V3) => {
    const c = cam.R[6] * (P[0] - cam.C[0]) + cam.R[7] * (P[1] - cam.C[1]) + cam.R[8] * (P[2] - cam.C[2]);
    return c;
  };
  const fillPoly = (poly: Pt[], c: Rgb, a: number) => {
    let y0 = Infinity, y1 = -Infinity;
    for (const p of poly) {
      y0 = Math.min(y0, p.y);
      y1 = Math.max(y1, p.y);
    }
    for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(h - 1, Math.ceil(y1)); y++) {
      const yc = y + 0.5;
      const xs: number[] = [];
      for (let k = 0; k < poly.length; k++) {
        const p = poly[k], q = poly[(k + 1) % poly.length];
        if ((p.y <= yc && q.y > yc) || (q.y <= yc && p.y > yc)) xs.push(p.x + ((yc - p.y) / (q.y - p.y)) * (q.x - p.x));
      }
      xs.sort((m, n) => m - n);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        for (let x = Math.max(0, Math.round(xs[k])); x < Math.min(w, Math.round(xs[k + 1])); x++) blend(y * w + x, c, a);
      }
    }
  };
  const edge = (A: V3, B: V3, n = 20): Pt[] => {
    const out: Pt[] = [];
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const p = projectWorld(cam, [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t]);
      if (p) out.push(p);
    }
    return out;
  };
  const quad = (a: V3, b: V3, c: V3, d: V3) => [...edge(a, b), ...edge(b, c), ...edge(c, d), ...edge(d, a)];
  const capsule = (A: V3, B: V3, radius: number, c: Rgb, a = 1) => {
    const pa = projectWorld(cam, A), pb = projectWorld(cam, B);
    if (!pa || !pb) return;
    const dep = Math.max(0.5, depthOf([(A[0] + B[0]) / 2, (A[1] + B[1]) / 2, (A[2] + B[2]) / 2]));
    const rad = Math.max(0.6, (cam.f * radius) / dep);
    const x0 = Math.max(0, Math.floor(Math.min(pa.x, pb.x) - rad - 1)), x1 = Math.min(w - 1, Math.ceil(Math.max(pa.x, pb.x) + rad + 1));
    const y0 = Math.max(0, Math.floor(Math.min(pa.y, pb.y) - rad - 1)), y1 = Math.min(h - 1, Math.ceil(Math.max(pa.y, pb.y) + rad + 1));
    const vx = pb.x - pa.x, vy = pb.y - pa.y;
    const vv = vx * vx + vy * vy || 1;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const t = Math.max(0, Math.min(1, ((x + 0.5 - pa.x) * vx + (y + 0.5 - pa.y) * vy) / vv));
        const d = Math.hypot(x + 0.5 - (pa.x + vx * t), y + 0.5 - (pa.y + vy * t));
        const cov = Math.max(0, Math.min(1, rad - d + 0.5));
        if (cov > 0) blend(y * w + x, c, cov * a);
      }
    }
  };

  const netY = COURT.net;
  if (netOn) {
    items.push({
      depth: depthOf([centre.x, netY, 0.8]),
      draw: () => {
        const x0 = -0.55, x1 = COURT.width + 0.55;
        fillPoly(quad([x0, netY, 0.76], [x1, netY, 0.76], [x1, netY, 1.55], [x0, netY, 1.55]), [34, 34, 40], 0.5);
        fillPoly(quad([x0, netY, 1.47], [x1, netY, 1.47], [x1, netY, 1.55], [x0, netY, 1.55]), [240, 240, 240], 0.95);
        for (const px of [x0, x1]) capsule([px, netY, 0], [px, netY, 1.56], 0.025, [25, 25, 28]);
      },
    });
  }
  const skin: Rgb[] = [[230, 190, 160], [190, 140, 105], [120, 80, 55], [245, 205, 180]];
  for (let k = 0; k < nPlayers; k++) {
    const onLine = r() < 0.6;
    const px = onLine ? pick(paintedLines()).at * 0 + u(-0.5, COURT.width + 0.5) : u(-1.5, COURT.width + 1.5);
    const py = u(-1, COURT.length + 1);
    const shirt: Rgb = [u(20, 255), u(20, 255), u(20, 255)];
    const shorts: Rgb = r() < 0.5 ? [25, 25, 30] : [u(20, 255), u(20, 255), u(20, 255)];
    const sk = pick(skin);
    const lean = u(-0.25, 0.25), leanY = u(-0.25, 0.25);
    items.push({
      depth: depthOf([px, py, 0.9]),
      draw: () => {
        capsule([px - 0.12, py, 0.05], [px - 0.12 + lean * 0.3, py, 0.85], 0.075, sk);
        capsule([px + 0.12, py + leanY * 0.4, 0.05], [px + 0.12, py + leanY * 0.4, 0.85], 0.075, sk);
        capsule([px - 0.12, py, 0.0], [px - 0.12, py - 0.05, 0.04], 0.1, [245, 245, 245]);
        capsule([px + 0.12, py + leanY * 0.4, 0.0], [px + 0.12, py + leanY * 0.4 - 0.05, 0.04], 0.1, [245, 245, 245]);
        capsule([px, py, 0.8], [px + lean * 0.4, py + leanY * 0.2, 1.0], 0.2, shorts);
        capsule([px + lean * 0.4, py + leanY * 0.2, 1.0], [px + lean * 0.5, py + leanY * 0.3, 1.45], 0.22, shirt);
        capsule([px + lean * 0.5, py + leanY * 0.3, 1.45], [px + lean * 0.55 + 0.45 * Math.sign(lean || 1), py + leanY * 0.3, 1.9], 0.05, sk);
        capsule([px + lean * 0.55, py + leanY * 0.35, 1.62], [px + lean * 0.55, py + leanY * 0.35, 1.7], 0.11, sk);
      },
    });
  }
  items.sort((a, b) => b.depth - a.depth);
  for (const it of items) it.draw();

  // Optical blur, then sensor noise, then 8 bits.
  const out = new Uint8ClampedArray(N * 4);
  const rnd = mulberry32(seed * 31 + 5);
  const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(2 * Math.PI * rnd());
  const src = rgb;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      for (let c = 0; c < 3; c++) {
        let v = src[i * 3 + c];
        if (blur > 0 && x > 0 && y > 0 && x < w - 1 && y < h - 1) {
          const nb = (src[(i - 1) * 3 + c] + src[(i + 1) * 3 + c] + src[(i - w) * 3 + c] + src[(i + w) * 3 + c]) / 4;
          v = v * (1 - blur * 0.5) + nb * blur * 0.5;
        }
        out[i * 4 + c] = v + gauss() * noiseSigma;
      }
      out[i * 4 + 3] = 255;
    }
  }

  const to1920 = 1920 / w;
  const truthCross = cross.map((c) => {
    const p = projectCourt(cam, c)!;
    const inside = !!p && p.x > 3 && p.x < w - 3 && p.y > 3 && p.y < h - 3;
    let visible = inside;
    if (inside) {
      // Hidden when no line paint is visible within a pixel or two of it (a player stands there).
      let m = 0;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) m = Math.max(m, lineMask[Math.round(p.y + dy) * w + Math.round(p.x + dx)]);
      visible = m > 0.3;
    }
    return { court: c, image: p ?? { x: NaN, y: NaN }, visible };
  });
  const corners = OUTER_CORNERS.map((c) => ({ court: c, image: projectCourt(cam, c) ?? { x: NaN, y: NaN } }));
  const visCount = truthCross.filter((c) => c.visible).length;
  const cornersIn = corners.every((c) => c.image.x > 0 && c.image.x < w && c.image.y > 0 && c.image.y < h);

  return {
    image: { data: out, width: w, height: h },
    lineMask,
    truth: { cam, to1920, crossings: truthCross, corners },
    meta: {
      kind,
      feq,
      lambda: cam.lens.lambda,
      camHeight: cam.C[2],
      pitchDeg,
      azimuthDeg: azimuth,
      floor: floorName,
      lineColour: lineName,
      light: lightClass,
      glare,
      shadow,
      players: nPlayers,
      net: netOn,
      neighbour: neighbourOn,
      visibleFrac: visCount / cross.length,
      crop: cornersIn ? "full" : "partial",
      noise: noiseSigma,
      clean,
    },
  };
}
