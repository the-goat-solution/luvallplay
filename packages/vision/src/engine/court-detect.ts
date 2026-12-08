// Automatic badminton court detection from one frame: no training, no
// field-of-view prior, runs in the browser (loaded on demand by the court
// picker, never by the app's first screen).
//
//  1. Line likelihood. A multi-scale ridge filter (a thin stripe that differs
//     from both its sides, relative to local brightness) on a 512-wide copy.
//     Works for white, yellow or dark paint on any floor colour and shrugs off
//     shadows and uneven light, which scale paint and floor alike.
//  2. Line segments. Ridge crests vote in a Hough space, once per candidate
//     lens curvature λ (points are undistorted first), then each peak is
//     re-fitted by total least squares.
//  3. Hypotheses. Lines are grouped into two families that meet at vanishing
//     points (the court's two directions). Each family is matched to the known
//     line spacings (5 lengthwise and 6 crosswise lines) through a 1-D
//     projective map, which uses three lines at a time and predicts the rest.
//     Two matched families give a floor homography; its rotation constraints
//     give the focal length (no prior; 10–150 mm equivalent allowed).
//  4. Verification. Every hypothesis is scored by how much of the projected
//     court paint lies on ridges (precision) and how much of the strong ridge
//     evidence the court explains (recall).
//  5. Refinement. Levenberg–Marquardt over focal length, 3-D pose and radial
//     distortion against the nearest ridge along every painted line, with
//     robust weights.
//  6. Confidence from how many painted lines are really there and how well
//     the model sits on them. Below the bar there is no suggestion at all.
//
// The result carries the same kind of data a person's taps give (CourtTap[],
// image point + court point), so the rest of the pipeline is unchanged.

import { COURT, applyHomography, fitHomography, type CourtTap, type Mat3, type Pt } from "../match-analyzer.ts";
import {
  crossings,
  equivalentFromFpx,
  FEQ_RANGE,
  focalFromHomography,
  fpxFromEquivalent,
  homographyOf,
  lineSamples,
  makePose,
  mulMat3,
  paintedLines,
  pixelToCourt,
  poseFromHomography,
  projectCourt,
  projectWorld,
  rodrigues,
  LINE_XS,
  LINE_YS,
  type PoseCamera,
  type V3,
} from "./court-camera.ts";
import { distort, fitCamera, makeLens, undistort, type CourtCamera } from "./lens.ts";

export type ImageLike = { data: Uint8ClampedArray | Uint8Array; width: number; height: number };

export type DetectOptions = {
  /** Width of the analysis copy (default 512). */
  workWidth?: number;
  /** Lens curvatures to try, division model (default 0, −0.1, −0.2, −0.3). */
  lambdas?: number[];
  /** Confidence needed to make a suggestion (default 0.6). */
  minConfidence?: number;
  /** Stop looking after this long (default 6000 ms). */
  budgetMs?: number;
  /** Replaces the hand-made line likelihood (e.g. a trained model): ridge strength per pixel of the analysis copy. */
  lineMap?: (rgb: Float32Array[], w: number, h: number) => Float32Array | null;
  /** Keep the intermediate results (for tests and the evaluation). */
  debug?: boolean;
  /** Progress notes (for tests and the evaluation). */
  log?: (line: string) => void;
};

export type AutoCourtPose = {
  /** Focal length in pixels of the full-size picture's width. */
  f: number;
  /** 35 mm-equivalent focal length. */
  feq: number;
  hfovDeg: number;
  lambda: number;
  height: number;
  pitchDeg: number;
  /** One standard deviation of ln f from the fit: large when the court is seen nearly square-on or only in part. */
  fSigma: number;
};

export type AutoCourt = {
  /** True only when the detection is trustworthy enough to show the person as a suggestion. */
  suggest: boolean;
  confidence: number;
  reason: "ok" | "no-court" | "low-confidence" | "too-dark";
  /** Court points for the pipeline (image px of the full-size picture), same shape as a person's taps. */
  taps: CourtTap[];
  /** Per tap: how far (px at 1920 wide) the model is from the paint around that point. */
  perPointError: number[];
  /** RMS of the model-to-paint distance over the whole court, px at 1920 wide. */
  rmsPx1920: number;
  /** The camera for the pipeline, fitted from `taps` the way manual taps are. */
  camera: CourtCamera | null;
  /** Which lens preset's λ prior `camera` was fitted with (so the lens setting can follow). */
  lensPreset: "wide" | "ultrawide";
  pose: AutoCourtPose | null;
  /** Painted lines as polylines in full-size image px (for the overlay), per painted line. */
  overlay: Pt[][];
  /** Painted lines found (of 11) in each direction: lengthwise, crosswise. */
  linesFound: [number, number];
  /** Share of the visible court paint that sits on a line in the picture. */
  precision: number;
  /** Which of the 2 mirror readings was chosen; the court is symmetric, so ends may need swapping by the person. */
  nearEnd: "y0" | "y1";
  ms: number;
  debug?: Record<string, unknown>;
};

// ── Pictures ──────────────────────────────────────────────────────────────

type Planes = { r: Float32Array; g: Float32Array; b: Float32Array; w: number; h: number; scale: number };

/** Box-averaged copy of the picture, `workWidth` wide, as three float planes. */
function downscale(img: ImageLike, workWidth: number): Planes {
  const W = img.width, H = img.height;
  const w = Math.min(W, workWidth);
  const scale = w / W;
  const h = Math.max(8, Math.round(H * scale));
  const r = new Float32Array(w * h), g = new Float32Array(w * h), b = new Float32Array(w * h);
  const sx = W / w, sy = H / h;
  const d = img.data;
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * sy), y1 = Math.max(y0 + 1, Math.min(H, Math.floor((y + 1) * sy)));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * sx), x1 = Math.max(x0 + 1, Math.min(W, Math.floor((x + 1) * sx)));
      let sr = 0, sg = 0, sb = 0;
      for (let yy = y0; yy < y1; yy++) {
        let o = (yy * W + x0) * 4;
        for (let xx = x0; xx < x1; xx++, o += 4) {
          sr += d[o];
          sg += d[o + 1];
          sb += d[o + 2];
        }
      }
      const n = (y1 - y0) * (x1 - x0);
      const i = y * w + x;
      r[i] = sr / n;
      g[i] = sg / n;
      b[i] = sb / n;
    }
  }
  return { r, g, b, w, h, scale: w / W };
}

function boxBlur(src: Float32Array, w: number, h: number, rad: number): Float32Array {
  if (rad <= 0) return src;
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  const n = 2 * rad + 1;
  for (let y = 0; y < h; y++) {
    let acc = 0;
    const row = y * w;
    for (let k = -rad; k <= rad; k++) acc += src[row + Math.min(w - 1, Math.max(0, k))];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = acc / n;
      acc += src[row + Math.min(w - 1, x + rad + 1)] - src[row + Math.max(0, x - rad)];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let k = -rad; k <= rad; k++) acc += tmp[Math.min(h - 1, Math.max(0, k)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = acc / n;
      acc += tmp[Math.min(h - 1, y + rad + 1) * w + x] - tmp[Math.max(0, y - rad) * w + x];
    }
  }
  return out;
}

