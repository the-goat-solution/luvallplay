// Mexicano pairings (build sheet item 2.6): packages/core/src/rotation/mexicano.ts.
// Pure: no database. The proof of "round 2 pairings follow round 1 standings":
// 8 players on 2 courts are scored in round 1, and round 2 puts the top four of
// the table on court 1 (1st + 4th against 2nd + 3rd) and the next four on court 2.
import { test } from "node:test";
import assert from "node:assert/strict";
import { courtsInUse, mexicanoProblem, planMexicanoRound, sitOutsPerRound, standings, type ScheduleRound } from "@luvallplay/core/rotation";

type Round = ScheduleRound<number>;
type Match = Round["matches"][number];

const people = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
const sorted = (xs: readonly number[]) => [...xs].sort((a, b) => a - b);
const m = (court: number, a: [number, number], b: [number, number]): Match => ({ court, a, b });
/** The two pairs of a match as sorted "x+y" labels. */
const pairs = (x: Match) => [x.a, x.b].map((s) => sorted(s).join("+")).sort();
const label = (pair: readonly number[]) => sorted(pair).join("+");
const everyone = (r: Round) => sorted([...r.matches.flatMap((x) => [...x.a, ...x.b]), ...r.byes]);
const onCourt = (r: Round, c: number) => {
  const x = r.matches.find((y) => y.court === c)!;
  return sorted([...x.a, ...x.b]);
};
/** Every pair that partnered in a round. */
const partnered = (r: Round) => new Set(r.matches.flatMap((x) => pairs(x)));

/** The table after `rounds`, where match i got scores[i]. */
function table(players: number[], rounds: Round[], scores: [number, number][]) {
  return standings(
    players,
    rounds.flatMap((r) => r.matches).map((x, i) => ({ a: x.a, b: x.b, scoreA: scores[i][0], scoreB: scores[i][1] })),
  );
}

test("8 players, 2 courts: round 2 follows the table after round 1 (court 1 the top four, 1st + 4th against 2nd + 3rd)", () => {
  const players = people(8);
  const r1 = planMexicanoRound({ players, courts: 2, previous: [], seed: "night" });
  assert.equal(r1.round, 1);
  assert.deepEqual(everyone(r1), players);
  assert.equal(r1.matches.length, 2);
  const [c1, c2] = r1.matches;
  // Court 1 side a wins 20 to 4, court 2 side a wins 15 to 9.
  const t1 = table(players, [r1], [[20, 4], [15, 9]]);
  assert.deepEqual(t1.map((r) => r.rank), [1, 1, 3, 3, 5, 5, 7, 7]);
  assert.deepEqual(new Set(t1.slice(0, 2).map((r) => r.player)), new Set(c1.a));
  assert.deepEqual(new Set(t1.slice(2, 4).map((r) => r.player)), new Set(c2.a));
  const r2 = planMexicanoRound({ players, courts: 2, previous: [r1], standings: t1, seed: "night" });
  assert.equal(r2.round, 2);
  assert.deepEqual(everyone(r2), players);
  // Court 1: the top four of the table (both winning sides). Court 2: the other four.
  assert.deepEqual(onCourt(r2, 1), sorted([...c1.a, ...c2.a]));
  assert.deepEqual(onCourt(r2, 2), sorted([...c2.b, ...c1.b]));
  // Nobody partners the person they partnered in round 1.
  const before = partnered(r1);
  for (const x of r2.matches) for (const pair of [x.a, x.b]) assert.ok(!before.has(label(pair)), `${pair} partnered last round`);
});

test("a clear table gives the classic split: 1st + 4th against 2nd + 3rd on each court", () => {
  const players = people(8);
  const clear = players.map((p) => ({ player: p, rank: p }));
  // Round 1 split them 1+3 / 2+4 and 5+7 / 6+8, so the classic split repeats nobody.
  const first: Round = { round: 1, matches: [m(1, [1, 3], [2, 4]), m(2, [5, 7], [6, 8])], byes: [] };
  const r = planMexicanoRound({ players, courts: 2, previous: [first], standings: clear, seed: 1 });
  assert.deepEqual(r.matches, [m(1, [1, 4], [2, 3]), m(2, [5, 8], [6, 7])]);
});

