// The splash never waits for ever (lib/startup.ts; TestFlight build 13, 30 Nov 2026).
import assert from "node:assert/strict";
import test from "node:test";
import { STARTUP_LIMIT_MS, startupView } from "../src/lib/startup.ts";

test("nothing to wait for: the app is ready", () => {
  assert.equal(startupView({ waiting: false, failed: false, waitedMs: 0 }), "ready");
  assert.equal(startupView({ waiting: false, failed: true, waitedMs: 99_999 }), "ready", "something saved stands in: no error over it");
});

test("waiting: the splash, until it fails or takes too long", () => {
  assert.equal(startupView({ waiting: true, failed: false, waitedMs: 0 }), "splash");
  assert.equal(startupView({ waiting: true, failed: false, waitedMs: STARTUP_LIMIT_MS - 1 }), "splash");
  assert.equal(startupView({ waiting: true, failed: false, waitedMs: STARTUP_LIMIT_MS }), "error", "a request that never answers");
  assert.equal(startupView({ waiting: true, failed: true, waitedMs: 0 }), "error", "a failed request with nothing saved");
});

test("the limit is short enough to notice and long enough for a slow phone network", () => {
  assert.ok(STARTUP_LIMIT_MS >= 10_000 && STARTUP_LIMIT_MS <= 20_000);
});