type Ridge = {
  w: number;
  h: number;
  /** Ridge strength (contrast relative to local brightness). */
  r: Float32Array;
  /** Normal direction of the strongest response: 0 = x, 1 = (1,1), 2 = y, 3 = (−1,1). */
  ori: Uint8Array;
  /** Crest pixels (ridge maxima across the line), strongest first. */
  pts: Int32Array;
  total: number;
  thr: number;
};

const SCALES = [0, 1, 2, 4];
const NORMALS: [number, number][] = [[1, 0], [1, 1], [0, 1], [-1, 1]];

function computeRidge(p: Planes, external?: Float32Array | null): Ridge {
  const { w, h } = p;
  const N = w * h;
  // Bright stripes (paint lighter than its sides) and dark stripes (the gap between two bright lines
  // looks like one) are kept apart; the picture's own polarity then decides which count.
  const RB = new Float32Array(N), RD = new Float32Array(N);
  const OB = new Uint8Array(N), OD = new Uint8Array(N);
  for (const rad of SCALES) {
    const br = boxBlur(p.r, w, h, rad), bg = boxBlur(p.g, w, h, rad), bb = boxBlur(p.b, w, h, rad);
    const ds = 2 * rad + 2;
    const dd = Math.max(1, Math.round(ds * 0.7071 + 0.5));
    const offs: [number, number][] = [[ds, 0], [dd, dd], [0, ds], [-dd, dd]];
    const margin = ds + rad + 1;
    for (let k = 0; k < 4; k++) {
      const [ox, oy] = offs[k];
      const o = oy * w + ox;
      for (let y = margin; y < h - margin; y++) {
        for (let x = margin; x < w - margin; x++) {
          const i = y * w + x;
          const cr = br[i], cg = bg[i], cb = bb[i];
          const ar = br[i + o], ag = bg[i + o], ab = bb[i + o];
          const er = br[i - o], eg = bg[i - o], eb = bb[i - o];
          const dca = (Math.abs(cr - ar) + Math.abs(cg - ag) + Math.abs(cb - ab)) / 3;
          const dcb = (Math.abs(cr - er) + Math.abs(cg - eg) + Math.abs(cb - eb)) / 3;
          const dab = (Math.abs(ar - er) + Math.abs(ag - eg) + Math.abs(ab - eb)) / 3;
          const m = Math.min(dca, dcb) - 0.6 * dab;
          if (m <= 0) continue;
          const lum = (ar + ag + ab + er + eg + eb) / 6 + 20;
          const v = m / lum;
          const darker = (cr + cg + cb - (ar + ag + ab + er + eg + eb) / 2) / 3 < -2;
          if (darker) {
            if (v > RD[i]) {
              RD[i] = v;
              OD[i] = k;
            }
          } else if (v > RB[i]) {
            RB[i] = v;
            OB[i] = k;
          }
        }
      }
    }
  }
  const mass = (a: Float32Array) => {
    const top: number[] = [];
    for (let i = 0; i < N; i++) if (a[i] > 0.1) top.push(a[i]);
    top.sort((x, y) => y - x);
    let s = 0;
    for (let i = 0; i < Math.min(600, top.length); i++) s += top[i];
    return s;
  };
  const mb = mass(RB), md = mass(RD);
  const R = new Float32Array(N);
  const ori = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    if (mb >= 1.3 * md) {
      R[i] = RB[i];
      ori[i] = OB[i];
    } else if (md >= 1.3 * mb) {
      R[i] = RD[i];
      ori[i] = OD[i];
    } else if (RB[i] >= RD[i]) {
      R[i] = RB[i];
      ori[i] = OB[i];
    } else {
      R[i] = RD[i];
      ori[i] = OD[i];
    }
  }
  // A trained line map replaces the strength; the hand-made filter still says which way the line runs.
  if (external) for (let i = 0; i < N; i++) R[i] = external[i];
  return finishRidge(R, ori, w, h);
}

function finishRidge(R: Float32Array, ori: Uint8Array, w: number, h: number): Ridge {
  // Keep only crests: maxima across the line direction.
  const cand: number[] = [];
  const floor = 0.06;
  for (let y = 2; y < h - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      const i = y * w + x;
      const v = R[i];
      if (v < floor) continue;
      const [nx, ny] = NORMALS[ori[i]];
      const o = ny * w + nx;
      if (v >= R[i - o] && v > R[i + o]) cand.push(i);
    }
  }
  cand.sort((a, b) => R[b] - R[a]);
  const keep = Math.min(cand.length, 16000);
  const pts = Int32Array.from(cand.slice(0, keep));
  let total = 0;
  for (let k = 0; k < keep; k++) total += R[pts[k]];
  const thr = keep ? Math.min(0.12, Math.max(floor, R[pts[Math.min(keep - 1, 400)]] * 0.5)) : floor;
  return { w, h, r: R, ori, pts, total, thr };
}

// ── Straight lines ────────────────────────────────────────────────────────

type DLine = {
  /** Unit normal and offset in centred, undistorted analysis pixels: nx·x + ny·y = rho. */
  nx: number;
  ny: number;
  rho: number;
  /** Unit direction, a point on the line (middle of its extent), extent along the direction. */
  dx: number;
  dy: number;
  mx: number;
  my: number;
  t0: number;
  t1: number;
  len: number;
  support: number;
  rms: number;
};

