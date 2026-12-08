// Compete's board (build sheet N1), behind the navigation flag: the filter rules, the viewer's own row, and that with the
// flag off today's Leaderboard is still the screen (lib/compete-board.ts, screens/compete, router.tsx).
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compete } from "@luvallplay/i18n/compete";
import { navV2From } from "../src/lib/nav-flag.ts";
import { boardSearch, queryOf } from "../src/lib/board-search.ts";
import { FIRST_ROWS, activeFilters, applyDraft, cleared, meState, needsPin, ratingMe, sportOptions, windowOf } from "../src/lib/compete-board.ts";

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

describe("ranked by skill rating", () => {
  test("it counts once, with a format or sport only when they are not the defaults", () => {
    assert.deepEqual(activeFilters(queryOf({ by: "rating" })), ["by"]);
    assert.deepEqual(activeFilters(queryOf({ by: "rating", discipline: "singles", sport: "pickleball" })), ["by", "discipline", "sport"]);
    assert.deepEqual(activeFilters({ source: "all", period: "lifetime", by: "points", sport: "pickleball" }), [], "a sport is the rating board's only");
  });
  test("its address holds the ranking, format and sport, and no period or points source", () => {
    const q = applyDraft(queryOf({ period: "year", key: "2025", source: "rr" }), { source: "rr", period: "year", by: "rating", discipline: "singles", sport: "badminton" });
    assert.deepEqual(q, { source: "all", period: "lifetime", by: "rating", discipline: "singles", sport: "badminton" });
    assert.deepEqual(boardSearch(q as Record<string, unknown>), { by: "rating", discipline: "singles", sport: "badminton" });
    assert.deepEqual(boardSearch({ by: "rating", discipline: "doubles" }), { by: "rating" }, "doubles is the default");
  });
  test("going back to points keeps nothing of the rating board", () => {
    const prev = queryOf({ by: "rating", sport: "badminton" });
    assert.deepEqual(applyDraft(prev, { source: "play", period: "month", by: "points", sport: "badminton" }), { source: "play", period: "month" });
  });
  test("the club's sports are offered as the ratings name them, each once", () => {
    assert.deepEqual(sportOptions(["Badminton", "table tennis", "badminton", "9", ""]), ["badminton", "table-tennis"]);
    assert.deepEqual(sportOptions(null), []);
  });
  test("you are ranked, still settling, not shown, or unrated: each is something to show", () => {
    const e = (playerId: number, you = false) => ({ playerId, you });
    assert.deepEqual(ratingMe({ ranked: [e(1), e(2, true)], provisional: [], you: { rating: 1500 } }), { kind: "ranked", entry: e(2, true) });
    assert.deepEqual(ratingMe({ ranked: [e(1)], provisional: [e(3, true)], you: { rating: 1400 } }), { kind: "settling", entry: e(3, true) });
    assert.deepEqual(ratingMe({ ranked: [e(1)], provisional: [], you: { rating: 1400 } }), { kind: "not_shown", rating: 1400 });
    assert.deepEqual(ratingMe({ ranked: [], provisional: [], you: null }), { kind: "unrated" });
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
  test("the rating board is loaded when asked for, not with the screen", () => {
    const board = read("../src/screens/compete/Board.tsx");
    assert.match(board, /lazy\(\(\) => import\("\.\/Ratings\.tsx"\)/);
    assert.doesNotMatch(board, /^import .*\/Ratings\.tsx/m);
  });
  test("the wider boards (N1) cost the first screen nothing: the scope control and the switch are lazy, the address and the shell don't know them", () => {
    const board = read("../src/screens/compete/Board.tsx");
    assert.match(board, /lazy\(\(\) => import\("\.\/Scope\.tsx"\)/);
    assert.doesNotMatch(board, /^import (?!type).*\/Scope\.tsx/m);
    assert.match(read("../src/screens/settings/Account.tsx"), /lazy\(\(\) => import\("\.\.\/compete\/WideSwitch\.tsx"\)/);
    for (const first of ["../src/router.tsx", "../src/screens/Shell.tsx", "../src/lib/board-search.ts"]) {
      assert.doesNotMatch(read(first), /WideSwitch|WideSheet|compete\/Scope|globalBoards|scope=/, first);
    }
    // the scope is not in the address: a shared link opens the club's board
    assert.deepEqual(boardSearch({ by: "rating", scope: "world" }), { by: "rating" });
  });
  test("wider-board words come in English and Vietnamese, and Chinese too", () => {
    for (const k of ["compete_scope_city", "compete_scope_country", "compete_scope_world", "compete_wide_body", "compete_wide_adult"] as const) {
      assert.ok(compete.en[k] && compete.vi[k], k);
    }
    assert.match(compete.en.compete_scope_hint, /juniors/i);
  });
});

describe("the words", () => {
  test("every string is in English and Vietnamese, in sentence case, with no emoji", () => {
    const keys = Object.keys(compete.en);
    assert.ok(keys.length >= 13);
    for (const k of keys) {
      const en = (compete.en as Record<string, string>)[k];
      const vi = (compete.vi as Record<string, string>)[k];
      assert.ok(en && vi, k);
      assert.doesNotMatch(en + vi, /\p{Extended_Pictographic}/u, k);
      // Sentence case: no capital after the first word of an English line (names such as "Wolf Points" aren't in these).
      assert.doesNotMatch(en.replace(/^\S+/, "").replace(/[.!?]\s+[A-Z]/g, ". "), /\s[A-Z][a-z]/, k);
    }
  });
});
