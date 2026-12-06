import assert from "node:assert/strict";
import test from "node:test";
import { compareVersions, decide, parseVersion, readSnoozes, SNOOZE_MS, snooze } from "../src/lib/app-update.ts";
import { memoryStorage } from "../src/lib/storage.ts";

const store = (minimum: string | null, latest: string | null, storeUrl: string | null = "https://apps.apple.com/app/id1") => ({ minimum, latest, storeUrl });

test("versions compare number by number, not as text", () => {
  assert.deepEqual(parseVersion("2.1.2"), [2, 1, 2]);
  assert.equal(parseVersion("latest"), null);
  assert.equal(parseVersion("2.1"), null);
  assert.ok((compareVersions("2.1.9", "2.1.10") ?? 0) < 0);
  assert.ok((compareVersions("2.10.0", "2.9.9") ?? 0) > 0);
  assert.equal(compareVersions("2.1.2", "2.1.2"), 0);
  assert.equal(compareVersions("2.1.2", "x"), null);
});

test("older than the minimum blocks; the minimum itself and newer don't", () => {
  assert.equal(decide("2.1.1", store("2.1.2", "2.1.2")).kind, "block");
  assert.equal(decide("2.1.2", store("2.1.2", "2.1.2")).kind, "none");
  assert.equal(decide("2.2.0", store("2.1.2", null)).kind, "none");
});

test("older than latest (but not the minimum) nudges, and 'not now' keeps it away for three days", () => {
  assert.equal(decide("2.1.2", store(null, "2.1.3")).kind, "nudge");
  const now = 1_000_000;
  const quiet = { "2.1.3": now + SNOOZE_MS };
  assert.equal(decide("2.1.2", store(null, "2.1.3"), quiet, now).kind, "none");
  assert.equal(decide("2.1.2", store(null, "2.1.3"), quiet, now + SNOOZE_MS + 1).kind, "nudge");
  // A newer latest is a new nudge, whatever was dismissed before.
  assert.equal(decide("2.1.2", store(null, "2.1.4"), quiet, now).kind, "nudge");
});

test("a block can't be snoozed", () => {
  assert.equal(decide("2.0.0", store("2.1.0", "2.1.2"), { "2.1.2": Date.now() + SNOOZE_MS }).kind, "block");
});

test("never blocks on a guess: no policy, no version, a malformed one", () => {
  assert.equal(decide(null, store("9.9.9", "9.9.9")).kind, "none");
  assert.equal(decide("dev", store("9.9.9", "9.9.9")).kind, "none");
  assert.equal(decide("2.1.2", null).kind, "none");
  assert.equal(decide("2.1.2", store("soon", "soon")).kind, "none");
});

test("only an https store link is offered", () => {
  const v = decide("2.0.0", store("2.1.0", null, "javascript:alert(1)"));
  assert.equal(v.kind === "block" && v.storeUrl, null);
  const ok = decide("2.0.0", store("2.1.0", null));
  assert.equal(ok.kind === "block" && ok.storeUrl, "https://apps.apple.com/app/id1");
});

test("snoozes are saved and read back; a broken save reads as none", () => {
  const s = memoryStorage();
  snooze(s, "2.1.3", 5);
  assert.deepEqual(readSnoozes(s), { "2.1.3": 5 + SNOOZE_MS });
  s.set("update_nudge", "{broken");
  assert.deepEqual(readSnoozes(s), {});
});
