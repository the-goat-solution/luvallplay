// Score capture and validation rules (build sheet item 1.5): packages/core/src/match-results.ts.
// Every class of impossible badminton score is named per game; the rules agree with the
// scoring packs on every score; club variants (to 15, best of 1/3/5) work; the status
// table says who may confirm, dispute, withdraw or settle.
import { test } from "node:test";
import assert from "node:assert/strict";
import { SCORING, isValidGame } from "@luvallplay/core/scoring";
import { verifyMatchResult } from "@luvallplay/core/rating";
import {
  checkGames,
  clubRuleSet,
  entryChoices,
  explainGame,
  pickRuleSet,
  ruleSetFor,
  rulesFromSet,
  scoredSportOf,
  sidesFor,
  statusOnEntry,
  transition,
  type GameProblem,
  type RuleSet,
} from "@luvallplay/core/match-results";

const bad: RuleSet = ruleSetFor("badminton")!;
const to15 = pickRuleSet(bad, { target: 15 })!;
const g = (list: [number, number][]) => list;

test("the standard badminton rule set is 21, two clear, cap 30, best of three", () => {
  assert.deepEqual(bad, { sport: "badminton", target: 21, winBy: 2, cap: 30, bestOf: 3 });
  assert.deepEqual(to15, { sport: "badminton", target: 15, winBy: 2, cap: 21, bestOf: 3 });
});

test("explainGame agrees with isValidGame on every score, for the pack and for club variants", () => {
  const values = [-3, -1, 0.5, NaN, Infinity, ...Array.from({ length: 35 }, (_, i) => i)];
  const sets: RuleSet[] = [bad, to15, ruleSetFor("pickleball")!, ruleSetFor("badminton", { cap: null })!, ruleSetFor("badminton", { winBy: 1, cap: 25 })!];
  for (const set of sets) {
    const rules = rulesFromSet(set)!;
    for (const a of values) for (const b of values) assert.equal(explainGame(rules.game, a, b) === null, isValidGame(rules.game, a, b), `${set.sport} ${set.target}/${set.cap} ${a}-${b}`);
  }
});

// One row per class of impossible score, as a person would type it (21 to win, cap 30).
const IMPOSSIBLE: [string, number, number, GameProblem][] = [
  ["21-20 (not two clear)", 21, 20, "need_two_clear"],
  ["21-21 (level)", 21, 21, "tie"],
  ["both over 21 but level", 25, 25, "tie"],
  ["both over 21, three apart", 25, 22, "ended_earlier"],
  ["both over 21, four apart", 26, 22, "ended_earlier"],
  ["deuce, one clear (24-23)", 24, 23, "need_two_clear"],
  ["22-19: it ended at 21-19", 22, 19, "ended_earlier"],
  ["22-21: one clear", 22, 21, "need_two_clear"],
  ["30-27: it ended earlier", 30, 27, "ended_earlier"],
  ["31-29: beyond the cap", 31, 29, "over_cap"],
  ["31-0", 31, 0, "over_cap"],
  ["20-18: the game isn't over", 20, 18, "unfinished"],
  ["0-0", 0, 0, "tie"],
  ["negative", -1, 21, "negative"],
  ["both negative", -2, -5, "negative"],
  ["a fraction", 21.5, 10, "not_whole"],
  ["not a number", NaN, 10, "not_whole"],
  ["infinite", Infinity, 3, "not_whole"],
];
test("impossible badminton scores each get their reason", () => {
  for (const [label, a, b, problem] of IMPOSSIBLE) {
    const rules = rulesFromSet(bad)!;
    assert.equal(explainGame(rules.game, a, b), problem, label);
    assert.equal(explainGame(rules.game, b, a), problem, `${label} (typed the other way round)`);
    assert.equal(checkGames(bad, g([[a, b], [21, 10]])).ok, false, label);
  }
});

test("possible scores: the deuce rules allow 22-20 and 30-29, 30-28 wins at the cap", () => {
  const rules = rulesFromSet(bad)!;
  for (const [a, b] of [[21, 0], [21, 19], [22, 20], [23, 21], [29, 27], [30, 28], [30, 29], [19, 21], [29, 30]]) assert.equal(explainGame(rules.game, a, b), null, `${a}-${b}`);
});

