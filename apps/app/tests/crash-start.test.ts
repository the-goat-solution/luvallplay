// Crash reporting in the players' app (store plan Task 4.1): off without a
// DSN, loaded after the first screen (not in the first-screen bundle),
// errors before it loads are queued and replayed, and nothing identifies
// the person (no setUser anywhere).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { createCrashReporter, startEarlyQueue } from "../src/lib/crash/start.ts";

const DSN = "https://k@o1.ingest.de.sentry.io/2";

function fakeWindow() {
  const target = new EventTarget();
  return Object.assign(target, {});
}
function errorEvent(error: unknown) {
  return Object.assign(new Event("error"), { error, message: String((error as Error)?.message ?? "") });
}
function rejection(reason: unknown) {
  return Object.assign(new Event("unhandledrejection"), { reason });
}

test("without a DSN nothing is listened to, loaded or sent", async () => {
  const win = fakeWindow();
  let loaded = 0;
  const reporter = createCrashReporter({ dsn: undefined, release: "r", native: false, target: win, load: async () => (loaded++, { capture() {} }), idle: (run) => run() });
  reporter.start();
  win.dispatchEvent(errorEvent(new Error("boom")));
  reporter.report(new Error("render"));
  await reporter.settled();
  assert.equal(loaded, 0);
  assert.equal(reporter.state(), "off");
});

test("with a DSN Sentry loads only when the browser is idle, never at start", async () => {
  const win = fakeWindow();
  const calls: string[] = [];
  let runIdle: (() => void) | undefined;
  const reporter = createCrashReporter({
    dsn: DSN,
    release: "r1",
    native: false,
    target: win,
    load: async (o) => (calls.push(`load ${o.release} native=${o.native}`), { capture: (e) => void calls.push(`capture ${(e as Error).message}`) }),
    idle: (run) => void (runIdle = run),
  });
  reporter.start();
  assert.deepEqual(calls, [], "nothing loaded before idle");
  assert.equal(reporter.state(), "waiting");
  runIdle?.();
  await reporter.settled();
  assert.deepEqual(calls, ["load r1 native=false"]);
  assert.equal(reporter.state(), "on");
});

test("errors before it loads are queued and replayed once it has", async () => {
  const win = fakeWindow();
  const captured: unknown[] = [];
  let runIdle: (() => void) | undefined;
  const reporter = createCrashReporter({ dsn: DSN, release: "r", native: false, target: win, load: async () => ({ capture: (e) => void captured.push(e) }), idle: (run) => void (runIdle = run) });
  reporter.start();
  const a = new Error("a");
  const b = new Error("b");
  win.dispatchEvent(errorEvent(a));
  win.dispatchEvent(rejection(b));
  reporter.report(new Error("c"));
  assert.equal(captured.length, 0);
  runIdle?.();
  await reporter.settled();
  assert.deepEqual(captured.map((e) => (e as Error).message), ["a", "b", "c"]);
  // From now on a caught error goes straight through (Sentry's own handlers take the uncaught ones).
  reporter.report(new Error("e"));
  assert.deepEqual(captured.slice(3).map((e) => (e as Error).message), ["e"]);
});

test("the early queue is small: it keeps the first few and stops listening when told", () => {
  const win = fakeWindow();
  const q = startEarlyQueue(win, 3);
  for (let i = 0; i < 10; i++) win.dispatchEvent(errorEvent(new Error(`e${i}`)));
  assert.deepEqual(q.take().map((e) => (e as Error).message), ["e0", "e1", "e2"]);
  win.dispatchEvent(errorEvent(new Error("later")));
  assert.equal(q.take().length, 0, "taken, and stopped");
});

test("listen() catches errors from the very start, before anything is scheduled; start() then replays them", async () => {
  const win = fakeWindow();
  const captured: unknown[] = [];
  let scheduled = 0;
  let runIdle: (() => void) | undefined;
  const reporter = createCrashReporter({ dsn: DSN, release: "r", native: false, target: win, load: async () => ({ capture: (e) => void captured.push(e) }), idle: (run) => (scheduled++, (runIdle = run)) as unknown as void });
  reporter.listen();
  win.dispatchEvent(errorEvent(new Error("early")));
  assert.equal(scheduled, 0, "listening schedules no load");
  reporter.start();
  assert.equal(scheduled, 1);
  runIdle?.();
  await reporter.settled();
  assert.deepEqual(captured.map((e) => (e as Error).message), ["early"]);
});