function houghLines(rd: Ridge, lambda: number): DLine[] {
  const { w, h } = rd;
  const lens = makeLens(w, h, lambda);
  const n = rd.pts.length;
  const xs = new Float32Array(n), ys = new Float32Array(n), ws = new Float32Array(n);
  const ks = new Uint8Array(n);
  const cx = w / 2, cy = h / 2;
  const ref = rd.r[rd.pts[Math.min(n - 1, 200)]] || 1;
  for (let k = 0; k < n; k++) {
    const i = rd.pts[k];
    const p = lambda ? undistort(lens, { x: i % w, y: (i / w) | 0 }) : { x: i % w, y: (i / w) | 0 };
    xs[k] = p.x - cx;
    ys[k] = p.y - cy;
    ws[k] = 0.5 + Math.min(1, rd.r[i] / ref);
    ks[k] = rd.ori[i];
  }
  const diag = Math.hypot(w, h);
  const NT = 180;
  const NR = Math.ceil(diag * 1.3) | 1;
  const R0 = (NR - 1) / 2;
  const acc = new Float32Array(NT * NR);
  const cosT = new Float32Array(NT + 100), sinT = new Float32Array(NT + 100);
  for (let t = -50; t < NT + 50; t++) {
    cosT[t + 50] = Math.cos((t * Math.PI) / NT);
    sinT[t + 50] = Math.sin((t * Math.PI) / NT);
  }
  const SPAN = 30;
  const vote = (k: number, sign: number) => {
    const t0 = ks[k] * 45;
    for (let t = t0 - SPAN; t <= t0 + SPAN; t++) {
      const rho = xs[k] * cosT[t + 50] + ys[k] * sinT[t + 50];
      let ti = t, rr = rho;
      if (ti < 0) {
        ti += NT;
        rr = -rr;
      } else if (ti >= NT) {
        ti -= NT;
        rr = -rr;
      }
      const ri = Math.round(rr + R0);
      if (ri < 0 || ri >= NR) continue;
      acc[ti * NR + ri] += sign * ws[k];
    }
  };
  for (let k = 0; k < n; k++) vote(k, 1);
  const alive = new Uint8Array(n).fill(1);
  const minVotes = Math.max(14, 0.03 * diag);
  const out: DLine[] = [];
  // Cells in order of strength, each re-checked when its turn comes: the points of every fitted line are
  // taken out of the vote, so a second line a few pixels away (the court's lines are painted in close
  // pairs) gets its own peak instead of being merged into the first.
  const cells: number[] = [];
  for (let i = 0; i < acc.length; i++) if (acc[i] >= minVotes) cells.push(i);
  cells.sort((p, q) => acc[q] - acc[p]);
  const orig = Float32Array.from(cells, (c) => acc[c]);
  for (let ci = 0; ci < cells.length; ci++) {
    const bi = cells[ci];
    if (out.length >= 60) break;
    if (acc[bi] < minVotes || acc[bi] < 0.7 * orig[ci]) continue;
    const t = Math.floor(bi / NR), r = bi % NR;
    const th = (t * Math.PI) / NT;
    const fit = fitLine(xs, ys, ws, alive, n, Math.cos(th), Math.sin(th), r - R0);
    if (!fit) {
      acc[bi] = 0;
      continue;
    }
    for (const k of fit.inliers) {
      alive[k] = 0;
      vote(k, -1);
    }
    out.push(fit.line);
  }
  out.sort((a, b) => b.support - a.support);
  // Merge lines that are one line seen twice (a fit across the pair of painted lines 2 px apart).
  const uniq: DLine[] = [];
  for (const l of out) {
    const dup = uniq.some((u) => {
      const ang = Math.abs(u.dx * l.dy - u.dy * l.dx);
      if (ang > 0.026) return false;
      return Math.abs(u.nx * l.mx + u.ny * l.my - u.rho) < 2.8 || Math.abs(l.nx * u.mx + l.ny * u.my - l.rho) < 2.8;
    });
    if (!dup) uniq.push(l);
  }
  return uniq.slice(0, 36);
}

function fitLine(xs: Float32Array, ys: Float32Array, ws: Float32Array, alive: Uint8Array, n: number, nx: number, ny: number, rho: number): { line: DLine; inliers: number[] } | null {
  let cur = { nx, ny, rho };
  let inl: number[] = [];
  for (let it = 0; it < 4; it++) {
    const tol = it === 0 ? 2.2 : 1.4;
    inl = [];
    for (let k = 0; k < n; k++) if (alive[k] && Math.abs(cur.nx * xs[k] + cur.ny * ys[k] - cur.rho) < tol) inl.push(k);
    if (inl.length < 12) return null;
    let sw = 0, mx = 0, my = 0;
    for (const k of inl) {
      sw += ws[k];
      mx += ws[k] * xs[k];
      my += ws[k] * ys[k];
    }
    mx /= sw;
    my /= sw;
    let sxx = 0, sxy = 0, syy = 0;
    for (const k of inl) {
      const dx = xs[k] - mx, dy = ys[k] - my;
      sxx += ws[k] * dx * dx;
      sxy += ws[k] * dx * dy;
      syy += ws[k] * dy * dy;
    }
    const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    const dx = Math.cos(ang), dy = Math.sin(ang);
    cur = { nx: -dy, ny: dx, rho: -dy * mx + dx * my };
  }
  const dx = cur.ny, dy = -cur.nx;
  const items = inl.map((k) => ({ k, t: xs[k] * dx + ys[k] * dy })).sort((p, q) => p.t - q.t);
  // The longest stretch without a gap over 45 px (a line behind a player is still one line).
  let bestA = 0, bestB = 0, a = 0;
  for (let i = 1; i <= items.length; i++) {
    if (i === items.length || items[i].t - items[i - 1].t > 45) {
      if (items[i - 1].t - items[a].t > items[bestB].t - items[bestA].t) {
        bestA = a;
        bestB = i - 1;
      }
      a = i;
    }
  }
  const run = items.slice(bestA, bestB + 1);
  const t0 = run[0].t, t1 = run[run.length - 1].t;
  const len = t1 - t0;
  let sup = 0, sq = 0;
  for (const it of run) {
    sup += ws[it.k];
    const e = cur.nx * xs[it.k] + cur.ny * ys[it.k] - cur.rho;
    sq += e * e;
  }
  const rms = Math.sqrt(sq / run.length);
  const tm = (t0 + t1) / 2;
  const px = cur.nx * cur.rho + dx * tm, py = cur.ny * cur.rho + dy * tm;
  if (len < 28 || rms > 1.2 || run.length < 0.4 * len) return null;
  return { line: { nx: cur.nx, ny: cur.ny, rho: cur.rho, dx, dy, mx: px, my: py, t0, t1, len, support: sup, rms }, inliers: inl };
}

// ── Families and hypotheses ───────────────────────────────────────────────

type Family = { lines: number[]; weight: number };

/** Groups of lines whose extensions meet in one point (a vanishing point, possibly at infinity). */
function findFamilies(lines: DLine[]): Family[] {
  const M = lines.length;
  const sets = new Map<string, Family>();
  const tau = Math.sin((2.2 * Math.PI) / 180);
  for (let i = 0; i < M; i++) {
    for (let j = i + 1; j < M; j++) {
      const a = lines[i], b = lines[j];
      const v0 = -a.ny * b.rho + a.rho * b.ny;
      const v1 = -a.rho * b.nx + a.nx * b.rho;
      const v2 = a.nx * b.ny - a.ny * b.nx;
      if (Math.abs(v2) < 1e-9 && Math.abs(v0) + Math.abs(v1) < 1e-9) continue;
      const members: number[] = [];
      let wsum = 0;
      for (let k = 0; k < M; k++) {
        const l = lines[k];
        const Dx = v0 - v2 * l.mx, Dy = v1 - v2 * l.my;
        const dn = Math.hypot(Dx, Dy);
        if (dn < 1e-9) continue;
        if (Math.abs((Dx * l.dy - Dy * l.dx) / dn) <= tau) {
          members.push(k);
          wsum += l.support;
        }
      }
      if (members.length < 2) continue;
      sets.set(members.join(","), { lines: members, weight: wsum });
    }
  }
  const all = [...sets.values()].sort((p, q) => q.weight - p.weight);
  // Drop sets contained in a heavier one.
  const out: Family[] = [];
  for (const f of all) {
    if (out.some((g) => f.lines.every((k) => g.lines.includes(k)))) continue;
    out.push(f);
    if (out.length >= 6) break;
  }
  return out;
}

