// Evaluation of the court detector on synthetic pictures (court-synth.ts):
// success rate and corner error per focal-length bucket and per nuisance.
// Synthetic only. Nothing here says how the detector does on real footage.

import { COURT, type Pt } from "../match-analyzer.ts";
import { crossings, OUTER_CORNERS } from "./court-camera.ts";
import { detectCourt, type DetectOptions } from "./court-detect.ts";
import { courtToImage } from "./lens.ts";
import { renderScene, type SceneKind, type SynthMeta, type SynthOptions } from "./court-synth.ts";

/** Focal-length buckets (35 mm equivalent) and what they stand for. */
export const FOCAL_BUCKETS: { name: string; lo: number; hi: number }[] = [
  { name: "13-18 mm (0.5x ultra-wide, action cam)", lo: 13, hi: 18 },
  { name: "18-28 mm (1x main camera)", lo: 18, hi: 28 },
  { name: "28-45 mm (1.5x-2x, tripod wide)", lo: 28, hi: 45 },
  { name: "45-75 mm (2x-3x)", lo: 45, hi: 75 },
  { name: "75-120 mm (3x-5x, zoomed tripod)", lo: 75, hi: 120 },
];

export type EvalRow = {
  seed: number;
  kind: SceneKind;
  meta: SynthMeta;
  bucket: number;
  accepted: boolean;
  confidence: number;
  /** Median over the four outer corners, px at 1920 wide (model projection vs truth, either end labelling). */
  cornerErr: number;
  /** Median over the line crossings in view, px at 1920 wide. */
  visErr: number;
  /** Worst crossing in view. */
  visMax: number;
  /** |ln(f_est / f_true)|. */
  fErr: number;
  /** The reading with the camera at the y = 0 end was chosen (only meaningful for views from behind a baseline). */
  endOk: boolean;
  ms: number;
};

/** Success = suggested and within the accuracy of a careful person's taps (10 px at 1920 wide). */
export const SUCCESS_PX = 10;
/** A suggestion this far off would be applied wrong if the person did not look: counted as a false accept. */
export const WRONG_PX = 30;

export function evalScene(seed: number, bucket: number, opts: SynthOptions = {}, detect: DetectOptions = {}): EvalRow {
  const b = FOCAL_BUCKETS[bucket];
  const r = (() => {
    // Deterministic focal length inside the bucket.
    let a = (seed * 2654435761) >>> 0;
    a = (Math.imul(a ^ (a >>> 15), 2246822519) >>> 0) / 4294967296;
    return Math.exp(Math.log(b.lo) + a * (Math.log(b.hi) - Math.log(b.lo)));
  })();
  const scene = renderScene(seed, { feq: r, ...opts });
  const t0 = Date.now();
  const det = detectCourt(scene.image, detect);
  const ms = Date.now() - t0;
  const base: EvalRow = { seed, kind: scene.meta.kind, meta: scene.meta, bucket, accepted: det.suggest, confidence: det.confidence, cornerErr: Infinity, visErr: Infinity, visMax: Infinity, fErr: Infinity, endOk: false, ms };
  if (!det.camera || !det.pose) return base;
  const cam = det.camera;
  const k = scene.truth.to1920;
  const err = (flip: boolean, pts: { court: Pt; image: Pt }[]) =>
    pts.map((c) => {
      const cc = flip ? { x: COURT.width - c.court.x, y: COURT.length - c.court.y } : c.court;
      const q = courtToImage(cam, cc);
      return Number.isFinite(q.x) ? Math.hypot(q.x - c.image.x, q.y - c.image.y) * k : 1e4;
    });
  const med = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];
  const corners = scene.truth.corners;
  const vis = scene.truth.crossings.filter((c) => c.visible);
  const e0 = { c: med(err(false, corners)), v: err(false, vis) };
  const e1 = { c: med(err(true, corners)), v: err(true, vis) };
  const flip = med(e1.v) < med(e0.v);
  const e = flip ? e1 : e0;
  base.cornerErr = e.c;
  base.visErr = vis.length ? med(e.v) : Infinity;
  base.visMax = vis.length ? Math.max(...e.v) : Infinity;
  base.fErr = Math.abs(Math.log(det.pose.f / scene.truth.cam.f));
  base.endOk = !flip;
  return base;
}

