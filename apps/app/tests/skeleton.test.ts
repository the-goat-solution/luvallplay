// Loading skeletons (docs/design/loading-states.md): when one shows and for how long (lib/skeleton-timing.ts), and
// each page's description of its blocks (lib/skeleton-pages.ts).
import assert from "node:assert/strict";
import test from "node:test";
import { SKELETON_DELAY, SKELETON_MIN, skeletonPhase } from "../src/lib/skeleton-timing.ts";
import { PAGES, pageFor, parseSpec, type Piece } from "../src/lib/skeleton-pages.ts";

/** A load from 0 ms: the phase at each time in `at`, the data arriving at `end` (null: never). */
function run(end: number | null, at: number[]): number[] {
  const r = [0, 0, 0];
  // Clock times from 1 (0 is "not yet" in the bookkeeping).
  return at.map((now) => skeletonPhase(r, end === null || now < end, now + 1));
}

test("the rule's numbers: nothing for a quick load, and a skeleton that shows stays long enough to be read", () => {
  assert.ok(SKELETON_DELAY >= 200 && SKELETON_DELAY <= 400, "about 300 ms: under it, a load feels immediate");
  assert.ok(SKELETON_MIN >= 300 && SKELETON_MIN <= 700, "about half a second: shorter reads as a flicker");
});

test("data already there (saved on the device, or from an earlier visit): the content at once, never a skeleton", () => {
  const r = [0, 0, 0];
  for (const now of [1, 100, 5000]) assert.equal(skeletonPhase(r, false, now), 0);
});

test("a quick load: the skeleton is never seen, the content shows the moment it arrives (and stays)", () => {
  const end = SKELETON_DELAY - 50;
  assert.deepEqual(run(end, [0, 100, end, end + 1, end + 2000]), [1, 1, 0, 0, 0]);
});

test("a slow load that ends just after the skeleton showed: held until it has been up SKELETON_MIN, then the content", () => {
  const end = SKELETON_DELAY + 20;
  const until = SKELETON_DELAY + SKELETON_MIN;
  assert.deepEqual(run(end, [0, end - 1, end, until - 1, until, until + 5000]), [1, 1, 1, 1, 2, 2]);
});

test("a long load: the content the moment it arrives (it has shown long enough), marked as following a skeleton", () => {
  const end = 3000;
  assert.deepEqual(run(end, [0, 1000, end - 1, end, end + 10]), [1, 1, 1, 2, 2]);
});

test("a load that never ends keeps the skeleton (a failure ends it: the page says so instead)", () => {
  assert.deepEqual(run(null, [0, 1000, 60_000]), [1, 1, 1]);
});

test("loading again after a load (a new board period without kept data): timed afresh", () => {
  const r = [0, 0, 0];
  assert.equal(skeletonPhase(r, true, 1), 1);
  assert.equal(skeletonPhase(r, false, 2000), 2);
  assert.equal(skeletonPhase(r, true, 5000), 1);
  assert.equal(skeletonPhase(r, false, 5100), 0, "the second load was quick: no hold");
});

const kinds = (ps: Piece[]): string => ps.map((p) => (p.kids ? `${p.k}(${kinds(p.kids)})` : `${p.k}${p.n || ""}`)).join(" ");

test("a spec reads as the page's blocks, in order, nested as written", () => {
  assert.equal(kinds(parseSpec("T [ C511 C286 | C121 ]")), "T grid(col(C511 C286) col(C121))");
  assert.equal(kinds(parseSpec("{home-lead {greeting P.greeting-date T} B362} H")), "box(box(P T) B362) H");
  const [box] = parseSpec("{stack.profile-section H}");
  assert.equal(box.cls, "stack profile-section");
  assert.equal(parseSpec("P2.small")[0].cls, "small");
  assert.deepEqual(parseSpec("  what? !! "), [], "an unknown word is skipped, not thrown on");
  assert.equal(kinds(parseSpec("{a C1 ] ] }")), "box(C1)", "a stray closer doesn't break out of the page");
});

test("every page's spec parses into blocks, and every address of the app finds its page", () => {
  for (const [name, p] of Object.entries(PAGES)) assert.ok(parseSpec(`${p.head} ${p.body}`).length > 0, name);
  const at = (path: string) => Object.entries(PAGES).find(([, p]) => p === pageFor(path))?.[0];
  assert.equal(at("/home"), "home");
  assert.equal(at("/player"), "player");
  assert.equal(at("/arena"), "arena");
  assert.equal(at("/leaderboard"), "leaderboard");
  assert.equal(at("/vision"), "vision");
  assert.equal(at("/vision/label"), "visionLabel");
  assert.equal(at("/profile"), "profile");
  assert.equal(at("/settings"), "profile");
  assert.equal(at("/membership"), "membership");
  assert.equal(at("/family"), "family");
  assert.equal(at("/inbox"), "inbox");
  assert.equal(at("/inbox/new"), "thread");
  assert.equal(at("/inbox/12"), "thread");
  assert.equal(at("/shop"), "shop");
  assert.equal(at("/calendar"), "calendar");
  assert.equal(at("/day/2026-12-04"), "day");
  assert.equal(at("/welcome"), "welcome");
  assert.equal(at("/community"), "feed");
  assert.equal(at("/community/posts/3"), "post");
  assert.equal(at("/community/people/3"), "person");
  assert.equal(at("/community/rules"), "communityCard");
  assert.equal(at("/community/join/"), "communityCard");
  assert.equal(at("/market"), "market");
  assert.equal(at("/market/42"), "listing");
  assert.equal(at("/market/new"), "marketCard");
  assert.equal(pageFor("/vision/track"), null, "the tracker is a camera stage of its own");
  assert.equal(pageFor("/signin"), null, "outside the shell: nothing");
});