type FamilyHyp = { match: [number, number][]; score: number };

/** Mean direction of a family and the lines' coordinates along the perpendicular through the image centre. */
function transversal(lines: DLine[], idx: number[]): { t: Map<number, number>; ok: boolean } {
  let sx = 0, sy = 0;
  for (const k of idx) {
    const l = lines[k];
    // Doubled angle so opposite directions add up.
    sx += l.len * (l.dx * l.dx - l.dy * l.dy);
    sy += l.len * 2 * l.dx * l.dy;
  }
  const ang = 0.5 * Math.atan2(sy, sx);
  const dx = Math.cos(ang), dy = Math.sin(ang);
  const ex = -dy, ey = dx;
  const t = new Map<number, number>();
  for (const k of idx) {
    const l = lines[k];
    const den = l.nx * ex + l.ny * ey;
    if (Math.abs(den) < 0.12) continue;
    t.set(k, l.rho / den);
  }
  return { t, ok: t.size >= 2 };
}

function solve3(A: number[][], b: number[]): number[] | null {
  const M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < 3; c++) {
    let p = c;
    for (let r = c + 1; r < 3; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < 3; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k < 4; k++) M[r][k] -= f * M[c][k];
    }
  }
  return [M[0][3] / M[0][0], M[1][3] / M[1][1], M[2][3] / M[2][2]];
}

/**
 * Ways to read a family's lines as court lines at `pos` (metres). With three
 * or more lines, any three fix a 1-D projective map that predicts the others;
 * with two, every ordered pair of court lines is a hypothesis.
 */
function familyHypotheses(lines: DLine[], fam: Family, pos: number[], cap: number): FamilyHyp[] {
  const { t, ok } = transversal(lines, fam.lines);
  if (!ok) return [];
  const idx = fam.lines.filter((k) => t.has(k)).sort((a, b) => t.get(a)! - t.get(b)!);
  const out = new Map<string, FamilyHyp>();
  const wTot = idx.reduce((a, k) => a + lines[k].support, 0) || 1;
  const add = (match: [number, number][], resid = 0) => {
    const key = [...match].sort((a, b) => a[0] - b[0]).map((m) => m.join(":")).join(",");
    if (out.has(key)) return;
    let s = 0;
    for (const [k] of match) s += lines[k].support;
    out.set(key, { match, score: match.length + s / wTot - 0.6 * resid });
  };
  const n = idx.length;
  const np = pos.length;
  if (n >= 3) {
    for (let i = 0; i < n - 2; i++) {
      for (let j = i + 1; j < n - 1; j++) {
        for (let k = j + 1; k < n; k++) {
          const ts = [t.get(idx[i])!, t.get(idx[j])!, t.get(idx[k])!];
          for (let a = 0; a < np - 2; a++) {
            for (let b = a + 1; b < np - 1; b++) {
              for (let c = b + 1; c < np; c++) {
                for (const flip of [false, true]) {
                  const ps = flip ? [pos[c], pos[b], pos[a]] : [pos[a], pos[b], pos[c]];
                  const cs = flip ? [c, b, a] : [a, b, c];
                  // t = (A·p + B) / (C·p + 1)
                  const sol = solve3([[ps[0], 1, -ts[0] * ps[0]], [ps[1], 1, -ts[1] * ps[1]], [ps[2], 1, -ts[2] * ps[2]]], ts);
                  if (!sol) continue;
                  const pred = pos.map((p) => {
                    const den = sol[2] * p + 1;
                    return Math.abs(den) < 1e-9 ? NaN : (sol[0] * p + sol[1]) / den;
                  });
                  if (pred.some((v) => !Number.isFinite(v))) continue;
                  // The map must keep the order of the court lines.
                  let mono = 0;
                  for (let q = 1; q < np; q++) mono += Math.sign(pred[q] - pred[q - 1]);
                  if (Math.abs(mono) !== np - 1) continue;
                  const match: [number, number][] = [[idx[i], cs[0]], [idx[j], cs[1]], [idx[k], cs[2]]];
                  let resid = 0;
                  const used = new Set([idx[i], idx[j], idx[k]]);
                  for (let q = 0; q < np; q++) {
                    if (q === a || q === b || q === c) continue;
                    const neigh = [pred[q - 1], pred[q + 1]].filter((v) => v !== undefined);
                    const gap = Math.min(...neigh.map((v) => Math.abs(v - pred[q])));
                    const tol = Math.min(8, 2.5 + 0.04 * gap);
                    let best = -1, bd = tol;
                    for (let m = 0; m < n; m++) {
                      if (used.has(idx[m])) continue;
                      const d = Math.abs(t.get(idx[m])! - pred[q]);
                      if (d < bd) {
                        bd = d;
                        best = m;
                      }
                    }
                    if (best >= 0) {
                      used.add(idx[best]);
                      match.push([idx[best], q]);
                      resid += bd / tol;
                    }
                  }
                  add(match, resid);
                }
              }
            }
          }
        }
      }
    }
  }
  if (n < 3 || out.size < 3) {
    for (let i = 0; i < n - 1; i++) {
      for (let j = i + 1; j < n; j++) {
        for (let a = 0; a < np - 1; a++) {
          for (let b = a + 1; b < np; b++) {
            add([[idx[i], a], [idx[j], b]]);
            add([[idx[i], b], [idx[j], a]]);
          }
        }
      }
    }
  }
  return [...out.values()].sort((p, q) => q.score - p.score).slice(0, cap);
}

// ── Scoring against the ridge map ─────────────────────────────────────────

const SAMPLES = lineSamples(0.25);

type Score = { prec: number; raw: number; chance: number; recall: number; hits: number; inside: number; score: number };

class Scorer {
  mask: Uint8Array;
  rd: Ridge;
  constructor(rd: Ridge) {
    this.rd = rd;
    this.mask = new Uint8Array(rd.w * rd.h);
  }

