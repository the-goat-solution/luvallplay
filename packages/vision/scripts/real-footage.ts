// Wolf Vision: replays REAL match videos through the engine, the way the
// analyzer's upload path runs them, and dumps every shuttle candidate the
// engine found, labelled, in train-checker's `--extra=` cache format.
//
//   node packages/vision/scripts/real-footage.ts --out=cache-file clip.json [clip.json…]
//        [--seconds=N] [--step=N] [--labels=auto|self] [--persons-dir=dir] [--print-roi]
//
// Needs ffmpeg and ffprobe on PATH; no other dependencies.
// --seconds: only the first N seconds. --step=2: analyse every other decoded
// frame, as a phone that keeps up with ~30 frames/s does on a 60 fps upload (the
// browser analyses each presented frame it gets to; default 1 = all of them). --print-roi: print each clip's far-court
// ROI (for the detector's second pass) and stop. --persons-dir: use
// <dir>/<name>.persons.json as the clip's person boxes when the clip names none.
//
// clip.json:
//   { "video": "path (relative to the json)", "mode": "doubles", "lens": "wide",
//     "taps": [ { "image": { "x", "y" }, "court": { "x", "y" } }, … ],   // image: 640-px-wide frame
//     "hits": [ { "t": 12.84, "player": 0 }, … ],                        // optional (LabelTool times)
//     "persons": "path"                                                  // optional, see below
//     "name": "a" }                                                      // optional (default: file name)
//
// As the upload path does (src/ui/pipeline.ts, MatchAnalyzer.tsx): every decoded
// frame at its own time, drawn at 640 px wide (here: ffmpeg scales and hands
// over RGBA; the same toGray as the canvas path), the court fitted from the taps
// with the lens prior, the bundled checker with auto-training on, impact onsets
// from the file's first audio channel decimated to ~16 kHz (onsetsFromFile),
// delivered when the frame time reaches them, and setAudio(false) when the file
// has no sound.
//
// WHAT IS NOT THE SAME: the person detector (MediaPipe EfficientDet-Lite0 in
// the browser, two passes) and the pose layer cannot run in Node without new
// dependencies. Without person boxes the engine has no players: no identities,
// reach zones, body masking or swing cues, so bodies and arms are tracked as
// flights, no hit is accepted and the self-labels are mostly wrong (on clip a:
// 8.6k "shuttle" self-labels in 29 s, 0 hits). Do not train on a run without
// persons. Person boxes come from a file made outside Node (the same model run
// by MediaPipe's Python package, or exported from a browser run):
//   { "roi": [x, y, w, h] | null, "crop": [640, 360],
//     "frames": [ { "k": frame index, "full": [{ "box": [x, y, w, h], "score" }],
//                   "far": [ …boxes in the crop canvas… ] }, … ] }
// boxes in the 640-px frame; "far" is the second pass on the far ROI (from
// --print-roi), mapped back and merged with fromCrop/mergeDetections as the
// pipeline does. They are fed on even frames (the detector runs every other
// frame on uploads), with colour fingerprints from the same RGBA frame. The
// pose layer is never fed.
//
// Labels for each clip:
//   (a) hits given: at each labelled contact, the engine's trajectory cue
//       nearest in time (±0.25 s) marks where the flight turned or relaunched;
//       the candidates of the outgoing flight (the contact point and the
//       points moving away from it, up to 0.3 s) are shuttles. Without a cue,
//       the first confirmed-flight points in the 0.3 s after the label are.
//       Negatives: in every frame where a confirmed flight is known, the
//       candidates more than 12 px from it (4–12 px: left out).
//   (b) no hits (or --labels=self): the tracker's own self-labels, exactly the
//       ones the online step uses (ShuttleTracker.labels: candidates of a
//       confirmed flight outside racket reach = 1, of a track that died
//       unconfirmed = 0), read as the engine produces them. All negatives are
//       kept (the online step trains on one in three; train-checker balances
//       classes itself).
//
//   (c) --cand-labels=<file.json>[,file…]: a person's verdicts on chosen frames
//       (see "Candidate review" below). For each listed frame only: the chosen
//       candidate is a shuttle, every other candidate of that frame is not;
//       "shuttle": null = none of them is. Frames not listed give nothing (no
//       automatic negatives), and a clip with no labels file gives nothing.
//       --cand-near=6: other candidates within this many px of the chosen one are
//       left out rather than negatives (the shuttle often splits into 2–3 blobs a
//       pixel or two apart); 0 = strictly every other candidate is a negative.
//
// Output: one set per clip (`sizes`), `conds` = 100 + the clip's index, and a
// `real` table (cond → name, mode, labels) that train-checker reads to report
// these as "real <name>". train-checker keeps them out of the held-out score;
// `--holdout-real=<name>` there holds one real clip out to measure transfer.
//
// CANDIDATE REVIEW (human-grade labels: which candidate, if any, is the shuttle)
//
//   node packages/vision/scripts/real-footage.ts --review-out=dir clip.json
//        [--review-times=times.json] [--review-budget=200] [--review-video=original] [--review-match=auto|index|time] [--persons-dir=dir] [--step=N] [--seconds=N]
//
// Replays one clip as above, then decodes it a second time and writes, for each
// review frame (an analysed frame with at least one candidate). Candidates are spread
// over the whole picture (other courts, spectators), so each sheet of up to 6 frames
// gets zoom regions r0, r1, … (160×120 px of the 640-px frame shown at 3×) that between
// them hold every candidate of its frames:
//   dir/frames/k<frame>_t<time>.png  the whole frame shrunk with the regions outlined,
//       then each region twice: marked (every candidate by four magenta ticks around
//       it, the centre left clear, its index in yellow, a leader line when the number
//       had to move away; the previous analysed frame's candidates as faint cyan
//       diagonal ticks) and plain.
//   dir/sheets/sheet-<n>.png  the sheet's frames as columns (overview on top, then one
//       row per region, marked), to follow the shuttle's motion.
//   --review-match=auto|index|time: how the original's frames are paired with the proxy's (default auto: by
//       frame index when both have the same number of frames, else the nearest time)
//   --review-video=<original>: the region tiles from that file (e.g. the 4K original the
//       proxy was made from: its frame with the same index (or nearest in time), scaled to 3× the analysis size)
//       instead of enlarged proxy pixels; a 1–3 px shuttle becomes clearly visible.
//       The run prints the mean grey difference to the proxy as an alignment check.
//   dir/frames.json  { clip, version, analysis: [w, h], frames: [{ id (= frame index k),
//       t, hash, group, why, flight (the engine's confirmed flight points: a hint, often
//       a racket or a head), scale, regions: [{ x, y, w, h }], png, sheet, column,
//       candidates: [{ i, x, y, p, p0, r (region) }] }] }  (x, y in the 640-px frame; p = the
//       session's checker at that moment (auto-training on, as the engine uses it),
//       p0 = the bundled checker)
//   dir/labels.template.json  { clip, version, frames: [{ t, k, hash, shuttle: "?" }] }:
//       copy it, set each "shuttle" to the candidate index or null, leave "?" for
//       frames you cannot decide (they are skipped), pass it with --cand-labels.
//   dir/review-times.json  the frames that were picked (re-usable as --review-times).
// --review-times: { frames: [ { t } | { t0, t1, every?, why? } ] } (or the bare list),
// snapped to analysed frames (a range takes every `every`-th one). Without it the
// frames are picked from the clip: around each labelled hit (-0.25…+0.35 s), stretches
// where the engine has a confirmed flight, and seeded-random stretches far from
// hits and flights (hard negatives); about --review-budget frames in all.
// Candidate indices are the engine's own order, stable for the same engine, persons
// file, clip setup and --step/--seconds: each frame carries a hash of its (x, y)
// list, and --cand-labels skips (loudly) every frame whose hash no longer matches.
//
// Intermediate files and caches belong outside the repository.

