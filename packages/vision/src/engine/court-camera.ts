// Geometry shared by the court detector and its synthetic renderer: the
// painted lines of a badminton court, a pinhole camera with an unknown focal
// length behind a division-model lens (the lens.ts one), and the maths that
// recovers focal length and pose from a floor homography without any
// field-of-view prior (principal point at the image centre, square pixels).
//
// World frame (the match-analyzer.ts one): x across the court, y along it,
// metres, z up. The camera frame is x right, y down, z forward (pixels).

import { COURT, type Mat3, type Pt } from "../match-analyzer.ts";
import { distort, makeLens, undistort, type Lens } from "./lens.ts";

export type V3 = [number, number, number];

/** X positions of the lines that run along the court (sidelines, singles sidelines, centre line). */
export const LINE_XS: number[] = [0, COURT.singlesInset, COURT.width / 2, COURT.width - COURT.singlesInset, COURT.width];
/** Y positions of the lines across the court (baselines, doubles long service, short service). */
export const LINE_YS: number[] = [0, COURT.longServiceDoubles, COURT.net - COURT.shortService, COURT.net + COURT.shortService, COURT.length - COURT.longServiceDoubles, COURT.length];

/** One painted line: constant x (runs along y) or constant y (runs across). */
export type PaintedLine = { axis: "x" | "y"; at: number; from: number; to: number };

/**
 * Every painted line, doubles and singles markings alike (the same paint serves
 * both games; singles only changes which lines count as out). The net is not paint.
 */
export function paintedLines(): PaintedLine[] {
  const { width: W, length: L, net, shortService: ss } = COURT;
  const out: PaintedLine[] = [];
  LINE_XS.forEach((x, i) => {
    if (i === 2) out.push({ axis: "x", at: x, from: 0, to: net - ss }, { axis: "x", at: x, from: net + ss, to: L });
    else out.push({ axis: "x", at: x, from: 0, to: L });
  });
  for (const y of LINE_YS) out.push({ axis: "y", at: y, from: 0, to: W });
  return out;
}

/** Court points `step` metres apart along every painted line, with the line's direction in the court. */
export function lineSamples(step = 0.2): { p: Pt; dir: Pt; line: number }[] {
  const out: { p: Pt; dir: Pt; line: number }[] = [];
  paintedLines().forEach((l, i) => {
    const n = Math.max(2, Math.round((l.to - l.from) / step));
    for (let k = 0; k <= n; k++) {
      const s = l.from + ((l.to - l.from) * k) / n;
      out.push(l.axis === "x" ? { p: { x: l.at, y: s }, dir: { x: 0, y: 1 }, line: i } : { p: { x: s, y: l.at }, dir: { x: 1, y: 0 }, line: i });
    }
  });
  return out;
}

/** Every crossing of a lengthwise and a crosswise painted line (30 points). */
export function crossings(): Pt[] {
  const out: Pt[] = [];
  for (const y of LINE_YS) for (const x of LINE_XS) out.push({ x, y });
  return out;
}

export const OUTER_CORNERS: Pt[] = [
  { x: 0, y: 0 },
  { x: COURT.width, y: 0 },
  { x: COURT.width, y: COURT.length },
  { x: 0, y: COURT.length },
];

// ── Small linear algebra ──────────────────────────────────────────────────

export function mul3v(R: number[], v: number[]): V3 {
  return [R[0] * v[0] + R[1] * v[1] + R[2] * v[2], R[3] * v[0] + R[4] * v[1] + R[5] * v[2], R[6] * v[0] + R[7] * v[1] + R[8] * v[2]];
}
export function mulMat3(A: number[], B: number[]): number[] {
  const o = new Array(9).fill(0);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) for (let k = 0; k < 3; k++) o[r * 3 + c] += A[r * 3 + k] * B[k * 3 + c];
  return o;
}
export const transpose3 = (R: number[]) => [R[0], R[3], R[6], R[1], R[4], R[7], R[2], R[5], R[8]];
const cross = (a: number[], b: number[]): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: number[]) => Math.hypot(a[0], a[1], a[2]);

