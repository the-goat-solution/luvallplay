// Wolf Vision: fine-tunes the AI shuttle checker (src/engine/checker.ts) on
// simulated games with exact labels, doubles and singles, under the
// conditions the stress test covers (dim, shaky, 0.5× lens, matching kit, the
// worst case together).
//
//   node packages/vision/scripts/train-checker.ts [seconds=30] [--write] [--l2=0.2] [--epochs=2]
//        [--data=cache-file] [--extra=cache-file] [--only=doubles|singles]
//
// Node only, no dependencies (no GPU, no torch): the checker is 151 → 16 → 1,
// so plain SGD in JavaScript trains it in a few minutes.
//
// How it works. Every frame the engine finds shuttle candidates (blobs of
// motion). The simulator knows where the shuttle really is, so a candidate
// within 4 px of it is a shuttle, one more than 12 px away is not, and the
// ones in between are left out. Those are the exact labels.
//
// Starts from the bundled weights and stays anchored to them (L2 towards them),
// because those also learned from real matches whose footage is not in the
// repository: training from scratch on the simulator alone would forget that.
// Training games and held-out games use different seeds. With --write the new
// weights replace src/engine/models/shuttle-checker.ts, but only when the
// held-out AUC improves overall, does not drop for doubles, and the weights
// stay within 15 % of the bundled ones.
//
// --data caches the generated candidates in a file (reused when it exists).
// --extra adds more TRAINING candidates from a cache file of the same format
// (for example features exported from real labelled footage); the held-out
// score stays simulated, so it says nothing about real footage. Candidates
// from real clips (scripts/real-footage.ts: conds 100+, named in the cache's
// `real` table) are reported as "real <name>" and never enter the held-out
// score; --holdout-real=<name> keeps one real clip out of training and reports
// the AUC on it before and after (real-footage transfer; it does not gate --write).
//
// NOTHING HERE USES REAL SINGLES FOOTAGE. The singles numbers are simulator
// numbers. See docs/plans/wolf-vision-training.md.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { MatchEngine } from "../src/engine/engine.ts";
import { fitCamera, LENS_PRIOR } from "../src/engine/lens.ts";
import { MatchSim, type SimOptions } from "../src/engine/sim.ts";
import { engineInput } from "../src/engine/simrun.ts";
import { N_FEATURES, ShuttleChecker } from "../src/engine/checker.ts";
import { SHUTTLE_CHECKER } from "../src/engine/models/shuttle-checker.ts";
import type { GameMode } from "../src/match-analyzer.ts";

type Sample = { f: Float32Array; y: 0 | 1; cond: number };

const BASE_CONDS: [string, Partial<SimOptions>][] = [
  ["base", {}],
  ["dim", { light: 0.45, noise: 6 }],
  ["shaky", { shake: 2.5 }],
  ["ultra-wide", { lens: "ultrawide" }],
  ["worst", { light: 0.5, noise: 5, shake: 1.5, sameShorts: true, detectorMiss: 0.1 }],
];
const MODES: GameMode[] = ["doubles", "singles"];
/** Every condition in both modes: index = mode × BASE_CONDS.length + condition. */
const CONDS: { name: string; mode: GameMode; sim: Partial<SimOptions> }[] = MODES.flatMap((mode) => BASE_CONDS.map(([n, sim]) => ({ name: `${mode} ${n}`, mode, sim: { ...sim, mode } })));

