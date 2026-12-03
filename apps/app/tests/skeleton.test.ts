// Loading skeletons (docs/design/loading-states.md): when one shows and for how long (lib/skeleton-timing.ts), and
// each page's description of its blocks (lib/skeleton-pages.ts).
import assert from "node:assert/strict";
import test from "node:test";
import { HANDOVER, SKELETON_DELAY, SKELETON_MIN, seenNow, skeletonPhase } from "../src/lib/skeleton-timing.ts";
import { PAGES, pageFor, parseSpec, type Piece } from "../src/lib/skeleton-pages.ts";

/** The skeletons on screen (lib/skeleton-timing.ts `clock`): none, unless given. */
const clock = (c: Partial<{ shown: number; shownFrom: number; shownGone: number }> = {}) => ({ waiting: 0, waitFrom: 0, waitGone: 0, shown: 0, shownFrom: 0, shownGone: -1e9, ...c });

test("the rule's numbers: nothing for a quick load, and a skeleton that shows stays long enough to be read", () => {
  assert.ok(SKELETON_DELAY >= 200 && SKELETON_DELAY <= 400, "about 300 ms: under it, a load feels immediate");
  assert.ok(SKELETON_MIN >= 300 && SKELETON_MIN <= 700, "about half a second: shorter reads as a flicker");
  assert.ok(HANDOVER < SKELETON_DELAY, "a hand-over is a moment, not a wait");
});

test("loading: the skeleton, whatever is on screen", () => {
  assert.equal(skeletonPhase(true, 1000, clock()), 1);
  assert.equal(skeletonPhase(true, 1000, clock({ shown: 1, shownFrom: 0 })), 1);
});

test("data there, no skeleton seen (it was saved, or came before one showed): the content", () => {
  assert.equal(skeletonPhase(false, 5000, clock()), 0);
});

test("data in while a skeleton shows that hasn't been up SKELETON_MIN: held until it has, counted from when it became visible", () => {
  const from = 2000;
  assert.equal(skeletonPhase(false, from + 20, clock({ shown: 1, shownFrom: from })), 1);
  assert.equal(skeletonPhase(false, from + SKELETON_MIN - 1, clock({ shown: 1, shownFrom: from })), 1);
  assert.equal(skeletonPhase(false, from + SKELETON_MIN, clock({ shown: 1, shownFrom: from })), 2, "then the content, in the skeleton's place");
  assert.equal(skeletonPhase(false, from + 5000, clock({ shown: 1, shownFrom: from })), 2, "a long load: the content the moment it comes");
});

test("a skeleton that went a moment ago (the router's, as the page's code came): the content takes its place, without its arrival slide", () => {
  assert.equal(skeletonPhase(false, 1050, clock({ shownGone: 1000 })), 2);
  assert.equal(skeletonPhase(false, 1000 + HANDOVER, clock({ shownGone: 1000 })), 0, "long gone: an arrival");
  assert.equal(seenNow(1050, clock({ shownGone: 1000 })), true);
  assert.equal(seenNow(1050, clock({ shown: 1 })), true);
  assert.equal(seenNow(1050, clock()), false);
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

test("a chain of skeletons waits once: one replacing an unseen one carries on its wait; one replacing a visible one shows at once, unsaid", async () => {
  const { skeletonStart } = await import("../src/lib/skeleton-timing.ts");
  const c = (x: object) => ({ ...clock(), ...x });
  assert.deepEqual(skeletonStart(1000, false, c({})), { start: 1000, took: false, on: false }, "alone: its own wait");
  assert.deepEqual(skeletonStart(1000, true, c({})), { start: 1000, took: false, on: true }, "the router's: it waited already");
  // The Marketplace's page code, then its gate, then the listing: the second and third wait what is left of the first's.
  assert.deepEqual(skeletonStart(1200, false, c({ waiting: 1, waitFrom: 1000 })), { start: 1000, took: false, on: false });
  assert.deepEqual(skeletonStart(1250, false, c({ waitFrom: 1000, waitGone: 1200 })), { start: 1000, took: false, on: false });
  assert.equal(skeletonStart(1300, false, c({ waitFrom: 1000, waitGone: 1250 })).on, true, "its wait is over: shown at once");
  assert.deepEqual(skeletonStart(5000, false, c({ waitFrom: 1000, waitGone: 1250 })), { start: 5000, took: false, on: false }, "long after: a new wait");
  assert.deepEqual(skeletonStart(1500, false, c({ shown: 1 })), { start: 1500, took: true, on: true }, "takes over from one on screen");
  assert.deepEqual(skeletonStart(1500, false, c({ shownGone: 1450 })), { start: 1500, took: true, on: true }, "or one gone a moment ago");
});