test("the club's variant (games to 15, cap 21) moves every limit with it", () => {
  const r = rulesFromSet(to15)!;
  assert.equal(explainGame(r.game, 15, 13), null);
  assert.equal(explainGame(r.game, 21, 20), null);
  assert.equal(explainGame(r.game, 16, 14), null);
  assert.equal(explainGame(r.game, 15, 14), "need_two_clear");
  assert.equal(explainGame(r.game, 14, 12), "unfinished");
  assert.equal(explainGame(r.game, 22, 20), "over_cap");
  assert.equal(explainGame(r.game, 21, 18), "ended_earlier");
  // At the cap (21) the next point wins, so 21-19 stands.
  assert.equal(explainGame(r.game, 21, 19), null);
  assert.equal(explainGame(r.game, 18, 14), "ended_earlier");
});

test("checkGames: a whole match, game by game", () => {
  assert.deepEqual(checkGames(bad, g([[21, 15], [21, 18]])), { ok: true, winner: "a", gamesA: 2, gamesB: 0 });
  assert.deepEqual(checkGames(bad, g([[21, 15], [19, 21], [18, 21]])), { ok: true, winner: "b", gamesA: 1, gamesB: 2 });
  assert.deepEqual(checkGames(bad, g([[30, 29], [22, 24], [21, 0]])), { ok: true, winner: "a", gamesA: 2, gamesB: 1 });
  // Every wrong game is named, in order, even when another is fine.
  assert.deepEqual(checkGames(bad, g([[21, 20], [21, 15], [22, 19]])), {
    ok: false,
    games: [
      { game: 0, problem: "need_two_clear" },
      { game: 2, problem: "ended_earlier" },
    ],
  });
  // Scores fine, the match isn't.
  assert.deepEqual(checkGames(bad, g([[21, 15]])), { ok: false, games: [], match: { problem: "too_few_games" } });
  assert.deepEqual(checkGames(bad, g([[21, 15], [15, 21]])), { ok: false, games: [], match: { problem: "too_few_games" } });
  assert.deepEqual(checkGames(bad, g([[21, 15], [21, 18], [21, 10]])), { ok: false, games: [], match: { problem: "too_many_games", game: 2 } });
  assert.deepEqual(checkGames(bad, []), { ok: false, games: [], match: { problem: "no_games" } });
  assert.equal(checkGames(bad, g([[21, 1], [21, 1], [21, 1], [21, 1], [21, 1], [21, 1]])).ok, false);
});

test("best of 1, 3 and 5", () => {
  const one = pickRuleSet(bad, { bestOf: 1 })!;
  const five = pickRuleSet(bad, { bestOf: 5 })!;
  assert.equal(checkGames(one, g([[21, 15]])).ok, true);
  assert.deepEqual(checkGames(one, g([[21, 15], [21, 10]])), { ok: false, games: [], match: { problem: "too_many_games", game: 1 } });
  assert.equal(checkGames(five, g([[21, 15], [21, 15], [21, 15]])).ok, true);
  assert.equal(checkGames(five, g([[21, 15], [15, 21], [21, 15], [15, 21], [21, 19]])).ok, true);
  assert.deepEqual(checkGames(five, g([[21, 15], [21, 15]])), { ok: false, games: [], match: { problem: "too_few_games" } });
  assert.deepEqual(checkGames(five, g([[21, 15], [21, 15], [21, 15], [21, 15]])), { ok: false, games: [], match: { problem: "too_many_games", game: 3 } });
  assert.equal(checkGames(to15, g([[15, 9], [15, 13]])).ok, true);
});

