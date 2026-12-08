// Skill ratings in the app (build sheet item 2.2, screens/ratings): both
// languages complete, the readings a profile makes of the history (form,
// partner and opponent records, the trend line), the sentence for a refusal,
// and the pages' places in the navigation (a card leads in; Back leads out;
// the new navigation moves the old addresses into the club's page).
import { test } from "node:test";
import assert from "node:assert/strict";
import { ratings } from "@luvallplay/i18n/ratings";
import { backTarget, isFocusPath } from "../src/lib/nav.ts";
import { backTargetV2, isFocusPathV2 } from "../src/lib/nav-v2.ts";
import { oldRouteFor, redirectV2 } from "../src/lib/nav-v2-moves.ts";
import {
  addWeeks, changeKey, expectedPct, formOf, gamesNewestFirst, gamesKey, idleKey, offeredDisciplines, openDiscipline, ratingOf, ratingsErrorKey, recordsOf, trendLine, winRate,
  type HistoryGame, type HistoryWeek,
} from "../src/screens/ratings/logic.ts";

test("both languages say everything, nothing is empty, no emoji, and the Vietnamese is its own", () => {
  assert.deepEqual(Object.keys(ratings.vi).sort(), Object.keys(ratings.en).sort());
  for (const lang of ["en", "vi"] as const) {
    for (const [k, v] of Object.entries(ratings[lang])) {
      assert.ok(v.trim(), `${lang}.${k} is empty`);
      assert.doesNotMatch(v, /\p{Extended_Pictographic}/u, `${lang}.${k}`);
    }
  }
  for (const k of ["title", "your_rating", "reliability_high", "partners_title", "opponents_title"] as const) assert.notEqual(ratings.vi[k], ratings.en[k], `vi.${k} is translated`);
  const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const k of Object.keys(ratings.en) as (keyof typeof ratings.en)[]) assert.deepEqual(vars(ratings.vi[k]), vars(ratings.en[k]), k);
});

const game = (date: string, result: HistoryGame["result"], partners: (string | null)[], opponents: (string | null)[]): HistoryGame => ({
  date,
  result,
  partners: partners.map((name) => ({ name })),
  opponents: opponents.map((name) => ({ name })),
  expected: 0.5,
  points: 1,
});
const week = (periodStart: string, games: HistoryGame[], change = 0): HistoryWeek => ({ periodStart, idleWeeks: 0, before: 1500, after: 1500 + Math.round(change), change, games });

const open = week("2026-11-30", [game("2026-12-01", "win", ["Mai"], ["Long", "Linh"]), game("2026-12-02", "loss", ["Mai"], ["Long", "Linh"])], 4.2);
const frozen = [
  week("2026-11-23", [game("2026-11-24", "win", ["Mai"], ["Hoa", "Linh"]), game("2026-11-26", "draw", ["Tuan"], ["Hoa", null])], -1.5),
  week("2026-11-16", [game("2026-11-17", "loss", [null], ["Long", "Hoa"])], -6),
];

test("games run newest first: this week's open ones, then each frozen week, latest day first", () => {
  const games = gamesNewestFirst([open], frozen);
  assert.deepEqual(games.map((g) => g.date), ["2026-12-02", "2026-12-01", "2026-11-26", "2026-11-24", "2026-11-17"]);
  // Two games on one day: the later entry is the newer.
  const same = gamesNewestFirst([], [week("2026-11-23", [game("2026-11-24", "win", [], []), game("2026-11-24", "loss", [], [])])]);
  assert.deepEqual(same.map((g) => g.result), ["loss", "win"]);
  assert.deepEqual(gamesNewestFirst([], []), []);
});

test("recent form takes the last n results and says how they split", () => {
  const games = gamesNewestFirst([open], frozen);
  assert.deepEqual(formOf(games, 3), { results: ["loss", "win", "draw"], wins: 1, losses: 1, draws: 1 });
  assert.equal(formOf(games).results.length, 5);
  assert.deepEqual(formOf([]), { results: [], wins: 0, losses: 0, draws: 0 });
});

test("partner records: one entry per name, most games first, a deleted account last", () => {
  const rows = recordsOf(gamesNewestFirst([open], frozen), "partners");
  assert.deepEqual(rows.map((r) => [r.name, r.wins, r.losses, r.draws, r.games]), [
    ["Mai", 2, 1, 0, 3],
    ["Tuan", 0, 0, 1, 1],
    [null, 0, 1, 0, 1],
  ]);
});

test("opponent records count every opponent of every game, names compared as written", () => {
  const rows = recordsOf(gamesNewestFirst([open], frozen), "opponents");
  assert.deepEqual(rows.map((r) => [r.name, r.wins, r.losses, r.draws, r.games]), [
    ["Linh", 2, 1, 0, 3],
    ["Hoa", 1, 1, 1, 3],
    ["Long", 1, 2, 0, 3],
    [null, 0, 0, 1, 1],
  ]);
  // Singles have no partners.
  assert.deepEqual(recordsOf([game("2026-12-01", "win", [], ["Long"])], "partners"), []);
  // A blank name is a deleted account too.
  assert.equal(recordsOf([game("2026-12-01", "win", ["  "], [])], "partners")[0].name, null);
});

test("a page of older weeks adds to the ones held, and a week that comes twice shows once", () => {
  const held = [open, frozen[0]];
  const merged = addWeeks(held, [frozen[0], frozen[1]]);
  assert.deepEqual(merged.map((w) => w.periodStart), ["2026-11-30", "2026-11-23", "2026-11-16"]);
  assert.deepEqual(addWeeks([], []), []);
});