/** Rotation matrix from a rotation vector (axis × angle). */
export function rodrigues(w: number[]): number[] {
  const th = norm(w);
  if (th < 1e-12) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const k = [w[0] / th, w[1] / th, w[2] / th];
  const c = Math.cos(th), s = Math.sin(th), v = 1 - c;
  return [
    c + k[0] * k[0] * v, k[0] * k[1] * v - k[2] * s, k[0] * k[2] * v + k[1] * s,
    k[1] * k[0] * v + k[2] * s, c + k[1] * k[1] * v, k[1] * k[2] * v - k[0] * s,
    k[2] * k[0] * v - k[1] * s, k[2] * k[1] * v + k[0] * s, c + k[2] * k[2] * v,
  ];
}

// ── The camera ─────────────────────────────────────────────────────────────

/** A pinhole camera (square pixels, principal point at the centre) behind a division-model lens. */
export type PoseCamera = {
  w: number;
  h: number;
  /** Focal length in pixels of this image's width. */
  f: number;
  /** World → camera rotation (row-major). */
  R: number[];
  /** Camera centre in the world, metres. */
  C: V3;
  lens: Lens;
};

export function makePose(w: number, h: number, f: number, R: number[], C: V3, lambda = 0): PoseCamera {
  return { w, h, f, R, C, lens: makeLens(w, h, lambda) };
}

/** World point → pixel through pinhole and lens; null behind (or very near) the camera. */
export function projectWorld(cam: PoseCamera, X: number[]): Pt | null {
  const c = mul3v(cam.R, [X[0] - cam.C[0], X[1] - cam.C[1], X[2] - cam.C[2]]);
  if (c[2] < 0.05) return null;
  const q = { x: cam.w / 2 + (cam.f * c[0]) / c[2], y: cam.h / 2 + (cam.f * c[1]) / c[2] };
  return cam.lens.lambda ? distort(cam.lens, q) : q;
}

/** Court point (on the floor) → pixel. */
export function projectCourt(cam: PoseCamera, p: Pt): Pt | null {
  return projectWorld(cam, [p.x, p.y, 0]);
}

/** Pixel → court point on the floor (null at or above the horizon). */
export function pixelToCourt(cam: PoseCamera, p: Pt): Pt | null {
  const u = cam.lens.lambda ? undistort(cam.lens, p) : p;
  const dc = [(u.x - cam.w / 2) / cam.f, (u.y - cam.h / 2) / cam.f, 1];
  const dw = mul3v(transpose3(cam.R), dc);
  if (dw[2] >= -1e-9) return null;
  const s = -cam.C[2] / dw[2];
  return { x: cam.C[0] + s * dw[0], y: cam.C[1] + s * dw[1] };
}

/** Court → undistorted image homography of a pose: K·[r1 r2 t]. */
export function homographyOf(cam: PoseCamera): Mat3 {
  const R = cam.R;
  const t = mul3v(R, [-cam.C[0], -cam.C[1], -cam.C[2]]);
  const M = [R[0], R[1], t[0], R[3], R[4], t[1], R[6], R[7], t[2]];
  const cx = cam.w / 2, cy = cam.h / 2, f = cam.f;
  const H = [
    f * M[0] + cx * M[6], f * M[1] + cx * M[7], f * M[2] + cx * M[8],
    f * M[3] + cy * M[6], f * M[4] + cy * M[7], f * M[5] + cy * M[8],
    M[6], M[7], M[8],
  ];
  return H.map((v) => v / H[8]);
}

/** The camera at `C` looking at `target` (world z up) with `roll` radians about the viewing axis. */
export function lookAt(C: number[], target: number[], roll = 0): number[] {
  const d = [target[0] - C[0], target[1] - C[1], target[2] - C[2]];
  const n = norm(d);
  const fz = d.map((v) => v / n);
  let rx = cross(fz, [0, 0, 1]);
  const nr = norm(rx);
  rx = nr < 1e-9 ? [1, 0, 0] : (rx.map((v) => v / nr) as V3);
  const ry = cross(fz, rx); // image "down"
  const c = Math.cos(roll), s = Math.sin(roll);
  const rx2 = rx.map((v, i) => c * v + s * ry[i]);
  const ry2 = ry.map((v, i) => -s * rx[i] + c * v);
  return [rx2[0], rx2[1], rx2[2], ry2[0], ry2[1], ry2[2], fz[0], fz[1], fz[2]];
}

// ── Focal length and pose from a homography ───────────────────────────────

