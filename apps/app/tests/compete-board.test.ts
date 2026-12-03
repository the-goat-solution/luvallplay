// Compete's board (build sheet N1), behind the navigation flag: the filter rules, the viewer's own row, and that with the
// flag off today's Leaderboard is still the screen (lib/compete-board.ts, screens/compete, router.tsx).
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { app } from "@luvallplay/i18n/app";
import { navV2From } from "../src/lib/nav-flag.ts";
import { boardSearch, queryOf } from "../src/lib/board-search.ts";
import { FIRST_ROWS, activeFilters, applyDraft, cleared, meState, needsPin, windowOf } from "../src/lib/compete-board.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

describe("filters", () => {
  test("nothing applied is every source, all time, and counts for nothing", () => {
    assert.deepEqual(activeFilters(queryOf({})), []);
    assert.deepEqual(cleared(), { source: "all", period: "lifetime" });
    assert.deepEqual(boardSearch(cleared() as Record<string, unknown>), {});
  });
  test("each changed filter counts once, a past period's key with it", () => {
    assert.deepEqual(activeFilters({ source: "rr", period: "lifetime" }), ["source"]);
    assert.deepEqual(activeFilters({ source: "all", period: "quarter" }), ["period"]);
    assert.deepEqual(activeFilters(queryOf({ source: "play", period: "month", key: "2026-10" })), ["period", "source"]);
  });
  test("a past period's key stays only while the period does", () => {
    const prev = { source: "all", period: "quarter", key: "2026-Q3" } as const;
    assert.deepEqual(applyDraft(prev, { source: "rr", period: "quarter" }), { source: "rr", period: "quarter", key: "2026-Q3" });
    assert.deepEqual(applyDraft(prev, { source: "all", period: "month" }), { source: "all", period: "month" });
    assert.deepEqual(applyDraft(prev, { source: "all", period: "lifetime" }), { source: "all", period: "lifetime" });
  });
  test("what is applied goes in the address and nothing else is kept", () => {
    assert.deepEqual(boardSearch(applyDraft(queryOf({}), { source: "challenges", period: "year" }) as Record<string, unknown>), { source: "challenges", period: "year" });
  });
});

describe("the list and your own row", () => {
  const rows = Array.from({ length: 120 }, (_, i) => ({ playerId: i + 1, rank: i + 1 }));
  test("fifty rows first, the rest on request", () => {
    assert.equal(windowOf(rows, false).shown.length, FIRST_ROWS);
    assert.equal(windowOf(rows, false).hidden, 70);
    assert.equal(windowOf(rows, true).hidden, 0);
    assert.deepEqual(windowOf([], false), { shown: [], hidden: 0 });
  });
  test("you are on the board, hidden from it, or not on it yet: each is something to show", () => {
    const me = (id: number, visible = true, hiddenRank: number | null = null) => ({ rows, me: { id, visible, hiddenRank } });
    assert.deepEqual(meState(me(70)), { kind: "listed", row: rows[69], index: 69 });
    assert.deepEqual(meState(me(999, false, 14)), { kind: "hidden", rank: 14 });
    assert.deepEqual(meState(me(999)), { kind: "unranked" });
    assert.deepEqual(meState({ rows: [], me: { id: 1, visible: true, hiddenRank: null } }), { kind: "unranked" });
  });
  test("pinned unless your row is on the list and on screen", () => {
    const listed = { kind: "listed", row: rows[0], index: 0 } as const;
    assert.equal(needsPin(listed, true), false);
    assert.equal(needsPin(listed, false), true);
    assert.equal(needsPin({ kind: "hidden", rank: 3 }, true), true);
    assert.equal(needsPin({ kind: "unranked" }, false), true);
  });
});

describe("with the flag off nothing changes", () => {
  test("the flag is off unless the build or the device turns it on", () => {
    assert.equal(navV2From(undefined, null), false);
  });
  test("the route opens today's Leaderboard, and the new screen only with the flag", () => {
    const router = read("../src/router.tsx");
    assert.match(router, /lazyRouteComponent\(V2 \? \(\) => import\("\.\/screens\/compete\/Board\.tsx"\) : \(\) => import\("\.\/screens\/Leaderboard\.tsx"\)\)/);
    assert.doesNotMatch(router, /^import .*compete\/(Board|FiltersSheet)/m);
  });
  test("today's Leaderboard doesn't know the new one", () => {
    assert.doesNotMatch(read("../src/screens/Leaderboard.tsx"), /compete/);
  });
  test("the Filters sheet is loaded when asked for, not with the screen", () => {
    const board = read("../src/screens/compete/Board.tsx");
    assert.match(board, /lazy\(\(\) => import\("\.\/FiltersSheet\.tsx"\)/);
    assert.doesNotMatch(board, /^import .*FiltersSheet/m);
  });
});

describe("the words", () => {
  test("every string is in English and Vietnamese, in sentence case, with no emoji", () => {
    const keys = Object.keys(app.en).filter((k) => k.startsWith("compete_"));
    assert.ok(keys.length >= 13);
    for (const k of keys) {
      const en = (app.en as Record<string, string>)[k];
      const vi = (app.vi as Record<string, string>)[k];
      assert.ok(en && vi, k);
      assert.doesNotMatch(en + vi, /\p{Extended_Pictographic}/u, k);
      // Sentence case: no capital after the first word of an English line (names such as "Wolf Points" aren't in these).
      assert.doesNotMatch(en.replace(/^\S+/, "").replace(/[.!?]\s+[A-Z]/g, ". "), /\s[A-Z][a-z]/, k);
    }
  });
});