test("the trend: needs two weeks, oldest on the left, a flat run in the middle", () => {
  assert.equal(trendLine([]), null);
  assert.equal(trendLine([{ periodStart: "2026-11-23", rating: 1500 }]), null);
  const line = trendLine(
    [
      { periodStart: "2026-11-16", rating: 1500 },
      { periodStart: "2026-11-23", rating: 1520 },
      { periodStart: "2026-11-30", rating: 1510 },
    ],
    320,
    120,
    12,
  )!;
  assert.deepEqual([line.from, line.to, line.low, line.high], [1500, 1510, 1500, 1520]);
  assert.equal(line.dots[0].x, 12);
  assert.equal(line.dots[2].x, 308);
  // The best week is the highest point (smallest y), the first is the lowest.
  assert.equal(line.dots[1].y, 12);
  assert.equal(line.dots[0].y, 108);
  assert.match(line.line, /^M12 108 L160 12 L308 60$/);
  assert.ok(line.area.endsWith("Z"));
  const flat = trendLine([{ periodStart: "a", rating: 1500 }, { periodStart: "b", rating: 1500 }])!;
  assert.equal(flat.dots[0].y, 60);
  assert.equal(flat.dots[1].y, 60);
});

test("win rate counts a draw as a game, and is null before any game", () => {
  assert.equal(winRate({ wins: 0, losses: 0, draws: 0 }), null);
  assert.equal(winRate({ wins: 3, losses: 1, draws: 0 }), 75);
  assert.equal(winRate({ wins: 1, losses: 1, draws: 1 }), 33);
});

test("which formats a profile offers, and which one opens", () => {
  const both = [{ discipline: "singles" as const }, { discipline: "doubles" as const }];
  assert.deepEqual(offeredDisciplines(both), ["doubles", "singles"]);
  assert.deepEqual(offeredDisciplines([{ discipline: "singles" }]), ["singles"]);
  assert.deepEqual(offeredDisciplines([]), ["doubles", "singles"]);
  assert.equal(openDiscipline(["singles"], "doubles"), "singles");
  assert.equal(openDiscipline(["doubles", "singles"], "singles"), "singles");
  assert.equal(openDiscipline([], null), "doubles");
  assert.equal(ratingOf(both, "singles")?.discipline, "singles");
  assert.equal(ratingOf([], "singles"), null);
});

test("a week's change and idle weeks in words, the chance as whole percent, games as one or many", () => {
  assert.deepEqual(changeKey(4.24), { key: "change_up", n: "4.2" });
  assert.deepEqual(changeKey(-6), { key: "change_down", n: "6.0" });
  assert.deepEqual(changeKey(0.04), { key: "change_flat", n: "0" });
  assert.equal(idleKey(0), null);
  assert.deepEqual(idleKey(1), { key: "idle_week_one", n: 1 });
  assert.deepEqual(idleKey(3), { key: "idle_weeks", n: 3 });
  assert.equal(expectedPct(0.456), 46);
  assert.equal(expectedPct(1.4), 100);
  assert.deepEqual(gamesKey(1), { key: "games_one", n: 1 });
  assert.deepEqual(gamesKey(7), { key: "games_n", n: 7 });
});

test("a refusal has its own sentence; anything else the general one", () => {
  assert.equal(ratingsErrorKey({ code: "not_member" }), "err_not_member");
  assert.equal(ratingsErrorKey({ code: "not_found" }), "err_not_found");
  assert.equal(ratingsErrorKey({ code: "network" }), "err_failed");
  assert.equal(ratingsErrorKey(null), "err_failed");
  for (const k of ["err_not_member", "err_not_found", "err_failed"] as const) assert.ok(ratings.en[k]);
});

test("the pages' places in the navigation, with the new navigation off and on", () => {
  // Today's: pages of their own, Back to Home from the board and to the board from a profile.
  assert.ok(isFocusPath("/ratings") && isFocusPath("/ratings/me") && isFocusPath("/ratings/12"));
  assert.deepEqual(backTarget("/ratings"), { to: "/home", parent: "nav_home" });
  assert.deepEqual(backTarget("/ratings/me"), { to: "/ratings", parent: "nav_back" });
  assert.deepEqual(backTarget("/ratings/12"), { to: "/ratings", parent: "nav_back" });
  // The new one: inside the club's page, Back to its Play page and to its board.
  for (const rest of ["ratings", "ratings/me", "ratings/12"]) assert.ok(isFocusPathV2(`/c/tw/${rest}`), rest);
  assert.deepEqual(backTargetV2("/c/tw/ratings"), { to: "/c/tw/play", parent: "club_play" });
  assert.deepEqual(backTargetV2("/c/tw/ratings/me"), { to: "/c/tw/ratings", parent: "nav_back" });
  assert.deepEqual(backTargetV2("/c/tw/ratings/12"), { to: "/c/tw/ratings", parent: "nav_back" });
  // The old address goes into the club that has the module (and to the Clubs tab when none does), and back.
  const pick = (module: string | null) => (module === "ratings" ? "three-wolves" : null);
  assert.equal(redirectV2("/ratings", {}, "", pick), "/c/three-wolves/ratings");
  assert.equal(redirectV2("/ratings/me", {}, "", pick), "/c/three-wolves/ratings/me");
  assert.equal(redirectV2("/ratings/12", {}, "", pick), "/c/three-wolves/ratings/12");
  assert.equal(redirectV2("/ratings", {}, "", () => null), "/clubs");
  assert.deepEqual(oldRouteFor("/c/three-wolves/ratings"), { href: "/ratings", club: "three-wolves" });
  assert.deepEqual(oldRouteFor("/c/three-wolves/ratings/me"), { href: "/ratings/me", club: "three-wolves" });
  assert.deepEqual(oldRouteFor("/c/three-wolves/ratings/12"), { href: "/ratings/12", club: "three-wolves" });
});