test("a repeat of the partners from the round just played is avoided when a fair alternative exists", () => {
  const players = people(8);
  const clear = players.map((p) => ({ player: p, rank: p }));
  // Last round 1 + 4 and 2 + 3 partnered: the classic split would repeat both, so 1 + 3 against 2 + 4.
  const prev: Round = { round: 1, matches: [m(1, [1, 4], [2, 3]), m(2, [5, 8], [6, 7])], byes: [] };
  assert.deepEqual(planMexicanoRound({ players, courts: 2, previous: [prev], standings: clear, seed: 1 }).matches, [m(1, [1, 3], [2, 4]), m(2, [5, 7], [6, 8])]);
  // Only one of the classic pairs repeats (1 + 4): the classic split is still not used.
  const one: Round = { round: 1, matches: [m(1, [1, 4], [2, 5]), m(2, [3, 8], [6, 7])], byes: [] };
  const r = planMexicanoRound({ players, courts: 2, previous: [one], standings: clear, seed: 1 });
  const before = partnered(one);
  for (const x of r.matches) for (const pair of [x.a, x.b]) assert.ok(!before.has(label(pair)), `${pair} partnered last round`);
  // The same partners two rounds ago (not the round before) don't count: the classic split is back.
  const between: Round = { round: 2, matches: [m(1, [1, 3], [2, 4]), m(2, [5, 7], [6, 8])], byes: [] };
  assert.deepEqual(planMexicanoRound({ players, courts: 2, previous: [prev, between], standings: clear, seed: 1 }).matches, [m(1, [1, 4], [2, 3]), m(2, [5, 8], [6, 7])]);
});

test("12 players, 3 courts: the table is cut into fours, best on court 1", () => {
  const players = people(12);
  const first = planMexicanoRound({ players, courts: 3, previous: [], seed: 8 });
  assert.equal(first.matches.length, 3);
  assert.deepEqual(everyone(first), players);
  // Player 12 leads, then 11 and so on down to 1.
  const t = players.map((p) => ({ player: p, rank: 13 - p }));
  const r2 = planMexicanoRound({ players, courts: 3, previous: [first], standings: t, seed: 8 });
  assert.deepEqual(onCourt(r2, 1), [9, 10, 11, 12]);
  assert.deepEqual(onCourt(r2, 2), [5, 6, 7, 8]);
  assert.deepEqual(onCourt(r2, 3), [1, 2, 3, 4]);
  // Each court is 1st + 4th against 2nd + 3rd, or the next split down when that repeats a partner from round 1.
  const before = partnered(first);
  for (const x of r2.matches) {
    for (const pair of [x.a, x.b]) assert.ok(!before.has(label(pair)), `${pair} partnered last round`);
    const [hi, , , lo] = onCourt(r2, x.court).reverse();
    const classic = [`${Math.min(hi, lo)}+${Math.max(hi, lo)}`];
    if (!classic.some((c) => before.has(c))) assert.ok(pairs(x).includes(classic[0]), `court ${x.court}: the classic split when nothing repeats`);
  }
});

test("12 players, 3 courts, a hand-made clear table: exact pairings on every court", () => {
  const players = people(12);
  const t = players.map((p) => ({ player: p, rank: p }));
  const first: Round = { round: 1, matches: [m(1, [1, 2], [3, 4]), m(2, [5, 6], [7, 8]), m(3, [9, 10], [11, 12])], byes: [] };
  assert.deepEqual(planMexicanoRound({ players, courts: 3, previous: [first], standings: t, seed: 2 }).matches, [m(1, [1, 4], [2, 3]), m(2, [5, 8], [6, 7]), m(3, [9, 12], [10, 11])]);
});

test("more players than court places: sit-outs are shared (never more than one apart), not back to back, and not decided by the table", () => {
  for (const [n, courts] of [[9, 2], [10, 2], [11, 2], [13, 3], [14, 2]] as const) {
    const players = people(n);
    const rounds: Round[] = [];
    const sitting = sitOutsPerRound(n, courts);
    for (let i = 0; i < 2 * n; i++) {
      // Whoever wins is made up: court 1 side a wins big, others draw or lose.
      const scores = rounds.flatMap((r) => r.matches).map((_, j) => (j % 3 === 0 ? ([20, 4] as [number, number]) : ([12, 12] as [number, number])));
      const t = rounds.length === 0 ? undefined : table(players, rounds, scores);
      rounds.push(planMexicanoRound({ players, courts, previous: rounds, standings: t, seed: `s${n}` }));
    }
    const k = courtsInUse(n, courts);
    const byes = new Map(players.map((p) => [p, 0]));
    rounds.forEach((r, i) => {
      assert.deepEqual(everyone(r), players, `${n}/${courts} round ${i + 1}: everyone placed exactly once`);
      assert.deepEqual(r.matches.map((x) => x.court), Array.from({ length: k }, (_, c) => c + 1));
      assert.equal(r.byes.length, sitting);
      for (const p of r.byes) byes.set(p, byes.get(p)! + 1);
      const counts = [...byes.values()];
      assert.ok(Math.max(...counts) - Math.min(...counts) <= 1, `${n}/${courts} after round ${i + 1}: sit-outs ${counts.join(",")}`);
      // Back to back only when more than half the players sit each round (nobody else could take the turn).
      if (i > 0 && sitting * 2 <= n) for (const p of r.byes) assert.ok(!rounds[i - 1].byes.includes(p), `${n}/${courts} round ${r.round}: ${p} sat out twice running`);
    });
  }
});