test("if start-up throws before the first render, crash reporting starts anyway and sends the error", async () => {
  const win = fakeWindow();
  const captured: unknown[] = [];
  const reporter = createCrashReporter({ dsn: DSN, release: "r", native: false, target: win, load: async () => ({ capture: (e) => void captured.push(e) }), idle: (run) => run() });
  reporter.listen();
  await assert.rejects(() => reporter.guard(async () => Promise.reject(new Error("secure storage failed"))), /secure storage failed/);
  await reporter.settled();
  assert.equal(reporter.state(), "on");
  assert.deepEqual(captured.map((e) => (e as Error).message), ["secure storage failed"]);
});

test("guard passes the value through when nothing fails, and starts nothing", async () => {
  const reporter = createCrashReporter({ dsn: DSN, release: "r", native: false, target: fakeWindow(), load: async () => ({ capture() {} }), idle: () => {} });
  assert.equal(await reporter.guard(async () => 7), 7);
  assert.equal(reporter.state(), "off");
});

test("without a DSN listen() does nothing", () => {
  const win = fakeWindow();
  const reporter = createCrashReporter({ dsn: "", release: "r", native: false, target: win, load: async () => ({ capture() {} }), idle: (run) => run() });
  reporter.listen();
  assert.equal(reporter.state(), "off");
});

test("a load that fails leaves the app alone (no throw, state off)", async () => {
  const win = fakeWindow();
  const reporter = createCrashReporter({ dsn: DSN, release: "r", native: false, target: win, load: async () => Promise.reject(new Error("chunk")), idle: (run) => run() });
  reporter.start();
  await reporter.settled();
  assert.equal(reporter.state(), "off");
  reporter.report(new Error("x"));
});

// ---------------------------------------------------------------------------
// The promises, checked in the source of all three places.
// ---------------------------------------------------------------------------
function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === ".next" || name === "dist" || name === "www" || name === "tests") continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) sources(full, out);
    else if (/\.(ts|tsx|mjs)$/.test(name)) out.push(full);
  }
  return out;
}
const ROOT = path.resolve(import.meta.dirname, "..", "..", "..");

test("nothing in the app, the server, the shell or the shared code calls setUser or turns tracing, replay or profiling on", () => {
  const files = ["apps/app/src", "apps/web/app", "apps/web/lib", "apps/web/components", "apps/native/scripts", "packages/core/src"].flatMap((d) => sources(path.join(ROOT, d)));
  files.push(path.join(ROOT, "apps/web/instrumentation.ts"), path.join(ROOT, "apps/web/next.config.ts"));
  for (const file of files) {
    const text = readFileSync(file, "utf8").replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
    assert.doesNotMatch(text, /\bsetUser\b|\bsetContext\(\s*["']user|\bsetTag\(\s*["'](email|user)/, `${file} identifies a person to Sentry`);
    assert.doesNotMatch(text, /replayIntegration|browserTracingIntegration|browserProfilingIntegration|feedbackIntegration|sendDefaultPii:\s*true|tracesSampleRate:\s*[1-9.]/, `${file} turns on tracing, replay or more data`);
  }
  assert.ok(files.length > 50, "the scan found the source files");
});

test("Sentry is only imported from the lazy chunk, never from the first screen", () => {
  const importers = sources(path.join(ROOT, "apps/app/src")).filter((f) => /from\s+["']@sentry\/|import\(\s*["']@sentry\//.test(readFileSync(f, "utf8")));
  assert.deepEqual(importers.map((f) => path.relative(ROOT, f)), ["apps/app/src/lib/crash/sentry.ts"]);
  const main = readFileSync(path.join(ROOT, "apps/app/src/main.tsx"), "utf8");
  assert.match(main, /startCrashReporting|crash\/index/);
  assert.doesNotMatch(main, /@sentry/);
});