  /** Is there a crest of matching direction within one pixel of (x, y)? */
  hit(x: number, y: number, nk: number): boolean {
    const { w, h, r, ori, thr } = this.rd;
    const xi = Math.round(x), yi = Math.round(y);
    if (xi < 2 || yi < 2 || xi >= w - 2 || yi >= h - 2) return false;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const i = (yi + dy) * w + xi + dx;
        if (r[i] >= thr) {
          const d = Math.abs(ori[i] - nk);
          if (d <= 1 || d === 3) return true;
        }
      }
    }
    return false;
  }

  /** Scores a court → picture mapping against the ridge map. */
  score(proj: Proj): Score {
    const { w, h, pts, r } = this.rd;
    this.mask.fill(0);
    let hits = 0, inside = 0, chanceHits = 0;
    const spX: number[] = [], spY: number[] = [];
    let prev: Pt | null = null;
    for (let s = 0; s < SAMPLES.length; s++) {
      const S = SAMPLES[s];
      const p = proj(S.p);
      const q = proj({ x: S.p.x + S.dir.x * 0.1, y: S.p.y + S.dir.y * 0.1 });
      if (!p || !q) {
        prev = null;
        continue;
      }
      if (prev && S.line === SAMPLES[s - 1].line) (S.dir.x ? spX : spY).push(Math.hypot(p.x - prev.x, p.y - prev.y));
      prev = p;
      if (p.x < 3 || p.y < 3 || p.x > w - 4 || p.y > h - 4) continue;
      inside++;
      // Normal direction of this line in the picture, as one of four.
      const tx = q.x - p.x, ty = q.y - p.y;
      const tn = Math.hypot(tx, ty) || 1;
      const ang = (Math.atan2(tx, -ty) + Math.PI * 4) % Math.PI; // normal angle in [0, π)
      const nk = Math.round(ang / (Math.PI / 4)) % 4;
      if (this.hit(p.x, p.y, nk)) hits++;
      // What chance would give: the same test a few pixels to the side of the line.
      const side = s % 2 ? 4.5 : -4.5;
      if (this.hit(p.x - (ty / tn) * side, p.y + (tx / tn) * side, nk)) chanceHits++;
      const xi = Math.round(p.x), yi = Math.round(p.y);
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) this.mask[(yi + dy) * w + xi + dx] = 1;
    }
    let explained = 0;
    for (let k = 0; k < pts.length; k++) if (this.mask[pts[k]]) explained += r[pts[k]];
    const recall = this.rd.total > 0 ? explained / this.rd.total : 0;
    const raw = inside ? hits / inside : 0;
    const chance = inside ? chanceHits / inside : 0;
    const prec = Math.max(0, (raw - chance) / Math.max(0.2, 1 - chance));
    // Pixels per 0.25 m of line: a court squeezed into a few pixels matches any clutter.
    const med = (a: number[]) => (a.length ? a.sort((m, n) => m - n)[a.length >> 1] : 0);
    const px = Math.min(med(spX), med(spY));
    const size = Math.min(1, Math.max(0, (px - 0.3) / 0.6));
    const score = prec * (0.3 + 0.7 * Math.min(1, recall / 0.55)) * Math.sqrt(Math.min(1, hits / 110)) * size;
    return { prec, raw, chance, recall, hits, inside, score };
  }
}

/** Court point → picture point (or null when behind the camera). */
type Proj = (p: Pt) => Pt | null;

// ── Refinement ────────────────────────────────────────────────────────────

type Corr = { P: Pt; nx: number; ny: number; qx: number; qy: number; line: number; wgt: number };

function bilinear(a: Float32Array, w: number, h: number, x: number, y: number): number {
  if (x < 0 || y < 0 || x >= w - 1 || y >= h - 1) return 0;
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = x - x0, fy = y - y0;
  const i = y0 * w + x0;
  return a[i] * (1 - fx) * (1 - fy) + a[i + 1] * fx * (1 - fy) + a[i + w] * (1 - fx) * fy + a[i + w + 1] * fx * fy;
}

function findCorrespondences(rd: Ridge, cam: PoseCamera, radius: number, minStrength: number): Corr[] {
  const { w, h, r } = rd;
  const out: Corr[] = [];
  for (const S of SAMPLES) {
    const p = projectCourt(cam, S.p);
    const q = projectCourt(cam, { x: S.p.x + S.dir.x * 0.1, y: S.p.y + S.dir.y * 0.1 });
    if (!p || !q) continue;
    if (p.x < 4 || p.y < 4 || p.x > w - 5 || p.y > h - 5) continue;
    let tx = q.x - p.x, ty = q.y - p.y;
    const tn = Math.hypot(tx, ty);
    if (tn < 1e-9) continue;
    tx /= tn;
    ty /= tn;
    const nx = -ty, ny = tx;
    let best = 0, bs = 0;
    for (let s = -radius; s <= radius + 1e-9; s += 0.5) {
      const v = bilinear(r, w, h, p.x + nx * s, p.y + ny * s) * (1 - 0.15 * Math.abs(s) / radius);
      if (v > bs) {
        bs = v;
        best = s;
      }
    }
    if (bs < minStrength) continue;
    out.push({ P: S.p, nx, ny, qx: p.x + nx * best, qy: p.y + ny * best, line: S.line, wgt: 1 });
  }
  return out;
}

const PSTEP = [1e-3, 3e-4, 3e-4, 3e-4, 2e-3, 2e-3, 2e-3, 2e-3];

function poseOf(base: PoseCamera, p: number[]): PoseCamera {
  return makePose(base.w, base.h, Math.exp(p[0]), mulMat3(rodrigues([p[1], p[2], p[3]]), base.R), [base.C[0] + p[4], base.C[1] + p[5], base.C[2] + p[6]], p[7]);
}

function residuals(base: PoseCamera, p: number[], corr: Corr[], out: Float64Array) {
  const cam = poseOf(base, p);
  for (let j = 0; j < corr.length; j++) {
    const c = corr[j];
    const q = projectCourt(cam, c.P);
    out[j] = q ? c.nx * (q.x - c.qx) + c.ny * (q.y - c.qy) : 30;
  }
  out[corr.length] = p[7] * 25; // gentle pull towards no distortion (it cannot be seen in a narrow view)
}

const huber = (r: number, c: number) => (Math.abs(r) < c ? 0.5 * r * r : c * (Math.abs(r) - 0.5 * c));

function solveSym(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-14) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      if (f === 0) continue;
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

type Refined = { cam: PoseCamera; fSigma: number };

