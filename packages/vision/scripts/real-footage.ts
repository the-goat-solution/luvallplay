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
// Output: one set per clip (`sizes`), `conds` = 100 + the clip's index, and a
// `real` table (cond → name, mode, labels) that train-checker reads to report
// these as "real <name>". train-checker keeps them out of the held-out score;
// `--holdout-real=<name>` there holds one real clip out to measure transfer.
//
// Intermediate files and caches belong outside the repository.

import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { MatchEngine } from "../src/engine/engine.ts";
import { fitCamera, LENS_PRIOR, type LensPreset } from "../src/engine/lens.ts";
import { onsetsFromSamples, type Onset } from "../src/engine/audio.ts";
import { partLooks, toGray } from "../src/engine/imaging.ts";
import { N_FEATURES } from "../src/engine/checker.ts";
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
type Cand = { t: number; x: number; y: number; f: Float32Array; id: number };

const arg = (name: string, dflt: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? dflt;
const out = arg("out", "");
const maxSeconds = Number(arg("seconds", "0")) || 0;
const labelMode = arg("labels", "auto");
const personsDir = arg("persons-dir", "");
const printRoi = process.argv.includes("--print-roi");
const step = Math.max(1, Math.round(Number(arg("step", "1")) || 1));
const clipFiles = process.argv.slice(2).filter((a) => !a.startsWith("--"));
if ((!out && !printRoi) || !clipFiles.length) {
  console.error("usage: node packages/vision/scripts/real-footage.ts --out=cache-file clip.json [clip.json…] [--seconds=N] [--step=N] [--labels=auto|self] [--persons-dir=dir] [--print-roi]");
  process.exit(2);
}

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
  engine.onCandidates = (t, list) => {
    frameFirst = cands.length;
    frameT = t;
    frameN = list.length;
    for (const c of list) cands.push({ t, x: c.x, y: c.y, f: Float32Array.from(c.f), id: -1 });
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

  // Labels.
  const key = (t: number) => Math.round(t * 1000);
  const candsAt = new Map<number, Cand[]>();
  for (const c of cands) {
    const l = candsAt.get(key(c.t)) ?? [];
    l.push(c);
    candsAt.set(key(c.t), l);
  }
  const hits = (clip.hits ?? []).filter((h) => !maxSeconds || h.t <= maxSeconds);
  const useHits = labelMode !== "self" && hits.length > 0;
  const label = new Map<Cand, 0 | 1>();
  let hitsWithFlight = 0, hitsByCue = 0;
  if (useHits) {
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
  console.log(`  dumped (${useHits ? "labels from hits" : "self-labels"}): ${samples.length} candidates, ${pos} pos / ${samples.length - pos} neg`);
  return { name, mode, labels: useHits ? "hits" : "self", samples };
}

const sets: { f: Float32Array; y: 0 | 1; cond: number }[][] = [];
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
