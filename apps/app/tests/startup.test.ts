// The splash never waits for ever (lib/startup.ts; TestFlight build 13, 30 Nov 2026).
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { STARTUP_LIMIT_MS, serverUnavailable, startupView } from "../src/lib/startup.ts";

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

test("a 503 from the server is 'temporarily unavailable', not 'couldn't reach your club'", () => {
  assert.equal(serverUnavailable({ status: 503 }), true);
  assert.equal(serverUnavailable({ status: 0 }), false, "offline is the connection message");
  assert.equal(serverUnavailable({ status: 500 }), false);
  assert.equal(serverUnavailable({ status: 404 }), false);
  assert.equal(serverUnavailable(null), false);
});

test("a 503 is not asked again at once (the server stops asking its database for a minute)", () => {
  // Written out in main.tsx, not imported: a shared module there would cost the first screen a chunk.
  const main = readFileSync(new URL("../src/main.tsx", import.meta.url), "utf8");
  const list = main.match(/retry: \(count, err\) => !\[([\d, ]+)\]\.includes/)?.[1];
  assert.ok(list, "main.tsx's default retry lists the statuses it never retries");
  const statuses = list.split(",").map(Number);
  for (const s of [401, 403, 404, 503]) assert.ok(statuses.includes(s), `${s} is not retried`);
  assert.ok(!statuses.includes(500) && !statuses.includes(0), "a 500 or a dropped connection is retried");
});