test("what a person may pick: the club's rules first, the sport's usual variants, nothing else", () => {
  const c = entryChoices(bad);
  assert.deepEqual(c.targets.map((t) => t.target), [21, 15]);
  assert.deepEqual(c.bestOf, [3, 1, 5]);
  assert.deepEqual(pickRuleSet(bad), bad);
  assert.equal(pickRuleSet(bad, { target: 11 }), null);
  assert.equal(pickRuleSet(bad, { bestOf: 7 }), null);
  assert.equal(pickRuleSet(bad, { bestOf: 2 }), null);
  // A club that plays to 15 by default still offers 21.
  const club15 = clubRuleSet("badminton", { target: 15, cap: 21, bestOf: 1 })!;
  assert.deepEqual(club15, { sport: "badminton", target: 15, winBy: 2, cap: 21, bestOf: 1 });
  assert.deepEqual(pickRuleSet(club15), club15);
  assert.equal(pickRuleSet(club15, { target: 21 })!.cap, 30);
  // A club's nonsense falls back to the sport's rules.
  assert.deepEqual(clubRuleSet("badminton", { target: 21, cap: 20 }), bad);
  assert.deepEqual(clubRuleSet("badminton", "x"), bad);
  assert.deepEqual(clubRuleSet("badminton", { bestOf: 4 }), bad);
  assert.equal(clubRuleSet("football", {}), null);
});

test("which of a club's sports can be recorded here", () => {
  assert.equal(scoredSportOf(["badminton"]), "badminton");
  assert.equal(scoredSportOf(["football", "pickleball", "badminton"]), "pickleball");
  assert.equal(scoredSportOf(["football", "curling"]), null);
  assert.equal(scoredSportOf([]), null);
  assert.ok(ruleSetFor("pickleball") && ruleSetFor("volleyball"));
  assert.equal(ruleSetFor("futsal"), null);
  assert.equal(Object.keys(SCORING).includes("badminton"), true);
});

test("who played: two is singles, four is doubles with a named partner, nothing else", () => {
  assert.deepEqual(sidesFor({ inGame: [5, 6], enteredBy: 6 }), { ok: true, a: [6], b: [5], discipline: "singles" });
  assert.deepEqual(sidesFor({ inGame: [1, 2, 3, 4], enteredBy: 3, partnerId: 1 }), { ok: true, a: [3, 1], b: [2, 4], discipline: "doubles" });
  assert.deepEqual(sidesFor({ inGame: [1, 2, 3, 4], enteredBy: 3 }), { ok: false, code: "partner_required" });
  assert.deepEqual(sidesFor({ inGame: [1, 2, 3, 4], enteredBy: 3, partnerId: 3 }), { ok: false, code: "partner_invalid" });
  assert.deepEqual(sidesFor({ inGame: [1, 2, 3, 4], enteredBy: 3, partnerId: 9 }), { ok: false, code: "partner_invalid" });
  assert.deepEqual(sidesFor({ inGame: [5, 6], enteredBy: 6, partnerId: 5 }), { ok: false, code: "partner_invalid" });
  assert.deepEqual(sidesFor({ inGame: [1, 2, 3], enteredBy: 1 }), { ok: false, code: "players_invalid" });
  assert.deepEqual(sidesFor({ inGame: [1, 2, 3, 4, 5, 6], enteredBy: 1, partnerId: 2 }), { ok: false, code: "players_invalid" });
  assert.deepEqual(sidesFor({ inGame: [1, 2], enteredBy: 9 }), { ok: false, code: "not_in_game" });
  assert.deepEqual(sidesFor({ inGame: [1, 1], enteredBy: 1 }), { ok: false, code: "players_invalid" });
});

test("status on entry: validated at once, or waiting for the other side", () => {
  assert.deepEqual(statusOnEntry(false), { status: "validated", validatedBy: "rules" });
  assert.deepEqual(statusOnEntry(true), { status: "entered", validatedBy: null });
});

