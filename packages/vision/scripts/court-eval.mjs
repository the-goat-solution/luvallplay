// Runs the court detector over synthetic scenes and prints the result tables.
//
//   node packages/vision/scripts/court-eval.mjs [--n 400] [--negatives 60] [--seed 1000] [--workers 4] [--clean 0.15] [--json out.json]
//
// Scenes are stratified over the focal-length buckets. SYNTHETIC ONLY: this
// says nothing about real footage. Needs Node 22.18+ (runs the .ts directly).
import { fork } from "node:child_process";
import { writeFileSync } from "node:fs";
import { evalScene, summarise, FOCAL_BUCKETS } from "../src/engine/court-eval.ts";

const args = process.argv.slice(2);
const get = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : def;
};
const N = Number(get("n", 400));
const NEG = Number(get("negatives", 60));
const SEED = Number(get("seed", 1000));
const WORKERS = Number(get("workers", 4));
const CLEAN = Number(get("clean", 0.15));
const shard = process.env.COURT_EVAL_SHARD;

/** The list of scenes, same in every process. */
function plan() {
  const jobs = [];
  for (let i = 0; i < N; i++) jobs.push({ seed: SEED + i, bucket: i % FOCAL_BUCKETS.length, clean: (i * 7919) % 100 < CLEAN * 100, kind: "court" });
  const kinds = ["tennis", "basketball", "grid", "stripes"];
  for (let i = 0; i < NEG; i++) jobs.push({ seed: SEED + 100000 + i, bucket: i % FOCAL_BUCKETS.length, clean: false, kind: kinds[i % kinds.length] });
  return jobs;
}

if (shard !== undefined) {
  const [idx, total] = shard.split("/").map(Number);
  const rows = [];
  plan().forEach((job, k) => {
    if (k % total !== idx) return;
    const row = evalScene(job.seed, job.bucket, { clean: job.clean, kind: job.kind });
    rows.push(row);
  });
  process.send(JSON.stringify(rows, (_, v) => (v === Infinity ? 1e9 : v)));
  process.exit(0);
} else {
  const t0 = Date.now();
  const all = [];
  let done = 0;
  for (let i = 0; i < WORKERS; i++) {
    const child = fork(new URL(import.meta.url), args, { env: { ...process.env, COURT_EVAL_SHARD: `${i}/${WORKERS}` } });
    child.on("message", (m) => {
      all.push(...JSON.parse(m));
    });
    child.on("exit", () => {
      if (++done < WORKERS) return;
      all.sort((a, b) => a.seed - b.seed);
      const json = get("json", null);
      if (json) writeFileSync(json, JSON.stringify(all));
      console.log(`Synthetic evaluation: ${all.length} scenes, ${((Date.now() - t0) / 1000).toFixed(0)} s on ${WORKERS} workers. SYNTHETIC ONLY, no real footage.\n`);
      console.log(summarise(all));
    });
  }
}