/** Pixels of focal length for a 35 mm-equivalent focal length and the image width (36 mm frame width). */
export const fpxFromEquivalent = (feq: number, w: number) => (w * feq) / 36;
export const equivalentFromFpx = (f: number, w: number) => (36 * f) / w;
/** What the detector accepts: 10 mm (action-cam wide) to 150 mm (long tele), 35 mm equivalent. */
export const FEQ_RANGE: [number, number] = [10, 150];

/**
 * Focal length that makes the first two columns of K⁻¹H orthogonal and of
 * equal length (the rotation constraints of a floor homography), searched on
 * a log grid. `cost` is what is left over (0 = perfect). Where the court is
 * seen nearly square-on the constraint is weak: the caller then refines the
 * focal length against the painted lines instead.
 */
export function focalFromHomography(H: Mat3, w: number, h: number, range: [number, number] = FEQ_RANGE): { f: number; cost: number } {
  const cx = w / 2, cy = h / 2;
  const h1 = [H[0] - cx * H[6], H[3] - cy * H[6], H[6]];
  const h2 = [H[1] - cx * H[7], H[4] - cy * H[7], H[7]];
  const f0 = fpxFromEquivalent(range[0], w), f1 = fpxFromEquivalent(range[1], w);
  const cost = (f: number) => {
    const a = [h1[0] / f, h1[1] / f, h1[2]];
    const b = [h2[0] / f, h2[1] / f, h2[2]];
    const na = norm(a), nb = norm(b);
    if (na < 1e-12 || nb < 1e-12) return Infinity;
    const c = dot(a, b) / (na * nb);
    const r = Math.log(na / nb);
    return c * c + r * r;
  };
  const steps = 72;
  const ratio = Math.pow(f1 / f0, 1 / steps);
  let best = f0, bestC = Infinity;
  for (let i = 0; i <= steps; i++) {
    const f = f0 * Math.pow(ratio, i);
    const c = cost(f);
    if (c < bestC) {
      bestC = c;
      best = f;
    }
  }
  let a = Math.max(best / ratio, f0), b = Math.min(best * ratio, f1);
  const g = (Math.sqrt(5) - 1) / 2;
  for (let i = 0; i < 24; i++) {
    const c1 = b - g * (b - a), c2 = a + g * (b - a);
    if (cost(c1) < cost(c2)) b = c2;
    else a = c1;
  }
  const f = (a + b) / 2;
  return { f, cost: Math.min(bestC, cost(f)) };
}

/** Pose from the court → undistorted-image homography and a focal length; null if the camera would be under the floor. */
export function poseFromHomography(H: Mat3, w: number, h: number, f: number, lambda = 0): PoseCamera | null {
  const cx = w / 2, cy = h / 2;
  const h1 = [H[0] - cx * H[6], H[3] - cy * H[6], H[6]];
  const h2 = [H[1] - cx * H[7], H[4] - cy * H[7], H[7]];
  const h3 = [H[2] - cx * H[8], H[5] - cy * H[8], H[8]];
  const kinv = (v: number[]) => [v[0] / f, v[1] / f, v[2]];
  const a = kinv(h1), b = kinv(h2);
  const lam = 2 / (norm(a) + norm(b));
  let r1 = a.map((v) => v * lam);
  let r2 = b.map((v) => v * lam);
  let t = kinv(h3).map((v) => v * lam);
  if (t[2] < 0) {
    r1 = r1.map((v) => -v);
    r2 = r2.map((v) => -v);
    t = t.map((v) => -v);
  }
  const n1 = norm(r1);
  r1 = r1.map((v) => v / n1);
  const d12 = dot(r1, r2);
  r2 = r2.map((v, i) => v - d12 * r1[i]);
  const n2 = norm(r2);
  r2 = r2.map((v) => v / n2);
  const r3 = cross(r1, r2);
  const R = [r1[0], r2[0], r3[0], r1[1], r2[1], r3[1], r1[2], r2[2], r3[2]];
  const C = mul3v(transpose3(R), [-t[0], -t[1], -t[2]]);
  // A mirrored court (seen the wrong way round) puts the camera under the floor.
  if (!(C[2] > 0.2)) return null;
  return { w, h, f, R, C, lens: makeLens(w, h, lambda) };
}