test("transitions: who may confirm, dispute, withdraw and settle", () => {
  const T = transition;
  // The other side confirms: waiting -> validated; an already validated one just gets the word (once).
  assert.deepEqual(T("entered", "confirm", "other"), { ok: true, status: "validated", validatedBy: "confirmed", changed: true });
  assert.deepEqual(T("validated", "confirm", "other"), { ok: true, status: "validated", changed: true });
  assert.deepEqual(T("validated", "confirm", "other", true), { ok: true, status: "validated", changed: false });
  // The side that entered it can't confirm or dispute its own score.
  assert.deepEqual(T("entered", "confirm", "entering"), { ok: false, code: "wrong_side" });
  assert.deepEqual(T("entered", "dispute", "entering"), { ok: false, code: "wrong_side" });
  assert.deepEqual(T("validated", "dispute", "entering"), { ok: false, code: "wrong_side" });
  // Dispute leaves it unvalidated, from waiting or from validated; again changes nothing.
  assert.deepEqual(T("entered", "dispute", "other"), { ok: true, status: "disputed", changed: true });
  assert.deepEqual(T("validated", "dispute", "other"), { ok: true, status: "disputed", changed: true });
  assert.deepEqual(T("disputed", "dispute", "other"), { ok: true, status: "disputed", changed: false });
  assert.deepEqual(T("disputed", "confirm", "other"), { ok: false, code: "disputed" });
  // Withdraw: only the entering side, only while it waits.
  assert.deepEqual(T("entered", "withdraw", "entering"), { ok: true, status: "void", changed: true });
  assert.deepEqual(T("entered", "withdraw", "other"), { ok: false, code: "wrong_side" });
  assert.deepEqual(T("validated", "withdraw", "entering"), { ok: false, code: "already_validated" });
  assert.deepEqual(T("disputed", "withdraw", "entering"), { ok: false, code: "disputed" });
  // Admin settles: a disputed (or waiting) result is validated as typed or voided; others can't.
  assert.deepEqual(T("disputed", "admin_validate", "admin"), { ok: true, status: "validated", validatedBy: "admin", changed: true });
  assert.deepEqual(T("entered", "admin_validate", "admin"), { ok: true, status: "validated", validatedBy: "admin", changed: true });
  assert.deepEqual(T("validated", "admin_validate", "admin"), { ok: true, status: "validated", changed: false });
  assert.deepEqual(T("disputed", "admin_void", "admin"), { ok: true, status: "void", changed: true });
  assert.deepEqual(T("validated", "admin_void", "admin"), { ok: true, status: "void", changed: true });
  assert.deepEqual(T("void", "admin_void", "admin"), { ok: true, status: "void", changed: false });
  assert.deepEqual(T("void", "admin_validate", "admin"), { ok: false, code: "void" });
  assert.deepEqual(T("disputed", "admin_validate", "other"), { ok: false, code: "forbidden" });
  assert.deepEqual(T("disputed", "admin_void", "entering"), { ok: false, code: "forbidden" });
  // Nothing moves a void result.
  for (const a of ["confirm", "dispute", "withdraw"] as const) for (const s of ["entering", "other"] as const) assert.deepEqual(T("void", a, s), { ok: false, code: "void" });
});

test("only a validated result counts towards a rating, and it counts once as a verified match", () => {
  const facts = { id: 7, clubId: 1, sideA: [1, 2], sideB: [3, 4], playedOn: "2026-12-08", winner: "a", validatedBy: "confirmed" };
  const v = verifyMatchResult({ ...facts, status: "validated" }, "badminton");
  assert.deepEqual(v.match, { id: "result:1:7", source: "match-result", sport: "badminton", clubId: 1, date: "2026-12-08", sideA: [1, 2], sideB: [3, 4], winner: "a" });
  assert.equal(verifyMatchResult({ ...facts, status: "validated", validatedBy: "admin" }, "badminton").match?.id, "result:1:7");
  // Validated on the entering side's word alone: it waits for the other side (or an admin) before it moves a rating (2.1).
  assert.equal(verifyMatchResult({ ...facts, status: "validated", validatedBy: "rules" }, "badminton").excluded, "not_confirmed_by_opponent");
  assert.equal(verifyMatchResult({ ...facts, status: "validated", validatedBy: null }, "badminton").excluded, "not_confirmed_by_opponent");
  assert.equal(verifyMatchResult({ ...facts, status: "entered" }, "badminton").excluded, "not_confirmed_by_opponent");
  assert.equal(verifyMatchResult({ ...facts, status: "disputed" }, "badminton").excluded, "disputed");
  assert.equal(verifyMatchResult({ ...facts, status: "void" }, "badminton").excluded, "void");
  assert.equal(verifyMatchResult({ ...facts, status: "validated", sideB: [2, 4] }, "badminton").excluded, "bad_players");
  assert.equal(verifyMatchResult({ ...facts, status: "validated", playedOn: null }, "badminton").excluded, "no_date");
  assert.equal(verifyMatchResult({ ...facts, status: "validated", winner: null }, "badminton").excluded, "no_score");
});