import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import { MatchEngine } from "../src/engine/engine.ts";
import { fitCamera, LENS_PRIOR, type LensPreset } from "../src/engine/lens.ts";
import { onsetsFromSamples, type Onset } from "../src/engine/audio.ts";
import { partLooks, toGray } from "../src/engine/imaging.ts";
import { N_FEATURES, ShuttleChecker } from "../src/engine/checker.ts";
import { SHUTTLE_CHECKER } from "../src/engine/models/shuttle-checker.ts";
import { fromCrop, mergeDetections } from "../src/engine/detections.ts";
import { scoreHits } from "../src/engine/simrun.ts";
import type { TrajCue } from "../src/engine/shuttle.ts";
import type { CourtTap, Detection, GameMode } from "../src/match-analyzer.ts";

const REAL_COND_BASE = 100;
const ANALYSIS_W = 640; // src/ui/pipeline.ts

type Clip = {
  video: string;
  mode?: GameMode;
  lens?: LensPreset;
  hfov?: number;
  taps: CourtTap[];
  hits?: { t: number; player?: number }[];
  persons?: string;
  name?: string;
};
/** Person boxes per detector frame (640-px frame), the far pass in its 640×360 crop canvas. */
type PersonsFile = { roi: [number, number, number, number] | null; crop?: [number, number]; frames: { k: number; full: Detection[]; far?: Detection[] }[] };
/** p: the session's checker (as the engine has it at that frame), p0: the bundled one. */
type Cand = { t: number; x: number; y: number; f: Float32Array; id: number; p: number; p0: number };

const arg = (name: string, dflt: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? dflt;
const out = arg("out", "");
const maxSeconds = Number(arg("seconds", "0")) || 0;
const labelMode = arg("labels", "auto");
const personsDir = arg("persons-dir", "");
const printRoi = process.argv.includes("--print-roi");
const step = Math.max(1, Math.round(Number(arg("step", "1")) || 1));
const reviewOut = arg("review-out", "");
const reviewTimes = arg("review-times", "");
const reviewBudget = Math.max(12, Number(arg("review-budget", "200")) || 200);
const reviewVideo = arg("review-video", "");
/** How --review-video frames are matched to the proxy's: "index" (same frame numbers), "time", or auto (index when the frame counts agree). */
const reviewMatch = arg("review-match", "auto");
const candLabelFiles = arg("cand-labels", "").split(",").filter(Boolean);
/** --cand-near: other candidates this close (px) to the chosen one are left out, not negatives (a blob split in two); 0 = every other one is a negative. */
const candNear = Math.max(0, Number(arg("cand-near", "6")) || 0);
const clipFiles = process.argv.slice(2).filter((a) => !a.startsWith("--"));
if ((!out && !printRoi && !reviewOut) || !clipFiles.length || (reviewOut && clipFiles.length !== 1)) {
  console.error(
    "usage: node packages/vision/scripts/real-footage.ts --out=cache-file clip.json [clip.json…] [--seconds=N] [--step=N] [--labels=auto|self] [--persons-dir=dir] [--cand-labels=file.json[,…]] [--print-roi]\n" +
      "       node packages/vision/scripts/real-footage.ts --review-out=dir clip.json [--review-times=file.json] [--review-budget=200] [--review-video=original] [--review-match=auto|index|time] [--persons-dir=dir] [--step=N] [--seconds=N]   (one clip)",
  );
  process.exit(2);
}

/** A person's verdicts on review frames (labels.template.json filled in). */
type CandLabels = { clip?: string; version?: Version; frames: { t: number; k?: number; hash?: string; shuttle: number | null | string }[] };
const candLabels: { file: string; data: CandLabels }[] = candLabelFiles.map((file) => ({ file, data: JSON.parse(readFileSync(file, "utf8")) as CandLabels }));

/** What the candidate list of a frame depends on; a label made under another version is checked frame by frame. */
type Version = { engine: string; checker: string; persons: string | null; video: string; setup: string; git: string };
const sha = (s: string | Buffer) => createHash("sha1").update(s).digest("hex").slice(0, 16);
function treeHash(dir: string): string {
  const h = createHash("sha1");
  const walk = (d: string) => {
    for (const e of readdirSync(d).sort()) {
      const p = join(d, e);
      if (statSync(p).isDirectory()) walk(p);
      else if (p.endsWith(".ts")) h.update(p.slice(dir.length)).update(readFileSync(p));
    }
  };
  walk(dir);
  return h.digest("hex").slice(0, 16);
}
/** Hash of a frame's candidate positions in the engine's order: what makes an index mean the same blob. */
const candHash = (list: { x: number; y: number }[]) => sha(list.map((c) => `${c.x.toFixed(2)},${c.y.toFixed(2)}`).join(";"));

function probe(video: string) {
  const r = spawnSync("ffprobe", ["-v", "error", "-show_entries", "stream=index,codec_type,width,height,avg_frame_rate,sample_rate:stream_side_data=rotation:format=start_time,duration", "-of", "json", video], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`ffprobe failed on ${video}: ${r.stderr}`);
  type S = { codec_type: string; width?: number; height?: number; avg_frame_rate?: string; sample_rate?: string; side_data_list?: { rotation?: number }[] };
  const j = JSON.parse(r.stdout) as { streams: S[]; format: { start_time?: string; duration?: string } };
  const v = j.streams.find((s) => s.codec_type === "video");
  if (!v?.width || !v.height) throw new Error(`${video}: no video stream`);
  const [n, d] = (v.avg_frame_rate ?? "30/1").split("/").map(Number);
  const a = j.streams.find((s) => s.codec_type === "audio");
  // A phone's portrait video is stored landscape with a rotation; ffmpeg (like the browser) shows it upright.
  const rot = Math.abs(v.side_data_list?.find((s) => s.rotation !== undefined)?.rotation ?? 0) % 180 === 90;
  return { w: rot ? v.height : v.width, h: rot ? v.width : v.height, fps: d ? n / d : 30, start: Number(j.format.start_time ?? 0) || 0, duration: Number(j.format.duration ?? 0), sampleRate: a ? Number(a.sample_rate) : 0 };
}

/** Presentation times of the video frames (packets sorted), relative to the file's start, as a player's currentTime. */
function frameTimes(video: string, start: number): number[] {
  const r = spawnSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "packet=pts_time", "-of", "csv=p=0", video], { encoding: "utf8", maxBuffer: 1 << 28 });
  if (r.status !== 0) return [];
  return r.stdout.split("\n").map((s) => Number(s.split(",")[0])).filter((x) => Number.isFinite(x)).sort((a, b) => a - b).map((x) => x - start);
}

/** onsetsFromFile (src/ui/pipeline.ts) in Node: channel 0 at the file's rate, decimated by an integer factor to ~16 kHz. */
function audioOnsets(video: string, sampleRate: number): Onset[] | null {
  if (!sampleRate) return null;
  const args = ["-v", "error", "-i", video, "-vn", "-map", "0:a:0", "-af", "pan=mono|c0=c0", "-ar", String(sampleRate), "-f", "f32le"];
  if (maxSeconds) args.push("-t", String(maxSeconds));
  const r = spawnSync("ffmpeg", [...args, "pipe:1"], { maxBuffer: 1 << 30 });
  if (r.status !== 0 || !r.stdout.length) return null;
  const buf = r.stdout as Buffer;
  const ch = new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + (buf.byteLength & ~3)));
  const factor = Math.max(1, Math.floor(sampleRate / 16000));
  const mono = new Float32Array(Math.floor(ch.length / factor));
  for (let i = 0; i < mono.length; i++) mono[i] = ch[i * factor];
  return onsetsFromSamples(mono, sampleRate / factor);
}

