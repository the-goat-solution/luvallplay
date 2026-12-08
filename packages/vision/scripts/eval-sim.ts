// Wolf Vision: measures the automatic engine on simulated games (exact labels)
// under the conditions in docs/plans/match-analyzer-auto.md, for doubles and
// singles, and fits the recall/precision tables (R(Q) = rMax·Q^γ, P(Q) = a + b·Q).
//
//   node packages/vision/scripts/eval-sim.ts [seconds=60] [seeds=3] [mode=both|doubles|singles] [--fit] [--json=file]
//
// Node only, no dependencies. Conditions run in parallel child processes
// (one per CPU core); each is `seeds` games of `seconds` s at 640×360.
// The numbers are on SIMULATED games. They say how the engine behaves on
// the simulator, not how it does in a real hall.

import { spawn } from "node:child_process";
import { cpus } from "node:os";
import { writeFileSync } from "node:fs";
import { runSim } from "../src/engine/simrun.ts";
import type { SimOptions } from "../src/engine/sim.ts";
import type { GameMode } from "../src/match-analyzer.ts";

export type Cond = { id: string; label: string; mode: GameMode; audio: boolean; sim: Partial<SimOptions> };

export const CONDITIONS: Cond[] = [
  { id: "d-base", label: "1×, partners in the same shirt", mode: "doubles", audio: true, sim: {} },
  { id: "d-ultra", label: "0.5× ultra-wide", mode: "doubles", audio: true, sim: { lens: "ultrawide" } },
  { id: "d-dim", label: "dim + noisy", mode: "doubles", audio: true, sim: { light: 0.45, noise: 6 } },
  { id: "d-shaky", label: "shaky (2.5 px)", mode: "doubles", audio: true, sim: { shake: 2.5 } },
  { id: "d-shorts", label: "same shirts and shorts", mode: "doubles", audio: true, sim: { sameShorts: true } },
  { id: "d-loud", label: "loud hall (1 false sound/s)", mode: "doubles", audio: true, sim: { crowdNoise: 1 } },
  { id: "d-miss", label: "detector misses 12 %", mode: "doubles", audio: true, sim: { detectorMiss: 0.12 } },
  { id: "d-silent", label: "1×, no sound", mode: "doubles", audio: false, sim: {} },
  { id: "d-ultra-silent", label: "0.5×, no sound", mode: "doubles", audio: false, sim: { lens: "ultrawide" } },
  { id: "s-base", label: "1×", mode: "singles", audio: true, sim: {} },
  { id: "s-ultra", label: "0.5× ultra-wide", mode: "singles", audio: true, sim: { lens: "ultrawide" } },
  { id: "s-dim", label: "dim + noisy", mode: "singles", audio: true, sim: { light: 0.45, noise: 6 } },
  { id: "s-shaky", label: "shaky (2.5 px)", mode: "singles", audio: true, sim: { shake: 2.5 } },
  { id: "s-loud", label: "loud hall (1 false sound/s)", mode: "singles", audio: true, sim: { crowdNoise: 1 } },
  { id: "s-miss", label: "detector misses 12 %", mode: "singles", audio: true, sim: { detectorMiss: 0.12 } },
  { id: "s-silent", label: "1×, no sound", mode: "singles", audio: false, sim: {} },
  { id: "s-ultra-silent", label: "0.5×, no sound", mode: "singles", audio: false, sim: { lens: "ultrawide" } },
];

/** The with-sound conditions that move Q (the fit uses these only). */
const FIT_IDS = new Set(["base", "ultra", "dim", "shaky", "shorts"]);

export type CondResult = {
  id: string;
  q: number;
  truth: number;
  found: number;
  matched: number;
  right: number;
  side: number;
  identity: number;
  distanceError: number;
};

export function runCondition(c: Cond, seconds: number, seeds: number[]): CondResult {
  const out: CondResult = { id: c.id, q: 0, truth: 0, found: 0, matched: 0, right: 0, side: 0, identity: 0, distanceError: 0 };
  for (const seed of seeds) {
    const r = runSim({ w: 640, h: 360, seed, mode: c.mode, audio: c.audio, ...c.sim }, seconds);
    out.q += r.quality / seeds.length;
    out.truth += r.hits.truth;
    out.found += r.hits.found;
    out.matched += r.hits.matched;
    out.right += r.hits.rightPlayer;
    out.side += r.hits.rightSide;
    out.identity += r.identity / seeds.length;
    out.distanceError += r.distanceError / seeds.length;
  }
  return out;
}

/** Least squares: R = rMax·Q^γ (log space) and P = a + b·Q, over conditions' (Q, value) pairs. */
export function fitTables(rows: { q: number; recall: number; precision: number }[]) {
  const reg = (xs: number[], ys: number[]) => {
    const n = xs.length;
    const mx = xs.reduce((a, b) => a + b, 0) / n;
    const my = ys.reduce((a, b) => a + b, 0) / n;
    const sxx = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
    const sxy = xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0);
    const slope = sxx > 1e-9 ? sxy / sxx : 0;
    return { slope, intercept: my - slope * mx };
  };
  const r = reg(rows.map((x) => Math.log(x.q)), rows.map((x) => Math.log(Math.max(0.01, x.recall))));
  const p = reg(rows.map((x) => x.q), rows.map((x) => x.precision));
  return { rMax: Math.exp(r.intercept), gamma: r.slope, a: p.intercept, b: p.slope };
}