export const isSuccess = (r: EvalRow) => r.accepted && r.visErr <= SUCCESS_PX;
export const isWrong = (r: EvalRow) => r.accepted && r.visErr > WRONG_PX;

const median = (a: number[]) => (a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : NaN);
const pct = (n: number, d: number) => (d ? `${((100 * n) / d).toFixed(0)}%` : "-");
const fmt = (v: number) => (Number.isFinite(v) ? v.toFixed(1) : "-");

type Group = { name: string; rows: EvalRow[] };

function line(g: Group): string {
  const n = g.rows.length;
  const ok = g.rows.filter(isSuccess);
  const acc = g.rows.filter((r) => r.accepted);
  const wrong = g.rows.filter(isWrong);
  return `| ${g.name} | ${n} | ${pct(ok.length, n)} | ${pct(acc.length, n)} | ${pct(wrong.length, n)} | ${fmt(median(ok.map((r) => r.cornerErr)))} | ${fmt(median(ok.map((r) => r.visErr)))} | ${ok.length ? (100 * median(ok.map((r) => r.fErr))).toFixed(0) + "%" : "-"} | ${(median(g.rows.map((r) => r.ms)) / 1000).toFixed(1)} |`;
}

const HEADER = "| group | n | success | suggested | wrong (>30 px) | median corner err px | median landmark err px | median f err | median s |\n|---|---:|---:|---:|---:|---:|---:|---:|---:|";

/** Markdown tables of the results. Error columns are over the successes only (a failure has no usable error). */
export function summarise(rows: EvalRow[]): string {
  const courts = rows.filter((r) => r.kind === "court");
  const out: string[] = [];
  const table = (title: string, groups: Group[]) => out.push(`### ${title}\n\n${HEADER}\n${groups.filter((g) => g.rows.length).map(line).join("\n")}\n`);
  table("All court scenes", [{ name: "all", rows: courts }]);
  table("By focal length", FOCAL_BUCKETS.map((b, i) => ({ name: b.name, rows: courts.filter((r) => r.bucket === i) })));
  table("By lighting", (["dark", "normal", "bright"] as const).map((l) => ({ name: l, rows: courts.filter((r) => r.meta.light === l) })));
  const occ = (r: EvalRow) => r.meta.players + (r.meta.net ? 2 : 0);
  table("By occlusion (players on court, net counts as 2)", [
    { name: "none", rows: courts.filter((r) => occ(r) === 0) },
    { name: "net only", rows: courts.filter((r) => r.meta.net && r.meta.players === 0) },
    { name: "1-3 players", rows: courts.filter((r) => r.meta.players >= 1 && r.meta.players <= 3) },
    { name: "4+ players", rows: courts.filter((r) => r.meta.players >= 4) },
  ]);
  table("By crop", [
    { name: "whole court in frame", rows: courts.filter((r) => r.meta.crop === "full") },
    { name: "partial court (a corner out of frame)", rows: courts.filter((r) => r.meta.crop === "partial") },
  ]);
  table("Other nuisances", [
    { name: "clean (no nuisance)", rows: courts.filter((r) => r.meta.clean) },
    { name: "wood floor (plank seams)", rows: courts.filter((r) => r.meta.floor.startsWith("wood")) },
    { name: "neighbouring court", rows: courts.filter((r) => r.meta.neighbour) },
    { name: "glare", rows: courts.filter((r) => r.meta.glare) },
    { name: "shadow", rows: courts.filter((r) => r.meta.shadow) },
    { name: "camera from the side (azimuth > 50 deg)", rows: courts.filter((r) => Math.abs(r.meta.azimuthDeg) > 50) },
    { name: "camera low (pitch < 12 deg)", rows: courts.filter((r) => r.meta.pitchDeg < 12) },
  ]);
  const neg = rows.filter((r) => r.kind !== "court");
  if (neg.length) {
    const kinds = [...new Set(neg.map((r) => r.kind))];
    out.push(`### Pictures with no badminton court (false suggestions)\n\n| scene | n | suggested |\n|---|---:|---:|\n${kinds.map((k) => { const g = neg.filter((r) => r.kind === k); return `| ${k} | ${g.length} | ${pct(g.filter((r) => r.accepted).length, g.length)} |`; }).join("\n")}\n| all | ${neg.length} | ${pct(neg.filter((r) => r.accepted).length, neg.length)} |\n`);
  }
  return out.join("\n");
}

export { crossings, OUTER_CORNERS };