async function runClip(file: string, index: number) {
  const clip = JSON.parse(readFileSync(file, "utf8")) as Clip;
  const name = clip.name ?? basename(file).replace(/\.json$/, "");
  const video = resolve(dirname(file), clip.video);
  const mode: GameMode = clip.mode ?? "doubles";
  const lens: LensPreset = clip.lens ?? "wide";
  const info = probe(video);
  const aw = ANALYSIS_W, ah = Math.round((info.h / info.w) * aw);
  // Taps are in the 640-px frame, which is also the "video" size the engine sees here.
  const cam = fitCamera(clip.taps, aw, ah, LENS_PRIOR[lens]);
  if (!cam) throw new Error(`${name}: the court does not fit from ${clip.taps.length} taps`);
  const engine = new MatchEngine({ cam, videoW: aw, videoH: ah, courtPoints: clip.taps.length, lens, audioOn: true, autoTrain: true, hfov: clip.hfov, mode });
  const roi = engine.farRoi();
  if (printRoi) {
    console.log(`${name}\t${roi ? roi.join(",") : "-"}`);
    return null;
  }
  const personsFile = clip.persons ? resolve(dirname(file), clip.persons) : personsDir && existsSync(join(personsDir, `${name}.persons.json`)) ? join(personsDir, `${name}.persons.json`) : null;
  const personsData = personsFile ? (JSON.parse(readFileSync(personsFile, "utf8")) as PersonsFile) : null;
  // Detector frames by frame index; the far pass mapped back and merged as src/ui/pipeline.ts does.
  const persons = new Map<number, Detection[]>();
  for (const fr of personsData?.frames ?? []) {
    const pr = personsData!.roi;
    persons.set(fr.k, pr && fr.far ? mergeDetections(fr.full, fromCrop(fr.far, pr, personsData!.crop?.[0] ?? 640, personsData!.crop?.[1] ?? 360), pr) : fr.full);
  }
  if (personsData?.roi && roi && personsData.roi.join() !== roi.join()) console.warn(`  ${name}: persons file far ROI ${personsData.roi.join(",")} ≠ engine's ${roi.join(",")}`);
  const onsets = audioOnsets(video, info.sampleRate);
  engine.setAudio(!!onsets);

  // Instrumentation. Every candidate with its features; the tracker's candidate ids
  // (assigned in the same order the candidates are handed to onCandidates), its
  // self-labels and trajectory cues, read straight after ShuttleTracker.update.
  const cands: Cand[] = [];
  let frameFirst = 0, frameT = NaN, frameN = 0;
  const key = (t: number) => Math.round(t * 1000);
  // Every analysed frame (frame index, time) and the candidate list of each, in the engine's order.
  const analysedFrames: { k: number; t: number }[] = [];
  const candsAt = new Map<number, Cand[]>();
  engine.onCandidates = (t, list) => {
    frameFirst = cands.length;
    frameT = t;
    frameN = list.length;
    const at: Cand[] = [];
    for (const c of list) {
      const f = Float32Array.from(c.f);
      const cd = { t, x: c.x, y: c.y, f, id: -1, p: engine.checker ? engine.checker.predict(f) : NaN, p0: bundled ? bundled.predict(f) : NaN };
      cands.push(cd);
      at.push(cd);
    }
    candsAt.set(key(t), at);
  };
  const byId = new Map<number, Cand>();
  const self = new Map<number, 0 | 1>();
  const cues: TrajCue[] = [];
  const tracker = engine.shuttle;
  const update = tracker.update.bind(tracker);
  tracker.update = (t, list, players) => {
    if (t !== frameT || list.length !== frameN) throw new Error("candidate bookkeeping out of step with the engine");
    list.forEach((c, j) => {
      const cd = cands[frameFirst + j];
      cd.id = c.id ?? -1;
      byId.set(cd.id, cd);
    });
    const found = update(t, list, players);
    for (const l of tracker.labels) self.set(l.id, l.y);
    cues.push(...found);
    return found;
  };
  // Confirmed flight points: the tracker's live flight, as drawn (trail), every frame.
  const flight = new Map<number, { x: number; y: number }[]>();
  const addFlight = (t: number, x: number, y: number) => {
    const k = Math.round(t * 1000);
    const l = flight.get(k) ?? [];
    if (!l.some((p) => p.x === x && p.y === y)) l.push({ x, y });
    flight.set(k, l);
  };

  // Frames: RGBA at the analysis size, every decoded frame (no frame-rate conversion).
  let times = frameTimes(video, info.start);
  const args = ["-v", "error", "-i", video, "-an", "-vf", `scale=${aw}:${ah}`, "-fps_mode", "passthrough", "-pix_fmt", "rgba", "-f", "rawvideo"];
  if (maxSeconds) args.push("-t", String(maxSeconds));
  const ff = spawn("ffmpeg", [...args, "pipe:1"], { stdio: ["ignore", "pipe", "inherit"] });
  const size = aw * ah * 4;
  const rgba = new Uint8Array(size);
  let fill = 0, k = 0, oi = 0, detFrames = 0, analysed = 0;
  const gray = new Uint8Array(aw * ah);
  const began = Date.now();
  const onFrame = () => {
    const t = times.length > k ? times[k] : k / info.fps;
    if (k % step) {
      k++;
      return;
    }
    analysedFrames.push({ k, t });
    // The detector runs on every other analysed frame (pipeline.ts: frameNo % detectEvery).
    const p = personsData && (k / step) % 2 === 0 ? persons.get(k) : undefined;
    const dets = p?.map((d) => ({ ...d, look: partLooks(rgba, aw, ah, d.box) }));
    if (dets) detFrames++;
    const os: Onset[] = [];
    while (onsets && oi < onsets.length && onsets[oi].t <= t) os.push(onsets[oi++]);
    engine.process({ t, gray: toGray(rgba, aw, ah, gray), gw: aw, gh: ah, persons: dets, onsets: os });
    for (const p of tracker.trail(t, 3)) addFlight(p.t, p.x, p.y);
    analysed++;
    k++;
  };
  for await (const chunk of ff.stdout as AsyncIterable<Buffer>) {
    let at = 0;
    while (at < chunk.length) {
      const n = Math.min(size - fill, chunk.length - at);
      rgba.set(chunk.subarray(at, at + n), fill);
      fill += n;
      at += n;
      if (fill === size) {
        onFrame();
        fill = 0;
      }
    }
  }
  const code: number | null = await new Promise((r) => (ff.exitCode !== null ? r(ff.exitCode) : ff.on("close", r)));
  if (code !== 0) throw new Error(`${name}: ffmpeg exited with ${code}`);
  if (times.length && Math.abs(times.length - k) > 2 && !maxSeconds) console.warn(`  ${name}: ${times.length} packets but ${k} frames decoded; times may be off`);
  times = [];
  const fin = engine.finish();
  for (const cue of cues) for (const p of [...cue.before, ...cue.after]) addFlight(p.t, p.x, p.y);

  const version: Version = {
    engine: treeHash(resolve(import.meta.dirname, "../src/engine")),
    checker: sha(JSON.stringify(SHUTTLE_CHECKER)),
    persons: personsFile ? sha(readFileSync(personsFile)) : null,
    video: sha(readFileSync(video)),
    setup: sha(JSON.stringify({ taps: clip.taps, mode, lens, hfov: clip.hfov ?? null, step, seconds: maxSeconds, w: aw })),
    git: spawnSync("git", ["rev-parse", "--short", "HEAD"], { cwd: import.meta.dirname, encoding: "utf8" }).stdout.trim(),
  };
  const hits = (clip.hits ?? []).filter((h) => !maxSeconds || h.t <= maxSeconds);

  if (reviewOut) {
    const tk = new Map(analysedFrames.map((a) => [key(a.t), a.k]));
    await writeReview({ name, video, aw, ah, version, hits, flight, candsAt, analysedFrames: analysedFrames.filter((a) => candsAt.get(key(a.t))?.length), tk, key });
  }

  // Labels.
  const cl = candLabels.filter((l) => l.data.clip === name || (!l.data.clip && clipFiles.length === 1));
  const useCand = candLabels.length > 0;
  const useHits = !useCand && labelMode !== "self" && hits.length > 0;
  const label = new Map<Cand, 0 | 1>();
  let hitsWithFlight = 0, hitsByCue = 0;
  let candReport = "";
  if (useCand) candReport = applyCandLabels(name, cl, version, candsAt, key, label);
  else if (useHits) {
    const nearCand = (t: number, x: number, y: number, tol: number) => {
      let best: Cand | null = null, bd = tol;
      for (const c of candsAt.get(key(t)) ?? []) {
        const d = Math.hypot(c.x - x, c.y - y);
        if (d <= bd) {
          bd = d;
          best = c;
        }
      }
      return best;
    };
    for (const h of hits) {
      let cue: TrajCue | null = null;
      for (const c of cues) if (Math.abs(c.t - h.t) <= 0.25 && (!cue || Math.abs(c.t - h.t) < Math.abs(cue.t - h.t))) cue = c;
      let pts: { t: number; x: number; y: number }[];
      if (cue) {
        hitsByCue++;
        // The contact point (a turn's pivot is a candidate; a relaunch/launch point is extrapolated)
        // and the outgoing flight moving away from it.
        pts = cue.after.filter((p) => p.t >= cue!.t - 1e-6 && p.t <= cue!.t + 0.3);
      } else {
        pts = [...flight.entries()].filter(([tk]) => tk > key(h.t) && tk <= key(h.t + 0.3)).sort((a, b) => a[0] - b[0]).flatMap(([tk, l]) => l.map((p) => ({ t: tk / 1000, ...p })));
      }
      let any = false;
      for (const p of pts) {
        const c = nearCand(p.t, p.x, p.y, 4);
        if (c) {
          label.set(c, 1);
          any = true;
        }
      }
      if (any) hitsWithFlight++;
    }
    for (const [tk, list] of candsAt) {
      const fl = flight.get(tk);
      if (!fl) continue;
      for (const c of list) {
        if (label.has(c)) continue;
        const d = Math.min(...fl.map((p) => Math.hypot(c.x - p.x, c.y - p.y)));
        if (d > 12) label.set(c, 0);
      }
    }
  } else {
    for (const [id, y] of self) {
      const c = byId.get(id);
      if (c) label.set(c, y);
    }
  }
  const samples = cands.filter((c) => label.has(c)).map((c) => ({ f: c.f, y: label.get(c)!, cond: REAL_COND_BASE + index }));
  const pos = samples.filter((s) => s.y).length;
  const selfPos = [...self.values()].filter((y) => y).length;
  // At most one shuttle per frame: more self-positives than that are other flights (another court) or mistakes.
  const posFrames = new Map<number, number>();
  for (const [id, y] of self) if (y && byId.has(id)) posFrames.set(key(byId.get(id)!.t), (posFrames.get(key(byId.get(id)!.t)) ?? 0) + 1);
  const multi = [...posFrames.values()].filter((n) => n > 1).length;

  const secs = k ? k / info.fps : 0;
  console.log(`\n[real ${name}] ${video}`);
  console.log(`  ${k} frames (${secs.toFixed(1)} s, ${info.fps.toFixed(2)} fps; ${analysed} analysed) at ${aw}×${ah}, ${((Date.now() - began) / 1000).toFixed(1)} s to run · court fit ${cam.rms.toFixed(2)} px from ${clip.taps.length} taps, λ ${cam.lens.lambda.toFixed(3)} · ${mode}, ${lens} lens`);
  console.log(`  sound: ${onsets ? `${onsets.length} onsets` : "none (judged on the picture alone)"} · persons: ${personsData ? `${detFrames} detector frames from ${personsFile}${personsData.roi ? ", far pass merged" : ""}` : "NONE (no detector in Node)"} · far ROI ${roi ? roi.join(",") : "none"}`);
  console.log(`  engine: ${engine.fusion.hits.length} hits (${fin.breakdown.accepted} accepted, ${fin.breakdown.inferred} inferred, ${fin.breakdown.predicted} predicted), ${fin.rallies} rallies, quality ${fin.quality}, estimate ${JSON.stringify(fin.estimate)}`);
  console.log(`  tracker: ${cues.length} trajectory cues (${["turn", "relaunch", "launch"].map((kd) => `${cues.filter((c) => c.kind === kd).length} ${kd}`).join(", ")}), ${flight.size} frames with a confirmed flight, checker trained on ${engine.training.trained} self-labels`);
  console.log(`  candidates: ${cands.length} (${(cands.length / Math.max(1, analysed)).toFixed(1)}/frame) · self-labels ${selfPos} pos / ${self.size - selfPos} neg (positives in ${posFrames.size} frames, ${multi} of them with 2+)`);
  if (hits.length) {
    const sc = scoreHits(hits.map((h) => ({ t: h.t, player: h.player ?? -1 })), engine.fusion.hits, 0.25, mode);
    console.log(`  vs ${hits.length} labelled hits (±0.25 s): recall ${sc.recall.toFixed(2)}, precision ${sc.precision.toFixed(2)}, right side ${sc.side.toFixed(2)}, right player ${sc.attribution.toFixed(2)} · ${hitsByCue} labels had a trajectory cue, ${hitsWithFlight} gave a positive`);
  }
  if (useCand) console.log(`  candidate labels: ${candReport}`);
  console.log(`  ${out ? "dumped" : "would dump (no --out)"} (${useCand ? "candidate labels" : useHits ? "labels from hits" : "self-labels"}): ${samples.length} candidates, ${pos} pos / ${samples.length - pos} neg`);
  return { name, mode, labels: useCand ? "cand" : useHits ? "hits" : "self", samples };
}