function refine(rd: Ridge, start: PoseCamera, feqRange: [number, number]): Refined {
  let cam = start;
  let sigma = 1;
  const fMin = Math.log(fpxFromEquivalent(feqRange[0], start.w)), fMax = Math.log(fpxFromEquivalent(feqRange[1], start.w));
  for (const radius of [7, 5, 3.5, 2.5, 2]) {
    const corr = findCorrespondences(rd, cam, radius, rd.thr * 0.6);
    if (corr.length < 25) break;
    let p = [Math.log(cam.f), 0, 0, 0, 0, 0, 0, cam.lens.lambda];
    const base = cam;
    const n = corr.length + 1;
    const r0 = new Float64Array(n), r1 = new Float64Array(n);
    const cHub = Math.max(1.2, radius / 3);
    let mu = 1e-2;
    residuals(base, p, corr, r0);
    let cost = 0;
    for (let j = 0; j < n; j++) cost += huber(r0[j], cHub);
    for (let it = 0; it < 6; it++) {
      const J: Float64Array[] = [];
      for (let k = 0; k < 8; k++) {
        const pk = p.slice();
        pk[k] += PSTEP[k];
        residuals(base, pk, corr, r1);
        const col = new Float64Array(n);
        for (let j = 0; j < n; j++) col[j] = (r1[j] - r0[j]) / PSTEP[k];
        J.push(col);
      }
      const wts = new Float64Array(n);
      for (let j = 0; j < n; j++) wts[j] = Math.abs(r0[j]) < cHub ? 1 : cHub / Math.abs(r0[j]);
      const A: number[][] = Array.from({ length: 8 }, () => new Array(8).fill(0));
      const g = new Array(8).fill(0);
      for (let a = 0; a < 8; a++) {
        for (let b = a; b < 8; b++) {
          let s = 0;
          for (let j = 0; j < n; j++) s += wts[j] * J[a][j] * J[b][j];
          A[a][b] = A[b][a] = s;
        }
        let s = 0;
        for (let j = 0; j < n; j++) s += wts[j] * J[a][j] * r0[j];
        g[a] = s;
      }
      let improved = false;
      for (let tries = 0; tries < 6 && !improved; tries++) {
        const Ad = A.map((row, i) => row.map((v, j) => (i === j ? v * (1 + mu) + 1e-9 : v)));
        const delta = solveSym(Ad, g.map((v) => -v));
        if (!delta) {
          mu *= 10;
          continue;
        }
        const pn = p.map((v, i) => v + delta[i]);
        pn[0] = Math.min(fMax, Math.max(fMin, pn[0]));
        pn[7] = Math.min(0.12, Math.max(-0.5, pn[7]));
        const camN = poseOf(base, pn);
        if (camN.C[2] < 0.3) {
          mu *= 10;
          continue;
        }
        residuals(base, pn, corr, r1);
        let c1 = 0;
        for (let j = 0; j < n; j++) c1 += huber(r1[j], cHub);
        if (c1 < cost) {
          p = pn;
          cost = c1;
          r0.set(r1);
          mu = Math.max(1e-6, mu / 3);
          improved = true;
        } else mu *= 8;
      }
      if (!improved) break;
    }
    cam = poseOf(base, p);
    // Uncertainty of ln f from the last Gauss–Newton system.
    if (radius === 2) {
      const J: Float64Array[] = [];
      for (let k = 0; k < 8; k++) {
        const pk = p.slice();
        pk[k] += PSTEP[k];
        residuals(base, pk, corr, r1);
        const col = new Float64Array(n);
        for (let j = 0; j < n; j++) col[j] = (r1[j] - r0[j]) / PSTEP[k];
        J.push(col);
      }
      const A: number[][] = Array.from({ length: 8 }, () => new Array(8).fill(0));
      for (let a = 0; a < 8; a++) for (let b = 0; b < 8; b++) {
        let s = 0;
        for (let j = 0; j < n; j++) s += J[a][j] * J[b][j];
        A[a][b] = s + (a === b ? 1e-6 : 0);
      }
      const e0 = new Array(8).fill(0);
      e0[0] = 1;
      const col = solveSym(A, e0);
      let sq = 0;
      for (let j = 0; j < n; j++) sq += r0[j] * r0[j];
      const s2 = sq / Math.max(1, n - 8);
      sigma = col ? Math.sqrt(Math.max(0, col[0]) * Math.max(0.25, s2)) : 1;
    }
  }
  return { cam, fSigma: sigma };
}

// ── Putting it together ───────────────────────────────────────────────────

type Hyp = { H: Mat3; cam: PoseCamera; s: Score; lambda: number; canonical: boolean };

/** Court → picture through a floor homography (to undistorted pixels) and the lens. */
function homographyProj(H: Mat3, lambda: number, w: number, h: number): Proj {
  const lens = makeLens(w, h, lambda);
  const sign = H[6] * (COURT.width / 2) + H[7] * (COURT.length / 2) + H[8] < 0 ? -1 : 1;
  return (p) => {
    const d = sign * (H[6] * p.x + H[7] * p.y + H[8]);
    if (d < 1e-4) return null;
    const q = { x: (H[0] * p.x + H[1] * p.y + H[2]) / (sign * d), y: (H[3] * p.x + H[4] * p.y + H[5]) / (sign * d) };
    return lambda ? distort(lens, q) : q;
  };
}

function intersect(a: DLine, b: DLine): Pt | null {
  const det = a.nx * b.ny - a.ny * b.nx;
  if (Math.abs(det) < 1e-6) return null;
  return { x: (a.rho * b.ny - a.ny * b.rho) / det, y: (a.nx * b.rho - a.rho * b.nx) / det };
}

/** Candidate cameras for one lens curvature, best first. */
function hypothesesFor(rd: Ridge, lines: DLine[], lambda: number, scorer: Scorer, feqRange: [number, number], deadline: number, log?: (s: string) => void): Hyp[] {
  const w = rd.w, h = rd.h;
  if (lines.length < 4) return [];
  const fams = findFamilies(lines).filter((f) => f.lines.length >= 2);
  log?.(`λ=${lambda}: ${lines.length} lines, families ${fams.map((f) => f.lines.length).join("/")}`);
  const out: Hyp[] = [];
  const cx = w / 2, cy = h / 2;
  const fRange = feqRange;
  const tried = new Set<string>();
  for (let a = 0; a < fams.length; a++) {
    for (let b = 0; b < fams.length; b++) {
      if (a === b) continue;
      if (Date.now() > deadline) break;
      // Family a = lengthwise court lines (constant x), family b = crosswise (constant y).
      const fa = fams[a], fb = fams[b];
      const sa = new Set(fa.lines);
      const fbLines = fb.lines.filter((k) => !sa.has(k));
      if (fbLines.length < 2) continue;
      const ha = familyHypotheses(lines, fa, LINE_XS, 40);
      const hb = familyHypotheses(lines, { ...fb, lines: fbLines }, LINE_YS, 40);
      for (const x of ha) {
        for (const y of hb) {
          const src: Pt[] = [], dst: Pt[] = [];
          for (const [la, ca] of x.match) {
            for (const [lb, cb] of y.match) {
              const p = intersect(lines[la], lines[lb]);
              if (!p) continue;
              src.push({ x: LINE_XS[ca], y: LINE_YS[cb] });
              dst.push({ x: p.x + cx, y: p.y + cy });
            }
          }
          if (src.length < 4) continue;
          const H = fitHomography(src, dst);
          if (!H || H.some((v) => !Number.isFinite(v))) continue;
          // Reprojection of the line crossings.
          let sq = 0;
          for (let k = 0; k < src.length; k++) {
            const q = applyHomography(H, src[k]);
            sq += (q.x - dst[k].x) ** 2 + (q.y - dst[k].y) ** 2;
          }
          const rmsH = Math.sqrt(sq / src.length);
          if (!(rmsH < Math.max(3.5, 0.012 * Math.hypot(w, h)))) continue;
          const { f, cost } = focalFromHomography(H, w, h, fRange);
          if (!(cost < 0.2)) continue;
          const cam = poseFromHomography(H, w, h, f, lambda);
          if (!cam) continue;
          if (cam.C[2] > 40 || Math.hypot(cam.C[0] - COURT.width / 2, cam.C[1] - COURT.length / 2) > 70) continue;
          const key = H.map((v) => v.toFixed(3)).join(",");
          if (tried.has(key)) continue;
          tried.add(key);
          // Scored through the homography itself: it is accurate even when the focal length it implies is not.
          const s = scorer.score(homographyProj(H, lambda, w, h));
          if (s.score < 0.1) continue;
          out.push({ H, cam, s, lambda, canonical: cam.C[1] < COURT.net });
        }
      }
    }
  }
  out.sort((p, q) => q.s.score + (q.canonical ? 1e-3 : 0) - (p.s.score + (p.canonical ? 1e-3 : 0)));
  // Distinct poses only.
  const uniq: Hyp[] = [];
  for (const o of out) {
    if (uniq.some((u) => Math.abs(u.s.score - o.s.score) < 1e-9 && Math.abs(u.cam.C[0] - o.cam.C[0]) < 1e-3)) continue;
    uniq.push(o);
    if (uniq.length >= 6) break;
  }
  return uniq;
}

