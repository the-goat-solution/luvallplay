// A page's skeleton is for its first load only (lib/load-state.ts failed, firstLoad). The Me page flashed back to
// its skeleton again and again while the Arena's board failed: TanStack puts a query without data back to pending, its
// error cleared, on every poll and retry, and the page read that as "loading" each time.
import assert from "node:assert/strict";
import test from "node:test";
import { failed, firstLoad, type Loadable } from "../src/lib/load-state.ts";
import { POLL_FAILING_MS, POLL_MS, pollEvery } from "../src/screens/arena/poll.ts";

const q = (o: Partial<Loadable> = {}): Loadable => ({ data: undefined, isError: false, errorUpdateCount: 0, failureCount: 0, ...o });

test("the first load: waiting, not failed", () => {
  assert.equal(firstLoad(q()), true);
  assert.equal(failed(q()), false);
  assert.equal(firstLoad(q(), true), true, "an optional part is waited for too, until a try fails");
});

test("data: neither waiting nor failed, also when a later fetch failed (the page keeps what it has)", () => {
  const d = { data: { me: null } };
  assert.equal(firstLoad(q(d)), false);
  assert.equal(failed(q(d)), false);
  assert.equal(failed(q({ ...d, isError: true, errorUpdateCount: 3 })), false);
});

test("failed: the error, and still the error while it tries again (TanStack's pending, error cleared)", () => {
  const error = q({ isError: true, errorUpdateCount: 1 });
  assert.equal(failed(error), true);
  assert.equal(firstLoad(error), false);
  // A poll or a retry: status back to pending, isError false, but it has failed before.
  const retrying = q({ isError: false, errorUpdateCount: 1, failureCount: 0 });
  assert.equal(failed(retrying), true);
  assert.equal(firstLoad(retrying), false, "the skeleton doesn't come back");
  assert.equal(firstLoad(retrying, true), false);
});

test("a first load whose first try failed: the page waits on with a required part, not with an optional one", () => {
  const retryingFirst = q({ failureCount: 1 });
  assert.equal(firstLoad(retryingFirst), true, "the stats: the skeleton through their retries");
  assert.equal(firstLoad(retryingFirst, true), false, "the rank card: the page shows without it");
  assert.equal(failed(retryingFirst), false, "not an error yet: its retries go on");
});

test("the Me page's skeleton across a failing Arena: shown once at most, never again", () => {
  // Player.tsx: useSkeleton(firstLoad(stats) || (arenaOn && firstLoad(arena, true))).
  const stats = q({ data: { rr: {} } });
  const show = (arena: Loadable) => firstLoad(stats) || firstLoad(arena, true);
  const timeline = [
    q(), // first try
    q({ failureCount: 1 }), // its retry
    q({ isError: true, errorUpdateCount: 1, failureCount: 3 }), // failed
    q({ errorUpdateCount: 1 }), // the next poll (pending again)
    q({ errorUpdateCount: 1, failureCount: 1 }), // its retry
    q({ isError: true, errorUpdateCount: 2, failureCount: 3 }),
  ];
  assert.deepEqual(timeline.map(show), [true, false, false, false, false, false]);
  assert.deepEqual(timeline.map(failed), [false, false, true, true, true, true], "the rank card's place: the error, steadily");
});

test("the Arena's board polls slower while it fails", () => {
  assert.equal(pollEvery({ status: "success" }), POLL_MS);
  assert.equal(pollEvery({ status: "pending" }), POLL_MS);
  assert.equal(pollEvery({ status: "error" }), POLL_FAILING_MS);
  assert.ok(POLL_FAILING_MS >= 6 * POLL_MS);
});
