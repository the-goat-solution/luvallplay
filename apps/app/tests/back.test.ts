// Back returns to the page you came from, and says which (lib/trail.ts, lib/nav-v2.ts backLabelV2, lib/back.ts).
import { test } from "node:test";
import assert from "node:assert/strict";

const kept = new Map<string, string>();
Object.assign(globalThis, { sessionStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) } });
const { cameFrom, noteTrail } = await import("../src/lib/trail.ts");
const { backLabelV2 } = await import("../src/lib/nav-v2.ts");
const { backIfCameFrom, goesBack } = await import("../src/lib/back.ts");

test("the page before is the one at the place before in the history; a replace writes over its own place", () => {
  noteTrail(0, "/home");
  noteTrail(1, "/c/three-wolves/play");
  noteTrail(1, "/c/three-wolves/about");
  noteTrail(2, "/c/three-wolves/day/2026-12-05");
  assert.equal(cameFrom(0), null);
  assert.equal(cameFrom(2), "/c/three-wolves/about");
  assert.equal(cameFrom(1), "/home");
  assert.equal(cameFrom(9), null);
  assert.match(kept.get("lp.trail")!, /three-wolves\/about/, "kept for a reload");
});

test("Back says the page it returns to", () => {
  const say = (from: string | null) => backLabelV2(from, "nav_clubs");
  assert.deepEqual(say(null), { key: "nav_clubs" }, "nothing before: the screen it belongs under");
  assert.deepEqual(say("/home"), { key: "nav_home" });
  assert.deepEqual(say("/community"), { key: "nav_community" });
  assert.deepEqual(say("/c/three-wolves/play"), { club: "three-wolves" });
  assert.deepEqual(say("/c/three-wolves/shop"), { club: "three-wolves" });
  assert.deepEqual(say("/community/clubs/three-wolves"), { club: "three-wolves" });
  assert.deepEqual(say("/c/three-wolves/day/2026-12-05"), { key: "day_title" });
  assert.deepEqual(say("/community/people/abc"), { key: "nav_back" });
  assert.deepEqual(say("/community/posts/7"), { key: "nav_back" });
  assert.deepEqual(say("/clubs/find"), { key: "top_search" });
  assert.deepEqual(say("/leaderboard"), { key: "nav_leaderboard" });
  assert.deepEqual(say("/arena"), { key: "nav_compete" });
  assert.deepEqual(say("/inbox"), { key: "ann_title" });
});

test("a 'back to' link goes back only when that page is the one just before", () => {
  let backs = 0;
  const router = (index: number) => ({ history: { canGoBack: () => index > 0, location: { state: { __TSR_index: index } }, back: () => void backs++ } }) as never;
  noteTrail(0, "/market");
  noteTrail(1, "/market/7");
  assert.equal(backIfCameFrom(router(1), "/market"), true);
  assert.equal(backIfCameFrom(router(1), "/community"), false);
  assert.equal(backIfCameFrom(router(0), "/market"), false, "nothing to go back to");
  assert.equal(backs, 1);
  let prevented = 0;
  const click = { defaultPrevented: false, button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, preventDefault: () => void prevented++ };
  goesBack(router(1), "/market")(click);
  goesBack(router(1), "/market")({ ...click, metaKey: true });
  assert.deepEqual([backs, prevented], [2, 1], "a modified click opens the link as links do");
});

test("a page inside a screen is not named after the screen", () => {
  for (const from of ["/market/mine", "/market/42", "/inbox/7", "/community/rules", "/community/posts/1"]) {
    assert.deepEqual(backLabelV2(from, "nav_market"), { key: "nav_back" }, from);
  }
  assert.deepEqual(backLabelV2("/market", "nav_home"), { key: "nav_market" });
  assert.deepEqual(backLabelV2("/inbox", "nav_home"), { key: "ann_title" });
});