test("round 1 is seeded: the same seed gives the same draw, another seed another; levels put the strongest on court 1", () => {
  const players = people(8);
  const a = planMexicanoRound({ players, courts: 2, previous: [], seed: 42 });
  assert.deepEqual(planMexicanoRound({ players, courts: 2, previous: [], seed: 42 }), a);
  assert.notDeepEqual(planMexicanoRound({ players, courts: 2, previous: [], seed: 43 }), a);
  assert.deepEqual(planMexicanoRound({ players, courts: 2, previous: [] }), planMexicanoRound({ players, courts: 2, previous: [], seed: 1 }), "the default seed is fixed, not random");
  const levels = new Map(players.map((p) => [p, p * 10]));
  const byLevel = planMexicanoRound({ players, courts: 2, previous: [], levels, seed: 42 });
  assert.deepEqual(onCourt(byLevel, 1), [5, 6, 7, 8], "the four strongest start on court 1");
  assert.deepEqual(pairs(byLevel.matches[0]), ["5+8", "6+7"], "1st + 4th against 2nd + 3rd");
  assert.deepEqual(onCourt(byLevel, 2), [1, 2, 3, 4]);
  // A player with a level plays before players without one.
  const some = planMexicanoRound({ players, courts: 2, previous: [], levels: new Map([[8, 1]]), seed: 42 });
  assert.ok(onCourt(some, 1).includes(8));
});

test("ties are settled the same way every time, by the seed and not by who was picked first", () => {
  const players = people(8);
  const level = players.map((p) => ({ player: p, rank: 1 }));
  const prev: Round = { round: 1, matches: [m(1, [1, 2], [3, 4]), m(2, [5, 6], [7, 8])], byes: [] };
  const a = planMexicanoRound({ players, courts: 2, previous: [prev], standings: level, seed: "x" });
  assert.deepEqual(planMexicanoRound({ players, courts: 2, previous: [prev], standings: level, seed: "x" }), a);
  // The order the players were picked in doesn't decide a tie.
  const reversed = planMexicanoRound({ players: [...players].reverse(), courts: 2, previous: [prev], standings: [...level].reverse(), seed: "x" });
  assert.deepEqual(reversed.matches.map(pairs), a.matches.map(pairs));
  // Over many seeds the first player picked isn't always on court 1.
  const courts = new Set(Array.from({ length: 30 }, (_, i) => planMexicanoRound({ players, courts: 2, previous: [prev], standings: level, seed: i }).matches.find((x) => [...x.a, ...x.b].includes(1))!.court));
  assert.equal(courts.size, 2);
  // A tie never lifts anyone over a better rank: the four at rank 1 are always the ones on court 1.
  const split = players.map((p) => ({ player: p, rank: p <= 4 ? 1 : 5 }));
  for (let i = 0; i < 10; i++) assert.deepEqual(onCourt(planMexicanoRound({ players, courts: 2, previous: [prev], standings: split, seed: i }), 1), [1, 2, 3, 4]);
});

test("a whole night with a changing table keeps the rules: everyone placed, courts in order, no immediate repeat", () => {
  const players = people(8);
  const rounds: Round[] = [];
  for (let i = 0; i < 12; i++) {
    const scores = rounds.flatMap((r) => r.matches).map((_, j) => [(j * 7) % 25, 24 - ((j * 7) % 25)] as [number, number]);
    const t = rounds.length ? table(players, rounds, scores) : undefined;
    const r = planMexicanoRound({ players, courts: 2, previous: rounds, standings: t, seed: 9 });
    assert.deepEqual(everyone(r), players);
    assert.deepEqual(r.matches.map((x) => x.court), [1, 2]);
    if (rounds.length) {
      const before = partnered(rounds[rounds.length - 1]);
      for (const x of r.matches) for (const pair of [x.a, x.b]) assert.ok(!before.has(label(pair)), `round ${r.round}: ${pair} partnered last round`);
    }
    rounds.push(r);
  }
});

test("what can't be planned is named; from round 2 the table is required", () => {
  const players = people(8);
  assert.equal(mexicanoProblem({ players: people(3), courts: 1, previous: [] }), "players_invalid");
  assert.equal(mexicanoProblem({ players: [1, 2, 3, 3], courts: 1, previous: [] }), "players_duplicate");
  assert.equal(mexicanoProblem({ players, courts: 0, previous: [] }), "courts_invalid");
  const r1 = planMexicanoRound({ players, courts: 2, previous: [], seed: 1 });
  assert.equal(mexicanoProblem({ players, courts: 2, previous: [r1] }), "standings_required");
  assert.throws(() => planMexicanoRound({ players, courts: 2, previous: [r1] }), RangeError);
  assert.equal(mexicanoProblem({ players, courts: 2, previous: [] }), null);
  const full = Array.from({ length: 40 }, (_, i) => ({ ...r1, round: i + 1 }));
  assert.equal(mexicanoProblem({ players, courts: 2, previous: full, standings: [] }), "rounds_invalid", "a night has at most 40 rounds");
});
