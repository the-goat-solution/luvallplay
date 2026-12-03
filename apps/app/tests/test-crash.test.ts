// The one-off test crash (lib/crash/test-crash.ts, screens/settings/TestCrash.tsx):
// only in a build made with VITE_TEST_CRASH=1; every other build must not carry it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { NATIVE_DELAY_MS, sendTestCrash, TEST_CRASH_MARKER, throwUncaught } from "../src/lib/crash/test-crash.ts";

const src = path.resolve(import.meta.dirname, "../src");
const read = (p: string) => readFileSync(path.join(src, p), "utf8");
function* sources(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) yield* sources(full);
    else if (/\.(ts|tsx)$/.test(name)) yield full;
  }
}

function fakeTimers() {
  const queue: { run: () => void; ms: number }[] = [];
  return { queue, schedule: (run: () => void, ms: number) => void queue.push({ run, ms }) };
}

test("the JavaScript error is thrown uncaught and carries the marker", () => {
  const t = fakeTimers();
  throwUncaught(t.schedule);
  assert.equal(t.queue.length, 1);
  assert.throws(() => t.queue[0].run(), new RegExp(`^Error: ${TEST_CRASH_MARKER}: JavaScript test error`));
});

test("in a browser only the JavaScript error is thrown; on a phone the native crash follows after the delay", () => {
  const web = fakeTimers();
  assert.deepEqual(sendTestCrash({ schedule: web.schedule }), { native: false });
  assert.equal(web.queue.length, 1);

  const phone = fakeTimers();
  let crashed = 0;
  assert.deepEqual(sendTestCrash({ nativeCrash: async () => void crashed++, schedule: phone.schedule }), { native: true });
  assert.equal(phone.queue.length, 2);
  assert.equal(phone.queue[1].ms, NATIVE_DELAY_MS);
  assert.equal(crashed, 0, "not before the delay");
  phone.queue[1].run();
  assert.equal(crashed, 1);
});

test("Settings has the item only behind the VITE_TEST_CRASH check, and nothing else imports the test-crash code", () => {
  const settings = read("screens/Settings.tsx");
  assert.match(settings, /const TestCrash = import\.meta\.env\.VITE_TEST_CRASH === "1" \? lazy\(\(\) => import\("\.\/settings\/TestCrash\.tsx"\)\) : null;/);
  const importers = [...sources(src)].filter((f) => /TestCrash|test-crash/.test(readFileSync(f, "utf8").replace(/^\/\/.*$/gm, "")) && !/TestCrash\.tsx$|test-crash\.ts$/.test(f));
  assert.deepEqual(importers.map((f) => path.relative(src, f)).sort(), ["lib/crash/sentry.ts", "screens/Settings.tsx", "vite-env.d.ts"].sort());
});

test("the native crash lives in the lazy Sentry chunk, the only file that imports @sentry", () => {
  assert.match(read("lib/crash/sentry.ts"), /export async function nativeTestCrash\(\)[\s\S]*Capacitor\.nativeCrash\(\)/);
  const withSentry = [...sources(src)].filter((f) => /from "@sentry|import\("@sentry/.test(readFileSync(f, "utf8")));
  assert.deepEqual(withSentry.map((f) => path.relative(src, f)), ["lib/crash/sentry.ts"]);
  assert.doesNotMatch(read("lib/crash/test-crash.ts").replace(/^\/\/.*$/gm, ""), /@sentry|import\(/);
});

test("the item says it is a test-crash build, is disabled without a DSN and never uses the translated words", () => {
  const item = read("screens/settings/TestCrash.tsx");
  assert.match(item, /Send a test crash/);
  assert.match(item, /TEST CRASH BUILD/);
  assert.match(item, /disabled=\{!dsn \|\| sent !== "no"\}/);
  assert.doesNotMatch(item, /\bt\("/);
});