const smooth = (a: number, b: number, v: number) => {
  const x = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return x * x * (3 - 2 * x);
};

type Verdict = {
  confidence: number;
  prec: number;
  recall: number;
  rms: number;
  nx: number;
  ny: number;
  hitFlag: boolean[];
  resid: number[];
};

/** How much a fitted camera can be trusted, from the paint it explains. */
function verdict(rd: Ridge, scorer: Scorer, cam: PoseCamera, scale1920: number): Verdict {
  const s = scorer.score((p) => projectCourt(cam, p));
  const byLine = new Map<number, { inside: number; hit: number }>();
  const hitFlag: boolean[] = new Array(SAMPLES.length).fill(false);
  let inside = 0;
  for (let i = 0; i < SAMPLES.length; i++) {
    const p = projectCourt(cam, SAMPLES[i].p);
    if (!p || p.x < 4 || p.y < 4 || p.x > rd.w - 5 || p.y > rd.h - 5) continue;
    inside++;
    const e = byLine.get(SAMPLES[i].line) ?? { inside: 0, hit: 0 };
    e.inside++;
    byLine.set(SAMPLES[i].line, e);
  }
  let sq = 0;
  // Re-run the nearest-crest search per sample to get both the hit flag and the signed residual.
  const resid: number[] = new Array(SAMPLES.length).fill(NaN);
  for (let i = 0; i < SAMPLES.length; i++) {
    const S = SAMPLES[i];
    const p = projectCourt(cam, S.p);
    const q = projectCourt(cam, { x: S.p.x + S.dir.x * 0.1, y: S.p.y + S.dir.y * 0.1 });
    if (!p || !q || p.x < 4 || p.y < 4 || p.x > rd.w - 5 || p.y > rd.h - 5) continue;
    let tx = q.x - p.x, ty = q.y - p.y;
    const tn = Math.hypot(tx, ty) || 1;
    tx /= tn;
    ty /= tn;
    let best = 0, bs = 0;
    for (let o = -2.5; o <= 2.5 + 1e-9; o += 0.5) {
      const v = bilinear(rd.r, rd.w, rd.h, p.x - ty * o, p.y + tx * o);
      if (v > bs) {
        bs = v;
        best = o;
      }
    }
    if (bs >= rd.thr * 0.6) {
      hitFlag[i] = true;
      resid[i] = best;
      sq += best * best;
      byLine.get(S.line)!.hit++;
    }
  }
  const nHit = hitFlag.filter(Boolean).length;
  const prec = inside ? nHit / inside : 0;
  const rms = nHit ? Math.sqrt(sq / nHit) : 9;
  let nx = 0, ny = 0;
  const paint = paintedLines();
  byLine.forEach((e, li) => {
    if (e.inside >= 8 && e.hit / e.inside >= 0.6) {
      if (paint[li].axis === "x") nx++;
      else ny++;
    }
  });
  const rms1920 = rms * scale1920;
  const a = smooth(0.45, 0.85, prec);
  const b = smooth(0.2, 0.55, s.recall);
  const c = Math.exp(-((rms1920 / 5) ** 2));
  const d = Math.max(0.02, Math.min(1, (Math.min(nx, ny) - 2) / 1.5));
  const e = smooth(40, 110, nHit);
  const confidence = Math.pow(Math.max(0.02, a), 0.35) * Math.pow(Math.max(0.02, b), 0.15) * Math.pow(Math.max(0.02, c), 0.2) * Math.pow(d, 0.2) * Math.pow(Math.max(0.02, e), 0.1);
  return { confidence, prec, recall: s.recall, rms: rms1920, nx, ny, hitFlag, resid };
}