const bundled = SHUTTLE_CHECKER ? new ShuttleChecker(SHUTTLE_CHECKER) : null;

/**
 * --cand-labels: the chosen candidate of each listed frame is a shuttle, the others of
 * that frame are not. A frame is skipped (with a warning) when it is not an analysed
 * frame of this run, its candidate list no longer hashes the same, or its index is out
 * of range; "?" (undecided) frames are skipped quietly.
 */
function applyCandLabels(name: string, files: { file: string; data: CandLabels }[], version: Version, candsAt: Map<number, Cand[]>, key: (t: number) => number, label: Map<Cand, 0 | 1>): string {
  if (!files.length) {
    console.warn(`  ${name}: no --cand-labels file for this clip: it contributes nothing`);
    return "no labels file for this clip";
  }
  let used = 0, none = 0, undecided = 0, missing = 0, changed = 0, bad = 0, noHash = 0, near = 0;
  for (const { file, data } of files) {
    const v = data.version;
    if (!v) console.warn(`  !!! ${file}: no version recorded; relying on the per-frame hashes`);
    else {
      const diff = (Object.keys(version) as (keyof Version)[]).filter((kk) => kk !== "git" && v[kk] !== version[kk]);
      if (diff.length) console.warn(`  !!! ${file}: made with a different ${diff.join(", ")} (labels ${JSON.stringify(Object.fromEntries(diff.map((d) => [d, v[d]])))}, now ${JSON.stringify(Object.fromEntries(diff.map((d) => [d, version[d]])))}): frames whose candidates changed are skipped`);
    }
    for (const fr of data.frames) {
      if (fr.shuttle !== null && typeof fr.shuttle !== "number") {
        undecided++;
        continue;
      }
      const list = candsAt.get(key(fr.t));
      if (!list) {
        missing++;
        console.warn(`  ! ${name} t=${fr.t}: not an analysed frame with candidates in this run; skipped`);
        continue;
      }
      if (!fr.hash) {
        noHash++;
        console.warn(`  ! ${name} t=${fr.t}: no candidate hash in the labels; skipped`);
        continue;
      }
      if (fr.hash !== candHash(list)) {
        changed++;
        console.warn(`  ! ${name} t=${fr.t}: candidates changed since the review (hash ${fr.hash} → ${candHash(list)}); skipped`);
        continue;
      }
      if (fr.shuttle !== null && (!Number.isInteger(fr.shuttle) || fr.shuttle < 0 || fr.shuttle >= list.length)) {
        bad++;
        console.warn(`  ! ${name} t=${fr.t}: shuttle index ${fr.shuttle} out of range (0…${list.length - 1}); skipped`);
        continue;
      }
      used++;
      if (fr.shuttle === null) none++;
      const chosen = fr.shuttle === null ? null : list[fr.shuttle];
      list.forEach((c, i) => {
        if (i === fr.shuttle) label.set(c, 1);
        else if (chosen && Math.hypot(c.x - chosen.x, c.y - chosen.y) <= candNear) near++;
        else label.set(c, 0);
      });
    }
  }
  const skipped = missing + changed + bad + noHash;
  if (skipped && !used) {
    console.error(`  !!! ${name}: every labelled frame was skipped (${skipped}); the engine, persons file or settings differ from the review run`);
    process.exit(1);
  }
  return `${used} frames used (${used - none} with a shuttle, ${none} without), ${undecided} undecided, skipped: ${changed} changed, ${missing} not found, ${noHash} without hash, ${bad} bad index; ${near} candidates within ${candNear} px of a chosen one left out`;
}