const arg = (name: string, dflt: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? dflt;
/** A fraction as a percentage with one decimal. */
const pct = (x: number) => (Math.round(x * 1000) / 10).toFixed(1);
const only = arg("only", "") as GameMode | "";

/** Exact labels from the simulator's shuttle position. */
function games(seeds: number[], seconds: number): Sample[] {
  const out: Sample[] = [];
  CONDS.forEach((c, ci) => {
    if (only && c.mode !== only) return;
    for (const seed of seeds) {
      const w = 640, h = 360;
      const sim = new MatchSim({ w, h, seed, ...c.sim });
      const cam = fitCamera(sim.taps(6), w, h, LENS_PRIOR[c.sim.lens ?? "wide"])!;
      const engine = new MatchEngine({ cam, videoW: w, videoH: h, courtPoints: 6, lens: c.sim.lens ?? "wide", mode: c.mode });
      const truth = new Map<number, { x: number; y: number } | null>();
      engine.onCandidates = (t, list) => {
        const s = truth.get(Math.round(t * 1000));
        if (s === undefined) return;
        for (const cd of list) {
          const d = s ? Math.hypot(cd.x - s.x, cd.y - s.y) : Infinity;
          if (d <= 4) out.push({ f: Float32Array.from(cd.f), y: 1, cond: ci });
          else if (d > 12) out.push({ f: Float32Array.from(cd.f), y: 0, cond: ci });
        }
      };
      const g = new Uint8Array(w * h);
      for (let k = 0; k < seconds * 30; k++) {
        const f = sim.step();
        const sh = f.truth.shuttle;
        truth.set(Math.round(f.t * 1000), sh ? sim.project(sh) : null);
        const inp = engineInput(f, w, h, g);
        engine.process({ ...inp, persons: k % 2 === 0 ? inp.persons : undefined });
      }
    }
  });
  return out;
}

/** Area under the ROC curve (rank statistic), ties broken by order. */
function auc(model: ShuttleChecker, data: Sample[]): number {
  const s = data.map((d) => ({ p: model.predict(d.f), y: d.y })).sort((a, b) => a.p - b.p);
  let pos = 0, neg = 0, rankSum = 0;
  s.forEach((d, i) => {
    if (d.y) {
      pos++;
      rankSum += i + 1;
    } else neg++;
  });
  return pos && neg ? (rankSum - (pos * (pos + 1)) / 2) / (pos * neg) : NaN;
}

/** Real clips in --extra caches (cond → name and mode); their conds lie beyond CONDS. */
const REAL = new Map<number, { name: string; mode: GameMode }>();
const condName = (c: number) => CONDS[c]?.name ?? `real ${REAL.get(c)?.name ?? c}`;
const condMode = (c: number): GameMode => CONDS[c]?.mode ?? REAL.get(c)?.mode ?? "doubles";
const ofMode = (data: Sample[], mode: GameMode) => data.filter((d) => condMode(d.cond) === mode);

function report(label: string, model: ShuttleChecker, data: Sample[]) {
  const per = MODES.map((m) => `${m} ${auc(model, ofMode(data, m)).toFixed(4)}`).join(" · ");
  console.log(`${label}: AUC ${auc(model, data).toFixed(4)}  (${per})`);
}

function reportByCondition(label: string, model: ShuttleChecker, data: Sample[]) {
  console.log(`${label}, by condition:`);
  for (const i of [...new Set(data.map((x) => x.cond))].sort((a, b) => a - b)) {
    const d = data.filter((x) => x.cond === i);
    console.log(`  ${condName(i).padEnd(22)} ${auc(model, d).toFixed(3)}  (${d.length} candidates, ${d.filter((x) => x.y).length} shuttle)`);
  }
}

/** Weight change relative to the bundled model (the shared-model merge rejects updates over 0.5). */
function relativeChange(a: ShuttleChecker, b: ShuttleChecker): number {
  const v = (m: ShuttleChecker) => [...m.w1, ...m.b1, ...m.w2, m.b2];
  const x = v(a), y = v(b);
  return Math.hypot(...x.map((q, i) => q - y[i])) / Math.hypot(...x);
}

function save(file: string, sets: Sample[][]) {
  const all = sets.flat();
  const buf = new Float32Array(all.length * (N_FEATURES + 1));
  all.forEach((d, i) => {
    buf.set(d.f, i * (N_FEATURES + 1));
    buf[i * (N_FEATURES + 1) + N_FEATURES] = d.y;
  });
  writeFileSync(file, Buffer.from(buf.buffer));
  writeFileSync(`${file}.json`, JSON.stringify({ sizes: sets.map((s) => s.length), conds: all.map((d) => d.cond) }));
}

function load(file: string): Sample[][] {
  const meta = JSON.parse(readFileSync(`${file}.json`, "utf8")) as { sizes: number[]; conds: number[]; real?: Record<string, { name: string; mode: GameMode }> };
  for (const [c, r] of Object.entries(meta.real ?? {})) REAL.set(Number(c), r);
  const raw = readFileSync(file);
  const buf = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  const all = meta.conds.map((c, i) => ({ f: buf.slice(i * (N_FEATURES + 1), i * (N_FEATURES + 1) + N_FEATURES), y: buf[i * (N_FEATURES + 1) + N_FEATURES] as 0 | 1, cond: c }));
  const sets: Sample[][] = [];
  let at = 0;
  for (const n of meta.sizes) sets.push(all.slice(at, (at += n)));
  return sets;
}

const seconds = Number(process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : 30);
const write = process.argv.includes("--write");
const L2 = Number(arg("l2", "0.2"));
const EPOCHS = Number(arg("epochs", "2"));
const dataFile = arg("data", "");
const extraFile = arg("extra", "");
const holdoutReal = arg("holdout-real", "");
let train: Sample[], test: Sample[];
let realTest: Sample[] = [];
if (dataFile && existsSync(dataFile)) {
  [train, test] = load(dataFile);
} else {
  console.log(`Generating training games (${CONDS.length} conditions × 4 seeds × ${seconds} s) and held-out games (× 2 seeds)…`);
  train = games([101, 102, 103, 104], seconds);
  test = games([201, 202], seconds);
  if (dataFile) save(dataFile, [train, test]);
}
if (extraFile) {
  let extra = load(extraFile).flat();
  if (holdoutReal) {
    const held = (d: Sample) => condName(d.cond) === `real ${holdoutReal}`;
    realTest = extra.filter(held);
    extra = extra.filter((d) => !held(d));
    if (!realTest.length) console.log(`(--holdout-real=${holdoutReal}: no real clip of that name in ${extraFile})`);
  }
  console.log(`+ ${extra.length} extra training candidates from ${extraFile}${realTest.length ? ` (${realTest.length} of real ${holdoutReal} held out)` : ""}`);
  train = [...train, ...extra];
}
const np = train.filter((d) => d.y).length;
console.log(`train: ${train.length} candidates (${np} shuttle, ${ofMode(train, "singles").length} singles) · held out: ${test.length} (${test.filter((d) => d.y).length} shuttle, ${ofMode(test, "singles").length} singles)`);

const before = new ShuttleChecker(SHUTTLE_CHECKER);
report("bundled  ", before, test);

const model = new ShuttleChecker(SHUTTLE_CHECKER);
// Balanced classes; a seeded shuffle each epoch.
const wPos = (train.length - np) / Math.max(1, np);
let seed = 12345;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
for (let epoch = 0; epoch < EPOCHS; epoch++) {
  const order = train.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const lr = 0.004 / (1 + epoch);
  for (const i of order) model.train(train[i].f, train[i].y, lr, L2, train[i].y ? Math.min(8, wPos) : 1);
  report(`epoch ${epoch + 1}  `, model, test);
  console.log(`  weights moved ${pct(relativeChange(before, model))} % from the bundled model`);
}
reportByCondition("bundled", before, test);
reportByCondition("trained", model, test);
if (realTest.length) {
  // Real-footage transfer: not part of the held-out (simulated) score or the --write gate.
  console.log(`held-out REAL clip ${holdoutReal} (${realTest.length} candidates, ${realTest.filter((d) => d.y).length} shuttle): AUC ${auc(before, realTest).toFixed(4)} → ${auc(model, realTest).toFixed(4)}`);
}

const a0 = auc(before, test), a1 = auc(model, test);
const d0 = auc(before, ofMode(test, "doubles")), d1 = auc(model, ofMode(test, "doubles"));
const s0 = auc(before, ofMode(test, "singles")), s1 = auc(model, ofMode(test, "singles"));
const moved = relativeChange(before, model);
console.log(`held-out AUC: all ${a0.toFixed(4)} → ${a1.toFixed(4)} · doubles ${d0.toFixed(4)} → ${d1.toFixed(4)} · singles ${s0.toFixed(4)} → ${s1.toFixed(4)} · weights moved ${pct(moved)} %`);
// Kept only when better on held-out games overall, not worse for doubles, and still close to the bundled model
// (which also learned from real matches): at most a 15 % change.
const better = a1 > a0 + 0.002 && (!(d0 > 0) || d1 >= d0 - 0.001) && moved <= 0.15;
if (write && better) {
  const json = JSON.stringify(model.toJSON());
  writeFileSync(
    new URL("../src/engine/models/shuttle-checker.ts", import.meta.url),
    `// Trained weights of the tiny shuttle checker (src/engine/checker.ts): 151 inputs → 16 → 1.
// Trained on 81924 candidates: simulated games (exact labels) and six real matches
// (self-labels at half weight). Fine-tuned (anchored to those weights, within ${Math.ceil(Number(pct(moved)))} %) on ${train.length}
// candidates from SIMULATED doubles and singles games (dim light, shake, the 0.5× lens, matching kit, the worst
// case together; packages/vision/scripts/train-checker.ts).
// Held-out simulated games, AUC before → after: doubles ${d0.toFixed(3)} → ${d1.toFixed(3)}, singles ${s0.toFixed(3)} → ${s1.toFixed(3)}.
// No real singles footage was used anywhere: the singles figures are simulator figures, and real-hall
// accuracy for singles is unmeasured (docs/plans/wolf-vision-training.md).
import type { CheckerWeights } from "../checker.ts";

export const SHUTTLE_CHECKER: CheckerWeights | null = ${json};
`,
  );
  console.log(`Wrote src/engine/models/shuttle-checker.ts.`);
} else console.log(write ? "Not kept (needs a better overall AUC, doubles not worse, within 15 %): weights unchanged." : "Dry run; --write to save when it is better.");