/** Finds the court in a picture. Never throws for a picture with no court: `suggest` is false then. */
export function detectCourt(img: ImageLike, opts: DetectOptions = {}): AutoCourt {
  const t0 = Date.now();
  const deadline = t0 + (opts.budgetMs ?? 6000);
  const minConf = opts.minConfidence ?? 0.6;
  const planes = downscale(img, opts.workWidth ?? 768);
  const { w, h } = planes;
  const feqRange = FEQ_RANGE;
  const empty = (reason: AutoCourt["reason"], conf = 0): AutoCourt => ({
    suggest: false, confidence: conf, reason, taps: [], perPointError: [], rmsPx1920: 0, camera: null, lensPreset: "wide", pose: null, overlay: [], linesFound: [0, 0], precision: 0, nearEnd: "y0", ms: Date.now() - t0,
  });
  let mean = 0;
  for (let i = 0; i < w * h; i += 7) mean += (planes.r[i] + planes.g[i] + planes.b[i]) / 3;
  mean /= Math.ceil((w * h) / 7);
  if (mean < 12) return empty("too-dark");

  const ext = opts.lineMap ? opts.lineMap([planes.r, planes.g, planes.b], w, h) : null;
  const rd = computeRidge(planes, ext);
  if (rd.pts.length < 150) return empty("no-court");
  const scorer = new Scorer(rd);
  const scale1920 = 1920 / w;

  let best: { cam: PoseCamera; fSigma: number; v: Verdict } | null = null;
  const considered: Hyp[] = [];
  // Lens curvature: the straight lines of the court are straightest, and so longest, at the right λ.
  const grid = opts.lambdas ?? [0, -0.04, -0.08, -0.12, -0.16, -0.2, -0.25, -0.3, -0.35];
  const tries = grid.map((lambda) => {
    const lines = houghLines(rd, lambda);
    let q = 0;
    for (const l of lines.slice(0, 10)) q += l.support;
    return { lambda, lines, q };
  });
  tries.sort((p, q) => q.q - p.q);
  opts.log?.(`λ ranking: ${tries.map((t) => t.lambda + ":" + t.q.toFixed(0)).join(" ")}`);
  for (const t of tries.slice(0, 3)) {
    if (Date.now() > deadline) break;
    const hyps = hypothesesFor(rd, t.lines, t.lambda, scorer, feqRange, deadline, opts.log);
    considered.push(...hyps);
    opts.log?.(`  hyps ${hyps.length}: ${hyps.map((x) => x.s.score.toFixed(2) + "/f" + equivalentFromFpx(x.cam.f, w).toFixed(0)).join(" ")}`);
    for (const hy of hyps.slice(0, 3)) {
      const rf = refine(rd, hy.cam, feqRange);
      const v = verdict(rd, scorer, rf.cam, scale1920);
      opts.log?.(`  refined score ${hy.s.score.toFixed(2)} -> conf ${v.confidence.toFixed(2)} prec ${v.prec.toFixed(2)} rec ${v.recall.toFixed(2)} rms ${v.rms.toFixed(1)} lines ${v.nx},${v.ny} feq ${equivalentFromFpx(rf.cam.f, w).toFixed(0)} lam ${rf.cam.lens.lambda.toFixed(2)}`);
      const canon = rf.cam.C[1] < COURT.net ? 0.002 : 0;
      if (!best || v.confidence + canon > best.v.confidence + (best.cam.C[1] < COURT.net ? 0.002 : 0)) best = { cam: rf.cam, fSigma: rf.fSigma, v };
    }
    // A clearly good answer on the straightest lens: no need to try the others.
    if (best && best.v.confidence > 0.8) break;
  }
  if (!best) return empty("no-court");

  // Canonical reading: the camera in the half of the court with y below the net.
  let cam = best.cam;
  if (cam.C[1] > COURT.net) {
    // The same picture read with the court turned half a turn: x → W − x, y → L − y.
    cam = rotateHalfTurn(cam);
  }
  const v = best.v;
  const toFull = 1 / planes.scale;
  const full = makePose(img.width, img.height, cam.f * toFull, cam.R, cam.C, cam.lens.lambda);
  const suggest = v.confidence >= minConf;

  // Taps: well-supported crossings, spread over the picture.
  const sup = crossingSupport(rd, cam, v);
  const chosen = pickTaps(sup, full);
  const taps: CourtTap[] = chosen.map((c) => ({ image: c.image, court: c.court }));
  const perPointError = chosen.map((c) => c.err * scale1920);
  const lambdaHat = cam.lens.lambda;
  const prior = lambdaHat < -0.09 ? -0.12 : 0;
  const camera = taps.length >= 4 ? fitCamera(taps, img.width, img.height, prior) : null;
  const overlay = paintedLines().map((l) => {
    const pts: Pt[] = [];
    const n = 24;
    for (let i = 0; i <= n; i++) {
      const s = l.from + ((l.to - l.from) * i) / n;
      const p = projectCourt(full, l.axis === "x" ? { x: l.at, y: s } : { x: s, y: l.at });
      if (p) pts.push(p);
    }
    return pts;
  });
  const result: AutoCourt = {
    suggest: suggest && taps.length >= 6 && !!camera,
    confidence: v.confidence,
    reason: suggest ? "ok" : v.confidence < 0.25 ? "no-court" : "low-confidence",
    taps,
    perPointError,
    rmsPx1920: v.rms,
    camera,
    lensPreset: prior < 0 ? "ultrawide" : "wide",
    pose: {
      f: full.f,
      feq: equivalentFromFpx(full.f, img.width),
      hfovDeg: (2 * Math.atan(img.width / (2 * full.f)) * 180) / Math.PI,
      lambda: lambdaHat,
      height: cam.C[2],
      pitchDeg: (-Math.asin(Math.max(-1, Math.min(1, cam.R[8]))) * 180) / Math.PI,
      fSigma: best.fSigma,
    },
    overlay,
    linesFound: [v.nx, v.ny],
    precision: v.prec,
    nearEnd: "y0",
    ms: Date.now() - t0,
  };
  if (opts.debug) result.debug = { cam, hyps: considered.length, full, lineCount: 0 };
  return result;
}

/** The same camera with the court's labelling turned half a turn (x → W − x, y → L − y; the court is symmetric). */
function rotateHalfTurn(cam: PoseCamera): PoseCamera {
  const Rz = [-1, 0, 0, 0, -1, 0, 0, 0, 1];
  return { ...cam, R: mulMat3(cam.R, Rz), C: [COURT.width - cam.C[0], COURT.length - cam.C[1], cam.C[2]] };
}

type TapCandidate = { court: Pt; image: Pt; err: number; support: number };

function crossingSupport(rd: Ridge, cam: PoseCamera, v: Verdict): TapCandidate[] {
  const out: TapCandidate[] = [];
  const cs = crossings();
  for (const c of cs) {
    const p = projectCourt(cam, c);
    if (!p || p.x < 4 || p.y < 4 || p.x > rd.w - 5 || p.y > rd.h - 5) continue;
    // Samples of the two lines that meet here, within 1.5 m.
    let n = 0, hit = 0, sq = 0;
    for (let i = 0; i < SAMPLES.length; i++) {
      const S = SAMPLES[i];
      if (Math.hypot(S.p.x - c.x, S.p.y - c.y) > 1.5) continue;
      const q = projectCourt(cam, S.p);
      if (!q || q.x < 4 || q.y < 4 || q.x > rd.w - 5 || q.y > rd.h - 5) continue;
      n++;
      if (v.hitFlag[i]) {
        hit++;
        sq += v.resid[i] * v.resid[i];
      }
    }
    if (n < 6 || hit / n < 0.55) continue;
    out.push({ court: c, image: p, err: Math.sqrt(sq / Math.max(1, hit)), support: hit / n });
  }
  return out;
}

/** Up to 12 crossings spread over the picture, outer corners first, in full-size image pixels. */
function pickTaps(cands: TapCandidate[], full: PoseCamera): TapCandidate[] {
  // Candidates were found in analysis pixels; the full-size camera gives their full-size positions.
  const pts = cands.map((c) => ({ ...c, image: projectCourt(full, c.court)! })).filter((c) => c.image);
  const chosen: TapCandidate[] = [];
  const isCorner = (p: Pt) => (p.x === 0 || p.x === COURT.width) && (p.y === 0 || p.y === COURT.length);
  for (const c of pts) if (isCorner(c.court)) chosen.push(c);
  const rest = pts.filter((c) => !chosen.includes(c));
  while (chosen.length < 12 && rest.length) {
    let bi = 0, bd = -1;
    rest.forEach((c, i) => {
      const d = chosen.length ? Math.min(...chosen.map((q) => Math.hypot(q.image.x - c.image.x, q.image.y - c.image.y))) : 1;
      if (d > bd) {
        bd = d;
        bi = i;
      }
    });
    chosen.push(rest.splice(bi, 1)[0]);
  }
  return chosen;
}

export { fpxFromEquivalent, pixelToCourt, projectWorld, homographyOf };

/** Pieces of the pipeline, exposed for the tests and the evaluation scripts. */
export const _internals = { downscale, computeRidge, houghLines, findFamilies, familyHypotheses, Scorer, refine, verdict, findCorrespondences };