// ---- Review images: a tiny RGB canvas, a 5×7 font and a PNG writer (node:zlib only).

type Img = { w: number; h: number; d: Uint8Array };
const img = (w: number, h: number, bg = 0): Img => ({ w, h, d: new Uint8Array(w * h * 3).fill(bg) });
function px(im: Img, x: number, y: number, c: readonly number[], a = 1) {
  x = Math.round(x);
  y = Math.round(y);
  if (x < 0 || y < 0 || x >= im.w || y >= im.h) return;
  const o = (y * im.w + x) * 3;
  for (let j = 0; j < 3; j++) im.d[o + j] = Math.round(im.d[o + j] * (1 - a) + c[j] * a);
}
const GLYPHS: Record<string, string> = {
  "0": "01110100011001110101110011000101110", "1": "00100011000010000100001000010001110", "2": "01110100010000100010001000100011111",
  "3": "11111000100010000010000011000101110", "4": "00010001100101010010111110001000010", "5": "11111100001111000001000011000101110",
  "6": "00110010001000011110100011000101110", "7": "11111000010001000100010000100001000", "8": "01110100011000101110100011000101110",
  "9": "01110100011000101111000010001001100", ".": "00000000000000000000000000110001100", "-": "00000000000000011111000000000000000",
  t: "01000010001110001000010000100100110", k: "10000100001001010100110001010010010", h: "10000100001011011001100011000110001",
  i: "00100000000110000100001000010001110", f: "00110010010100011100010000100001000", l: "01100001000010000100001000010001110",
  g: "00000011111000110001011110000101110", n: "00000000001011011001100011000110001", e: "00000000000111010001111111000001110",
  r: "00000000001011011001100001000010000", a: "00000000000111000001011111000101111", d: "00001000010110110011100011000101111",
  o: "00000000000111010001100011000101110", s: "00000000000111110000011100000111110", p: "00000000001111010001111101000010000",
  " ": "00000000000000000000000000000000000",
};
/** Text with a one-pixel dark outline, so it reads on any background. */
function text(im: Img, x: number, y: number, s: string, c: readonly number[], z = 1) {
  for (const pass of [0, 1])
    [...s].forEach((ch, n) => {
      const g = GLYPHS[ch] ?? GLYPHS[" "];
      for (let r = 0; r < 7; r++)
        for (let q = 0; q < 5; q++) {
          if (g[r * 5 + q] !== "1") continue;
          for (let u = 0; u < z; u++)
            for (let v = 0; v < z; v++) {
              const X = x + (n * 6 + q) * z + u, Y = y + r * z + v;
              if (pass) px(im, X, Y, c);
              else for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) px(im, X + dx, Y + dy, [0, 0, 0]);
            }
        }
    });
}
function png(im: Img): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(im.w, 0);
  ihdr.writeUInt32BE(im.h, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const raw = Buffer.alloc((im.w * 3 + 1) * im.h);
  for (let y = 0; y < im.h; y++) raw.set(im.d.subarray(y * im.w * 3, (y + 1) * im.w * 3), y * (im.w * 3 + 1) + 1);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
const MARK = [255, 0, 255] as const, NUM = [255, 255, 0] as const, PREV = [0, 255, 255] as const;

type ReviewReq = { t?: number; t0?: number; t1?: number; every?: number; why?: string };
type ReviewCtx = {
  name: string;
  video: string;
  aw: number;
  ah: number;
  version: Version;
  hits: { t: number }[];
  flight: Map<number, { x: number; y: number }[]>;
  candsAt: Map<number, Cand[]>;
  /** Analysed frames that have at least one candidate, in time order. */
  analysedFrames: { k: number; t: number }[];
  /** Every analysed frame: time key → frame index. */
  tk: Map<number, number>;
  key: (t: number) => number;
};

/** Frames worth a person's look: around labelled hits, inside confirmed flights, and far from both (hard negatives). */
function pickReview(c: ReviewCtx): ReviewReq[] {
  const fr = c.analysedFrames;
  if (!fr.length) return [];
  const gaps = fr.slice(1).map((f, i) => f.t - fr[i].t).sort((a, b) => a - b);
  const dt = gaps[gaps.length >> 1] || 1 / 30;
  const inHit = (t: number, before: number, after: number) => c.hits.some((h) => t >= h.t - before && t <= h.t + after);
  const nHit = fr.filter((f) => inHit(f.t, 0.25, 0.35)).length;
  // At 60 fps every frame of every hit window is far more than a person will label: thin evenly.
  const every = nHit ? Math.max(1, Math.ceil(nHit / (0.55 * reviewBudget))) : Math.max(1, Math.round(1 / 30 / dt));
  const reqs: ReviewReq[] = c.hits.map((h) => ({ t0: h.t - 0.25, t1: h.t + 0.35, every, why: "hit" }));
  const hitCount = Math.ceil(nHit / every);
  // Stretches of consecutive analysed frames that satisfy `ok`, cut into sheet-sized chunks.
  // Flights are short (a few tenths of a second): sampled denser, and a run's last 3–5 frames count too.
  const chunks = (ok: (t: number) => boolean, ev: number, min: number) => {
    const out: { t0: number; t1: number; every: number }[] = [];
    let run: number[] = [];
    const flush = () => {
      for (let i = 0; i < run.length; i += 6 * ev) {
        const j = Math.min(run.length - 1, i + 6 * ev - 1);
        if (Math.floor((j - i) / ev) + 1 >= min) out.push({ t0: run[i], t1: run[j], every: ev });
      }
      run = [];
    };
    fr.forEach((f, i) => {
      if (ok(f.t) && (!run.length || f.t - fr[i - 1].t < 1.6 * dt * step)) run.push(f.t);
      else {
        flush();
        if (ok(f.t)) run.push(f.t);
      }
    });
    flush();
    return out;
  };
  const hasFlight = (t: number) => c.flight.has(c.key(t));
  const flightNear = (t: number, w: number) => fr.some((f) => Math.abs(f.t - t) <= w && hasFlight(f.t));
  const fl = chunks((t) => hasFlight(t) && !inHit(t, 0.5, 0.6), Math.min(every, 2), 3);
  const ng = chunks((t) => !inHit(t, 1, 1) && !flightNear(t, 0.5), every, 6);
  const left = Math.max(0, reviewBudget - hitCount);
  const nF = Math.min(fl.length, Math.round((c.hits.length ? 0.65 : 0.6) * left / 6));
  const nN = Math.min(ng.length, Math.round((left - nF * 6) / 6));
  for (let i = 0; i < nF; i++) reqs.push({ ...fl[Math.floor(((i + 0.5) * fl.length) / nF)], why: "flight" });
  // Seeded (mulberry32) so a re-run picks the same frames.
  let seed = 0x9e3779b9;
  const rnd = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let z = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    z = (z + Math.imul(z ^ (z >>> 7), 61 | z)) ^ z;
    return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
  };
  const pool = ng.slice();
  const negs: typeof ng = [];
  while (negs.length < nN && pool.length) negs.push(pool.splice(Math.floor(rnd() * pool.length), 1)[0]);
  for (const n of negs.sort((a, b) => a.t0 - b.t0)) reqs.push({ ...n, why: "negative" });
  return reqs;
}

