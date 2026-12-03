// D0.4: table-driven badminton score checks, plus club variants (games to 15, best of 1/5).
// BWF figures (21, win by 2, cap 30, best of 3): from memory, to verify against BWF Laws of Badminton.
import { test } from "node:test";
import assert from "node:assert/strict";
import { SCORING, checkMatch, isValidGame, withVariant, type GameScore, type MatchVerdict } from "@luvallplay/core/scoring";

const b = SCORING.badminton;

const gameTable: [a: number, b: number, valid: boolean, why: string][] = [
  [21, 0, true, "shutout"], [21, 19, true, "win by 2"], [19, 21, true, "order does not matter"], [20, 22, true, "order, extended"],
  [21, 20, false, "only 1 clear"], [22, 20, true, "extended"], [23, 21, true, "extended"], [29, 27, true, "extended"],
  [29, 29, false, "level, play goes to 30"], [30, 29, true, "cap wins"], [29, 30, true, "cap wins, reversed"],
  [30, 28, true, "30-28 is also 2 clear"], [30, 27, false, "would have ended at 29-27"], [30, 30, false, "level"],
  [31, 29, false, "above cap"], [22, 19, false, "ended at 21-19"], [20, 18, false, "target not reached"],
  [0, 0, false, "nothing played"], [-1, 21, false, "negative"], [21, -1, false, "negative"],
  [21.5, 10, false, "non-integer"], [21, 10.5, false, "non-integer"], [NaN, 21, false, "NaN"], [Infinity, 0, false, "infinite"],
];
test("badminton: one game", () => {
  for (const [x, y, valid, why] of gameTable) assert.equal(isValidGame(b.game, x, y), valid, `${x}-${y} (${why})`);
});

const ok = (winner: "a" | "b", gamesA: number, gamesB: number): MatchVerdict => ({ ok: true, winner, gamesA, gamesB });
const bad = (reason: "bad_format" | "too_few_games" | "too_many_games" | "bad_game", game?: number): MatchVerdict =>
  game === undefined ? { ok: false, reason } : { ok: false, reason, game };

const matchTable: [name: string, games: GameScore[], bestOf: number | undefined, expected: MatchVerdict][] = [
  ["2-0", [[21, 15], [21, 18]], undefined, ok("a", 2, 0)],
  ["0-2", [[15, 21], [18, 21]], undefined, ok("b", 0, 2)],
  ["2-1 with 30-29 decider", [[21, 15], [18, 21], [29, 30]], undefined, ok("b", 1, 2)],
  ["third game after 2-0", [[21, 15], [21, 18], [21, 9]], undefined, bad("too_many_games")],
  ["one game only, best of 3", [[21, 15]], undefined, bad("too_few_games")],
  ["1-1 undecided", [[21, 15], [15, 21]], undefined, bad("too_few_games")],
  ["no games", [], undefined, bad("too_few_games")],
  ["bad second game 21-20", [[21, 15], [21, 20]], undefined, bad("bad_game", 1)],
  ["negative score", [[-1, 21], [21, 5]], undefined, bad("bad_game", 0)],
  ["0-0 game", [[0, 0], [21, 5]], undefined, bad("bad_game", 0)],
  ["best of 1 valid", [[21, 15]], 1, ok("a", 1, 0)],
  ["best of 1, two games", [[21, 15], [21, 15]], 1, bad("too_many_games")],
  ["even best-of", [[21, 15], [21, 15]], 2, bad("bad_format")],
  ["best of 5 not a badminton default", [[21, 1], [21, 1], [21, 1]], 5, bad("bad_format")],
];
test("badminton: whole match", () => {
  for (const [name, games, bestOf, expected] of matchTable) {
    assert.deepEqual(bestOf === undefined ? checkMatch(b, games) : checkMatch(b, games, bestOf), expected, name);
  }
});

test("club variants: games to 15, cap, best of 1 and 5 via withVariant", () => {
  const to15 = withVariant(b, { target: 15, cap: 21 });
  const cases: [number, number, boolean][] = [[15, 0, true], [15, 13, true], [16, 14, true], [21, 20, true], [20, 21, true], [15, 14, false], [21, 18, false], [22, 20, false], [21, 21, false], [14, 0, false]];
  for (const [x, y, valid] of cases) assert.equal(isValidGame(to15.game, x, y), valid, `to 15 cap 21: ${x}-${y}`);
  assert.deepEqual(checkMatch(to15, [[15, 10], [15, 13]]), ok("a", 2, 0));
  assert.deepEqual(checkMatch(to15, [[21, 10], [15, 13]]), bad("bad_game", 0));
  assert.deepEqual(checkMatch(to15, [[15, 10], [15, 13], [15, 1]]), bad("too_many_games"));

  const bo5 = withVariant(b, { bestOf: 5 });
  assert.deepEqual(checkMatch(bo5, [[21, 1], [21, 1], [21, 1]]), ok("a", 3, 0));
  assert.deepEqual(checkMatch(bo5, [[21, 1], [21, 1]]), bad("too_few_games"));
  assert.deepEqual(checkMatch(bo5, [[21, 1], [21, 1], [21, 1], [21, 1]]), bad("too_many_games"));
  assert.deepEqual(checkMatch(bo5, [[21, 1], [1, 21], [21, 1], [1, 21], [30, 29]]), ok("a", 3, 2));
  assert.deepEqual(checkMatch(bo5, [[21, 1], [21, 1]], 3), ok("a", 2, 0));

  const bo1 = withVariant(b, { bestOf: 1 });
  assert.deepEqual(checkMatch(bo1, [[21, 15]]), ok("a", 1, 0));
  assert.deepEqual(checkMatch(bo1, [[21, 15], [21, 15]]), bad("too_many_games"));

  // No cap at all, and the original pack is untouched.
  assert.equal(isValidGame(withVariant(b, { cap: null }).game, 31, 29), true);
  assert.equal(isValidGame(b.game, 31, 29), false);
  assert.deepEqual(b.bestOf, [3, 1]);
});

test("withVariant rejects numbers that cannot make a game", () => {
  for (const v of [{ target: 0 }, { target: 15.5 }, { cap: 21 }, { target: 15, cap: 15 }, { winBy: 0 }, { bestOf: 2 }, { bestOf: 0 }]) {
    assert.throws(() => withVariant(b, v), v.toString());
  }
  assert.throws(() => withVariant(SCORING.futsal, {}));
});