const f2 = (v: number) => v.toFixed(2);

function table(conds: Cond[], res: Map<string, CondResult>): string {
  const lines = ["| condition | Q | precision | recall | right hitter | right side | identity |", "|---|---|---|---|---|---|---|"];
  for (const c of conds) {
    const r = res.get(c.id);
    if (!r) continue;
    lines.push(`| ${c.label} | ${f2(r.q)} | ${f2(r.found ? r.matched / r.found : 1)} | ${f2(r.truth ? r.matched / r.truth : 1)} | ${f2(r.matched ? r.right / r.matched : 1)} | ${f2(r.matched ? r.side / r.matched : 1)} | ${f2(r.identity)} |`);
  }
  return lines.join("\n");
}

async function main() {
  const args = process.argv.slice(2);
  const pos = args.filter((a) => !a.startsWith("--"));
  const seconds = Number(pos[0] ?? 60);
  const nSeeds = Number(pos[1] ?? 3);
  const which = pos[2] ?? "both";
  const seeds = Array.from({ length: nSeeds }, (_, i) => 21 + i * 17);
  const only = args.find((a) => a.startsWith("--cond="))?.slice(7);
  if (only) {
    // Child: one condition, result on stdout as one JSON line.
    console.log(JSON.stringify(runCondition(CONDITIONS.find((c) => c.id === only)!, seconds, seeds)));
    return;
  }
  const conds = CONDITIONS.filter((c) => which === "both" || c.mode === which);
  const res = new Map<string, CondResult>();
  const queue = [...conds];
  const workers = Math.max(1, Math.min(cpus().length, queue.length));
  await Promise.all(
    Array.from({ length: workers }, async () => {
      for (let c = queue.shift(); c; c = queue.shift()) {
        const child = spawn(process.execPath, [new URL(import.meta.url).pathname, String(seconds), String(nSeeds), which, `--cond=${c.id}`], { stdio: ["ignore", "pipe", "inherit"] });
        let buf = "";
        child.stdout.on("data", (d) => (buf += d));
        await new Promise((ok) => child.on("close", ok));
        res.set(c.id, JSON.parse(buf.trim().split("\n").pop()!));
      }
    }),
  );
  const modes: GameMode[] = which === "both" ? ["doubles", "singles"] : [which as GameMode];
  const report: Record<string, unknown> = { seconds, seeds };
  for (const mode of modes) {
    const mc = conds.filter((c) => c.mode === mode);
    console.log(`\n### ${mode} (${nSeeds} seeds × ${seconds} s)\n\n${table(mc, res)}`);
    if (args.includes("--fit")) {
      // Only the conditions that move Q enter the fit: a loud hall and detector misses cost accuracy that Q does
      // not see, so they are reported but not fitted. With no sound only two points exist (1× and 0.5×), so the
      // slopes are those of the with-sound fit and only the offsets (rMax, a) are fitted.
      const row = (c: Cond) => {
        const r = res.get(c.id)!;
        return { q: r.q, recall: r.matched / Math.max(1, r.truth), precision: r.matched / Math.max(1, r.found) };
      };
      const sound = mc.filter((c) => c.audio && FIT_IDS.has(c.id.slice(2)));
      const fit = fitTables(sound.map(row));
      console.log(`fit ${mode} with sound: R(Q) = ${fit.rMax.toFixed(2)}·Q^${fit.gamma.toFixed(2)}   P(Q) = ${fit.a.toFixed(2)} + ${fit.b.toFixed(2)}·Q   (${sound.length} conditions)`);
      report[`fit-${mode}-sound`] = fit;
      const silent = mc.filter((c) => !c.audio).map(row);
      if (silent.length) {
        const rMax = silent.reduce((a, r) => a + r.recall / Math.pow(r.q, fit.gamma), 0) / silent.length;
        const a0 = silent.reduce((a, r) => a + (r.precision - fit.b * r.q), 0) / silent.length;
        console.log(`fit ${mode} visual only: R(Q) = ${rMax.toFixed(2)}·Q^${fit.gamma.toFixed(2)}   P(Q) = ${a0.toFixed(2)} + ${fit.b.toFixed(2)}·Q   (${silent.length} conditions, offsets only)`);
        report[`fit-${mode}-silent`] = { rMax, gamma: fit.gamma, a: a0, b: fit.b };
      }
    }
  }
  report.results = Object.fromEntries(res);
  const jf = args.find((a) => a.startsWith("--json="))?.slice(7);
  if (jf) writeFileSync(jf, JSON.stringify(report, null, 1));
}

if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) await main();