async function writeReview(c: ReviewCtx) {
  const dir = resolve(reviewOut);
  mkdirSync(join(dir, "frames"), { recursive: true });
  mkdirSync(join(dir, "sheets"), { recursive: true });
  const fr = c.analysedFrames;
  let reqs: ReviewReq[];
  if (reviewTimes) {
    const j = JSON.parse(readFileSync(reviewTimes, "utf8")) as ReviewReq[] | { frames: ReviewReq[] };
    reqs = Array.isArray(j) ? j : j.frames;
  } else reqs = pickReview(c);
  writeFileSync(join(dir, "review-times.json"), JSON.stringify({ clip: c.name, frames: reqs }, null, 1));

  // Snap to analysed frames with candidates; a frame belongs to the first group that asks for it.
  const gaps = fr.slice(1).map((f, i) => f.t - fr[i].t).sort((a, b) => a - b);
  const dt = gaps[gaps.length >> 1] || 1 / 30;
  const taken = new Set<number>();
  const groups: { why: string; frames: { k: number; t: number }[] }[] = [];
  let unsnapped = 0;
  for (const r of reqs) {
    let sel: { k: number; t: number }[] = [];
    if (r.t0 !== undefined && r.t1 !== undefined) {
      const inR = fr.filter((f) => f.t >= r.t0! - 1e-6 && f.t <= r.t1! + 1e-6);
      sel = inR.filter((_, i) => i % Math.max(1, Math.round(r.every ?? 1)) === 0);
    } else if (r.t !== undefined) {
      let best = null as { k: number; t: number } | null;
      for (const f of fr) if (!best || Math.abs(f.t - r.t) < Math.abs(best.t - r.t)) best = f;
      if (best && Math.abs(best.t - r.t) <= Math.max(0.6 * dt, 0.02)) sel = [best];
      else unsnapped++;
    }
    sel = sel.filter((f) => !taken.has(f.k));
    sel.forEach((f) => taken.add(f.k));
    if (!sel.length) continue;
    const last = groups[groups.length - 1];
    // Single times next to each other share a sheet.
    if (r.t !== undefined && last && last.why === (r.why ?? "t") && sel[0].t - last.frames[last.frames.length - 1].t <= 0.1) last.frames.push(...sel);
    else groups.push({ why: r.why ?? (r.t !== undefined ? "t" : "range"), frames: sel });
  }
  // Sheets of up to 6 consecutive frames. The candidates of a frame are spread over the
  // whole picture (other courts, spectators), so instead of one crop each sheet gets a
  // set of zoom regions (160×120 px of the 640-px frame at 3×) that between them hold
  // every candidate of its frames; all frames of the sheet use the same regions.
  type Region = { x: number; y: number; w: number; h: number };
  type Sheet = { n: number; why: string; frames: { k: number; t: number }[]; regions: Region[] };
  const RW = Math.min(160, c.aw), RH = Math.min(120, c.ah), IN = 12, Z = 3;
  const inside = (p: { x: number; y: number }, r: Region, m = 0) => p.x >= r.x + m && p.x < r.x + r.w - m && p.y >= r.y + m && p.y < r.y + r.h - m;
  const sheets: Sheet[] = [];
  for (const g of groups)
    for (let i = 0; i < g.frames.length; i += 6) {
      const frames = g.frames.slice(i, i + 6);
      const pts = frames.flatMap((f) => c.candsAt.get(c.key(f.t)) ?? []).sort((a, b) => a.y - b.y || a.x - b.x);
      const regions: Region[] = [];
      for (const p of pts) {
        if (regions.some((r) => inside(p, r, IN))) continue;
        const nb = pts.filter((q) => Math.abs(q.x - p.x) <= RW - 2 * IN && Math.abs(q.y - p.y) <= RH - 2 * IN && !regions.some((r) => inside(q, r, IN)));
        const mx = nb.reduce((a, q) => a + q.x, 0) / nb.length, my = nb.reduce((a, q) => a + q.y, 0) / nb.length;
        const cx = Math.min(p.x + RW / 2 - IN, Math.max(p.x - RW / 2 + IN, mx)), cy = Math.min(p.y + RH / 2 - IN, Math.max(p.y - RH / 2 + IN, my));
        regions.push({ x: Math.max(0, Math.min(c.aw - RW, Math.round(cx - RW / 2))), y: Math.max(0, Math.min(c.ah - RH, Math.round(cy - RH / 2))), w: RW, h: RH });
      }
      regions.sort((a, b) => a.y - b.y || a.x - b.x);
      sheets.push({ n: sheets.length, why: g.why, frames, regions });
    }
  const need = new Set<number>();
  for (const s of sheets) for (const f of s.frames) need.add(f.k);

  // Second decode, the same frames as the replay: keep the needed frames as RGB.
  const rgbOf = new Map<number, Uint8Array>();
  const args = ["-v", "error", "-i", c.video, "-an", "-vf", `scale=${c.aw}:${c.ah}`, "-fps_mode", "passthrough", "-pix_fmt", "rgb24", "-f", "rawvideo"];
  if (maxSeconds) args.push("-t", String(maxSeconds));
  const ff = spawn("ffmpeg", [...args, "pipe:1"], { stdio: ["ignore", "pipe", "inherit"] });
  const size = c.aw * c.ah * 3;
  let buf = new Uint8Array(size);
  let fill = 0, k = 0;
  for await (const chunk of ff.stdout as AsyncIterable<Buffer>) {
    let at = 0;
    while (at < chunk.length) {
      const n = Math.min(size - fill, chunk.length - at);
      buf.set(chunk.subarray(at, at + n), fill);
      fill += n;
      at += n;
      if (fill === size) {
        if (need.has(k)) {
          rgbOf.set(k, buf);
          buf = new Uint8Array(size);
        }
        fill = 0;
        k++;
      }
    }
  }
  await new Promise((r) => (ff.exitCode !== null ? r(ff.exitCode) : ff.on("close", r)));
  const TW = RW * Z, TH = RH * Z;

  // --review-video: the zoom tiles from the original (e.g. the 4K file the proxy was made
  // from), its frame nearest in time, scaled to Z× the analysis size: real detail
  // instead of enlarged proxy pixels. Candidates stay in analysis pixels.
  const hiOf = new Map<string, Uint8Array>();
  let hiNote = "";
  if (reviewVideo) {
    const hv = resolve(reviewVideo);
    const hinfo = probe(hv);
    const ht = frameTimes(hv, hinfo.start);
    const HW = c.aw * Z, HH = c.ah * Z;
    const want = new Map<number, { k: number; s: Sheet }[]>();
    let far = 0;
    // Match by frame INDEX when the original and the proxy hold the same frames (a proxy made by
    // re-encoding one file keeps every frame): timestamps can drift between them, e.g. a 59.94 fps
    // proxy of an original stamped on a 60 fps grid is 2-3 frames off by the end of 45 s. Fall back to
    // the nearest time when the frame counts differ (a proxy that dropped or repeated frames).
    const proxyFrames = frameTimes(c.video, probe(c.video).start).length;
    const byIndex = reviewMatch === "index" || (reviewMatch !== "time" && ht.length > 0 && Math.abs(ht.length - proxyFrames) <= 1);
    for (const s of sheets)
      for (const f of s.frames) {
        if (byIndex) {
          const j = Math.min(ht.length - 1, f.k);
          want.set(j, [...(want.get(j) ?? []), { k: f.k, s }]);
          continue;
        }
        let lo = 0, hi = ht.length - 1;
        while (hi - lo > 1) {
          const m = (lo + hi) >> 1;
          if (ht[m] < f.t) lo = m;
          else hi = m;
        }
        const j = Math.abs(ht[lo] - f.t) <= Math.abs(ht[hi] - f.t) ? lo : hi;
        if (!ht.length || Math.abs(ht[j] - f.t) > 0.5 / hinfo.fps) {
          far++;
          continue;
        }
        want.set(j, [...(want.get(j) ?? []), { k: f.k, s }]);
      }
    const js = [...want.keys()].sort((a, b) => a - b);
    const hargs = ["-v", "error", "-i", hv, "-an", "-vf", `select=${js.map((j) => `eq(n\\,${j})`).join("+")},scale=${HW}:${HH}`, "-fps_mode", "passthrough", "-pix_fmt", "rgb24", "-f", "rawvideo"];
    if (maxSeconds) hargs.push("-t", String(maxSeconds));
    const hf = spawn("ffmpeg", [...hargs, "pipe:1"], { stdio: ["ignore", "pipe", "inherit"] });
    const hsize = HW * HH * 3;
    const hbuf = new Uint8Array(hsize);
    let hfill = 0, m = 0, mad = 0, madN = 0;
    for await (const chunk of hf.stdout as AsyncIterable<Buffer>) {
      let at = 0;
      while (at < chunk.length) {
        const n = Math.min(hsize - hfill, chunk.length - at);
        hbuf.set(chunk.subarray(at, at + n), hfill);
        hfill += n;
        at += n;
        if (hfill === hsize) {
          for (const { k: kk, s } of want.get(js[m]) ?? []) {
            const low = rgbOf.get(kk)!;
            s.regions.forEach((g, ri) => {
              const cr = new Uint8Array(TW * TH * 3);
              for (let r = 0; r < TH; r++) cr.set(hbuf.subarray(((g.y * Z + r) * HW + g.x * Z) * 3, ((g.y * Z + r) * HW + g.x * Z + TW) * 3), r * TW * 3);
              hiOf.set(`${kk}:${ri}`, cr);
              // Alignment check: the tile shrunk back against the proxy's pixels (green channel).
              for (let r = 0; r < RH; r += 4)
                for (let q = 0; q < RW; q += 4) {
                  let v = 0;
                  for (let u = 0; u < Z; u++) for (let w = 0; w < Z; w++) v += cr[((r * Z + u) * TW + q * Z + w) * 3 + 1];
                  mad += Math.abs(v / (Z * Z) - low[((g.y + r) * c.aw + g.x + q) * 3 + 1]);
                  madN++;
                }
            });
          }
          hfill = 0;
          m++;
        }
      }
    }
    await new Promise((r) => (hf.exitCode !== null ? r(hf.exitCode) : hf.on("close", r)));
    hiNote = ` · tiles from ${hv} (${m}/${js.length} frames matched by ${byIndex ? "index" : "time"}${far ? `, ${far} with no frame within half a frame: proxy pixels` : ""}; mean |difference| to the proxy ${(mad / Math.max(1, madN)).toFixed(1)} grey levels: a few = aligned, 15+ = check the frame offset)`;
  }

  // The previous analysed frame of each frame (its candidates are drawn faintly).
  const allK = [...c.tk.entries()].sort((a, b) => a[1] - b[1]);
  const prevOf = new Map<number, number>();
  allK.forEach(([, kk], i) => {
    if (i) prevOf.set(kk, allK[i - 1][0]);
  });
  // Whole frame, shrunk to the tile height, with the regions outlined and numbered.
  const OZ = Math.min(TW / c.aw, TH / c.ah);
  const OW = Math.round(c.aw * OZ), OH = Math.round(c.ah * OZ);
  const overview = (f: { k: number; t: number }, s: Sheet): Img => {
    const im = img(OW, OH);
    const rgb = rgbOf.get(f.k)!;
    for (let r = 0; r < OH; r++)
      for (let q = 0; q < OW; q++) {
        const o = (Math.min(c.ah - 1, Math.floor(r / OZ)) * c.aw + Math.min(c.aw - 1, Math.floor(q / OZ))) * 3;
        im.d.set(rgb.subarray(o, o + 3), (r * OW + q) * 3);
      }
    s.regions.forEach((g, j) => {
      const x0 = Math.round(g.x * OZ), y0 = Math.round(g.y * OZ), x1 = Math.round((g.x + g.w) * OZ) - 1, y1 = Math.round((g.y + g.h) * OZ) - 1;
      for (let q = x0; q <= x1; q++) {
        px(im, q, y0, MARK);
        px(im, q, y1, MARK);
      }
      for (let r = y0; r <= y1; r++) {
        px(im, x0, r, MARK);
        px(im, x1, r, MARK);
      }
      text(im, x0 + 2, y0 + 2, `r${j}`, NUM);
    });
    return im;
  };
  const tile = (f: { k: number; t: number }, g: Region, j: number, clean = false): Img => {
    const im = img(TW, TH);
    const hiTile = hiOf.get(`${f.k}:${j}`);
    if (hiTile) im.d.set(hiTile);
    else {
      const rgb = rgbOf.get(f.k)!;
      for (let r = 0; r < TH; r++)
        for (let q = 0; q < TW; q++) {
          const o = ((g.y + Math.floor(r / Z)) * c.aw + g.x + Math.floor(q / Z)) * 3;
          im.d.set(rgb.subarray(o, o + 3), (r * TW + q) * 3);
        }
    }
    if (clean) {
      text(im, 3, TH - 10, `r${j} plain`, [200, 200, 200]);
      return im;
    }
    const at = (cx: number, cy: number) => [(cx - g.x + 0.5) * Z, (cy - g.y + 0.5) * Z];
    const r1 = 2 * Z + 2, r2 = r1 + 2 * Z;
    const list = c.candsAt.get(c.key(f.t)) ?? [];
    const pk = prevOf.get(f.k);
    for (const p of pk !== undefined ? c.candsAt.get(pk) ?? [] : []) {
      if (!inside(p, g) || list.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 1.5)) continue;
      const [X, Y] = at(p.x, p.y);
      for (let d = r1; d <= r2; d++) for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) px(im, X + (sx * d) / Math.SQRT2, Y + (sy * d) / Math.SQRT2, PREV, 0.45);
    }
    const shown = list.map((p, i) => ({ p, i })).filter(({ p }) => inside(p, g));
    for (const { p } of shown) {
      const [X, Y] = at(p.x, p.y);
      for (let d = r1; d <= r2; d++)
        for (const e of [-1, 0]) {
          px(im, X + d, Y + e, MARK);
          px(im, X - d, Y + e, MARK);
          px(im, X + e, Y + d, MARK);
          px(im, X + e, Y - d, MARK);
        }
    }
    // Numbers last, so a neighbour's ticks never hide one. Each goes in the first free spot
    // around its candidate (not over another number, not over another candidate's centre);
    // one pushed further out gets a thin leader line.
    const boxes: number[][] = [];
    const centres = shown.map(({ p }) => at(p.x, p.y));
    for (const { p, i } of [...shown].sort((a, b) => a.p.y - b.p.y || a.p.x - b.p.x)) {
      const [X, Y] = at(p.x, p.y);
      const w = String(i).length * 12 - 2, h = 14;
      let best: { x: number; y: number; d: number; dx: number; dy: number } | null = null;
      search: for (const d of [r1 * 0.75, r2 + 2, r2 + 14, r2 + 28, r2 + 44])
        for (const [dx, dy] of [[1, -1], [1, 1], [-1, -1], [-1, 1], [0, -1], [0, 1], [1, 0], [-1, 0]]) {
          const x = Math.round(X + dx * d - (dx < 0 ? w : dx === 0 ? w / 2 : 0)), y = Math.round(Y + dy * d - (dy < 0 ? h : dy === 0 ? h / 2 : 0));
          if (x < 1 || y < 1 || x + w > TW - 1 || y + h > TH - 1) continue;
          if (boxes.some(([a, b, cw, ch]) => x < a + cw + 3 && a < x + w + 3 && y < b + ch + 3 && b < y + h + 3)) continue;
          if (centres.some(([cx, cy]) => cx > x - 2 * Z && cx < x + w + 2 * Z && cy > y - 2 * Z && cy < y + h + 2 * Z)) continue;
          best = { x, y, d, dx, dy };
          break search;
        }
      if (!best) best = { x: Math.round(X + r1 * 0.75), y: Math.round(Y - r1 * 0.75 - h), d: 0, dx: 1, dy: -1 };
      if (best.d > r2 + 2) {
        const x0 = X + best.dx * r2, y0 = Y + best.dy * r2, x1 = best.x + w / 2, y1 = best.y + h / 2;
        const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0));
        for (let u = 0; u <= n; u++) px(im, x0 + ((x1 - x0) * u) / n, y0 + ((y1 - y0) * u) / n, NUM, 0.6);
      }
      boxes.push([best.x, best.y, w, h]);
      text(im, best.x, best.y, String(i), NUM, 2);
    }
    text(im, 3, TH - 10, `r${j}`, [200, 200, 200]);
    return im;
  };
  const blit = (dst: Img, src: Img, ox: number, oy: number) => {
    for (let r = 0; r < src.h && oy + r < dst.h; r++) dst.d.set(src.d.subarray(r * src.w * 3, (r + 1) * src.w * 3), ((oy + r) * dst.w + ox) * 3);
  };
  const fmtT = (t: number) => t.toFixed(3);
  const framesOut: unknown[] = [];
  const template: { t: number; k: number; hash: string; shuttle: string }[] = [];
  const CAP = 16, GAP = 4;
  for (const s of sheets) {
    const sheetName = `sheet-${String(s.n).padStart(3, "0")}.png`;
    const R = s.regions.length;
    // Sheet: one column per frame; the overview on top, then each region (rows line up across frames).
    const sheet = img(s.frames.length * (TW + GAP) - GAP, CAP + (R + 1) * (TH + GAP), 40);
    s.frames.forEach((f, col) => {
      const list = c.candsAt.get(c.key(f.t)) ?? [];
      const ov = overview(f, s);
      const tiles = s.regions.map((g, j) => tile(f, g, j));
      const ox = col * (TW + GAP);
      text(sheet, ox + 3, 5, `k${f.k} t${fmtT(f.t)} ${s.why}`, [230, 230, 230]);
      blit(sheet, ov, ox + ((TW - OW) >> 1), CAP);
      tiles.forEach((tl, j) => blit(sheet, tl, ox, CAP + (j + 1) * (TH + GAP)));
      // The frame on its own: the overview, then each region marked and plain (markers can
      // cover a shuttle in a dense cluster), two regions to a row.
      const cols = R ? 4 : 1, rows = 1 + Math.ceil(R / 2);
      const one = img(cols * (TW + GAP) - GAP, CAP + rows * (TH + GAP), 40);
      text(one, 3, 5, `k${f.k} t${fmtT(f.t)} ${s.why}`, [230, 230, 230]);
      blit(one, ov, (TW - OW) >> 1, CAP);
      s.regions.forEach((g, j) => {
        const ox2 = (j % 2) * 2 * (TW + GAP), oy2 = CAP + (1 + Math.floor(j / 2)) * (TH + GAP);
        blit(one, tiles[j], ox2, oy2);
        blit(one, tile(f, g, j, true), ox2 + TW + GAP, oy2);
      });
      const pngName = `k${String(f.k).padStart(5, "0")}_t${fmtT(f.t)}.png`;
      writeFileSync(join(dir, "frames", pngName), png(one));
      const hash = candHash(list);
      framesOut.push({
        id: f.k, t: f.t, hash, group: s.n, flight: c.flight.get(c.key(f.t)) ?? [], why: s.why, scale: Z, regions: s.regions, png: `frames/${pngName}`, sheet: `sheets/${sheetName}`, column: col,
        candidates: list.map((p, j) => ({ i: j, x: +p.x.toFixed(2), y: +p.y.toFixed(2), p: +p.p.toFixed(3), p0: +p.p0.toFixed(3), r: Math.max(s.regions.findIndex((g) => inside(p, g, IN)), s.regions.findIndex((g) => inside(p, g))) })),
      });
      template.push({ t: f.t, k: f.k, hash, shuttle: "?" });
    });
    writeFileSync(join(dir, "sheets", sheetName), png(sheet));
  }
  writeFileSync(join(dir, "frames.json"), JSON.stringify({ clip: c.name, version: c.version, analysis: [c.aw, c.ah], frames: framesOut }, null, 1));
  writeFileSync(join(dir, "labels.template.json"), JSON.stringify({ clip: c.name, version: c.version, frames: template }, null, 1));
  const nC = template.reduce((a, f) => a + (c.candsAt.get(c.key(f.t))?.length ?? 0), 0);
  const byWhy = new Map<string, number>();
  for (const s of sheets) byWhy.set(s.why, (byWhy.get(s.why) ?? 0) + s.frames.length);
  console.log(`  review: ${template.length} frames (${[...byWhy].map(([w, n]) => `${n} ${w}`).join(", ")}), ${nC} candidates (${(nC / Math.max(1, template.length)).toFixed(1)}/frame), ${sheets.length} sheets → ${dir}${hiNote}${unsnapped ? ` · ${unsnapped} requested times had no analysed frame with candidates` : ""}`);
}

const sets: { f: Float32Array; y: 0 | 1; cond: number }[][] = [];
if (reviewOut && !out) {
  await runClip(clipFiles[0], 0);
  process.exit(0);
}
const real: Record<string, { name: string; mode: GameMode; labels: string }> = {};
for (let i = 0; i < clipFiles.length; i++) {
  const r = await runClip(clipFiles[i], i);
  if (!r) continue;
  sets.push(r.samples);
  real[String(REAL_COND_BASE + i)] = { name: r.name, mode: r.mode, labels: r.labels };
}
if (printRoi) process.exit(0);
const all = sets.flat();
const buf = new Float32Array(all.length * (N_FEATURES + 1));
all.forEach((d, i) => {
  buf.set(d.f, i * (N_FEATURES + 1));
  buf[i * (N_FEATURES + 1) + N_FEATURES] = d.y;
});
writeFileSync(out, Buffer.from(buf.buffer));
writeFileSync(`${out}.json`, JSON.stringify({ sizes: sets.map((s) => s.length), conds: all.map((d) => d.cond), real }));
console.log(`\nWrote ${all.length} candidates (${all.filter((d) => d.y).length} shuttle) from ${sets.length} clip(s) to ${out} (+ .json). Use: train-checker.ts --extra=${out}`);
