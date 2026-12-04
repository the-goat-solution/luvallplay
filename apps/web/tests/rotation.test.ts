// Rotating-partner social nights (build sheet item 2.3): packages/core/src/rotation.
// The schedule generator on a table of nights (the 8-player, 2-court night that
// must have no repeated partners, odd counts, more players than court places,
// one court, three courts, more rounds than a full rotation), the standings
// and the score and set-up rules. Pure: no database.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  checkScore,
  checkSetup,
  circleRounds,
  courtsInUse,
  defaultRounds,
  generateSchedule,
  scheduleProblem,
  scheduleStats,
  sitOutsPerRound,
  standings,
  type Schedule,
} from "@luvallplay/core/rotation";

const people = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

/** What must hold for every schedule: the shape, who is where, and the stats agree with a count made here. */
function assertSound(s: Schedule<number>, n: number, courts: number, rounds: number) {
  const k = courtsInUse(n, courts);
  assert.equal(s.rounds.length, rounds);
  s.rounds.forEach((r, i) => {
    assert.equal(r.round, i + 1);
    assert.equal(r.matches.length, k, `round ${r.round} uses ${k} courts`);
    assert.deepEqual(
      r.matches.map((m) => m.court),
      Array.from({ length: k }, (_, c) => c + 1),
      `round ${r.round}: courts 1..${k}, once each`,
    );
    const seen = [...r.matches.flatMap((m) => [...m.a, ...m.b]), ...r.byes];
    assert.equal(seen.length, n, `round ${r.round}: everyone is placed`);
    assert.deepEqual([...seen].sort((a, b) => a - b), people(n), `round ${r.round}: nobody twice, nobody missing`);
    assert.equal(r.byes.length, sitOutsPerRound(n, courts));
  });
  // A count made here, independently of scheduleStats.
  const together = new Map<string, number>();
  const bump = (m: Map<string, number>, x: number, y: number) => m.set(`${Math.min(x, y)}-${Math.max(x, y)}`, (m.get(`${Math.min(x, y)}-${Math.max(x, y)}`) ?? 0) + 1);
  for (const r of s.rounds) for (const m of r.matches) {
    bump(together, m.a[0], m.a[1]);
    bump(together, m.b[0], m.b[1]);
  }
  const repeats = [...together.values()].reduce((sum, c) => sum + Math.max(0, c - 1), 0);
  assert.equal(s.stats.partnerRepeats, repeats);
  assert.deepEqual(scheduleStats(people(n), courts, s.rounds), s.stats);
}

test("8 players, 2 courts: 7 rounds, nobody partners anybody twice, everyone plays every round", () => {
  const s = generateSchedule({ players: people(8), courts: 2, seed: "night-1" });
  assertSound(s, 8, 2, 7);
  assert.equal(s.stats.partnerRepeats, 0);
  assert.equal(s.stats.maxPartnerCount, 1);
  // Each player partners each of the other seven exactly once.
  for (const p of people(8)) {
    const partners = s.rounds.map((r) => r.matches.flatMap((m) => [m.a, m.b]).find((pair) => pair.includes(p))!.find((x) => x !== p)!);
    assert.deepEqual([...partners].sort((a, b) => a - b), people(8).filter((x) => x !== p), `player ${p}`);
  }
  assert.equal(s.stats.byesMax, 0);
  // Opponents are shared out: 14 meetings each over 7 others, so nobody meets another more than 4 times.
  assert.ok(s.stats.maxOpponentCount <= 4, `max opponent count ${s.stats.maxOpponentCount}`);
  assert.ok(s.stats.opponentRepeats <= 34, `opponent repeats ${s.stats.opponentRepeats}`);
});

test("the same seed gives the same night, another seed another one, and the players' own ids are kept", () => {
  const a = generateSchedule({ players: people(8), courts: 2, seed: 42 });
  const b = generateSchedule({ players: people(8), courts: 2, seed: 42 });
  const c = generateSchedule({ players: people(8), courts: 2, seed: 43 });
  assert.deepEqual(a, b);
  assert.notDeepEqual(a.rounds, c.rounds);
  const ids = ["ann", "ben", "cat", "dev", "eli", "fay", "gus", "hal"];
  const named = generateSchedule({ players: ids, courts: 2, seed: 42 });
  assert.equal(named.stats.partnerRepeats, 0);
  assert.deepEqual(named.rounds.flatMap((r) => r.matches.flatMap((m) => [...m.a, ...m.b])).filter((p, i, all) => all.indexOf(p) === i).sort(), ids);
});

// players, courts, rounds expected, partner repeats allowed, sit-out spread allowed, sit-outs per round
const NIGHTS: [string, number, number, number, number, number][] = [
  ["4 players, 1 court", 4, 1, 3, 0, 0],
  ["5 players, 1 court (one sits out each round)", 5, 1, 5, 0, 0],
  ["6 players, 1 court (two sit out)", 6, 1, 5, 0, 1],
  ["7 players, 2 courts (only one court fills)", 7, 2, 7, 0, 0],
  ["9 players, 2 courts (an odd count)", 9, 2, 9, 0, 0],
  ["10 players, 2 courts", 10, 2, 9, 0, 1],
  ["11 players, 2 courts", 11, 2, 11, 0, 0],
  ["12 players, 3 courts", 12, 3, 11, 0, 0],
  ["13 players, 3 courts", 13, 3, 13, 0, 0],
  ["16 players, 4 courts", 16, 4, 15, 0, 0],
  ["20 players, 2 courts (more players than court places)", 20, 2, 19, 0, 1],
  ["8 players, 5 courts (more courts than four-a-side games)", 8, 5, 7, 0, 0],
];
for (const [name, n, courts, rounds, repeatsAllowed, spreadAllowed] of NIGHTS) {
  test(`${name}: ${rounds} rounds, partners repeat at most ${repeatsAllowed} times, sit-outs differ by at most ${Math.max(spreadAllowed, 0)}`, () => {
    const s = generateSchedule({ players: people(n), courts, seed: `table-${n}-${courts}` });
    assertSound(s, n, courts, rounds);
    assert.ok(s.stats.partnerRepeats <= repeatsAllowed, `${s.stats.partnerRepeats} repeated partners`);
    assert.ok(s.stats.byesMax - s.stats.byesMin <= Math.max(spreadAllowed, n % 2 === 1 || n > 4 * courtsInUse(n, courts) ? 1 : 0), `sit-outs ${s.stats.byesMin}..${s.stats.byesMax}`);
    assert.ok(s.stats.maxOpponentCount <= 5, `max opponent count ${s.stats.maxOpponentCount}`);
  });
}

test("more players than court places: the rest take turns, nobody sits out much more than another", () => {
  const s = generateSchedule({ players: people(14), courts: 2, rounds: 14, seed: 7 });
  assertSound(s, 14, 2, 14);
  assert.equal(sitOutsPerRound(14, 2), 6);
  assert.equal(s.stats.partnerRepeats, 0);
  assert.ok(s.stats.byesMax - s.stats.byesMin <= 1, `${s.stats.byesMin}..${s.stats.byesMax}`);
  // 14 rounds x 8 places = 112 places over 14 players: 8 games each.
  const played = new Map<number, number>();
  for (const r of s.rounds) for (const m of r.matches) for (const p of [...m.a, ...m.b]) played.set(p, (played.get(p) ?? 0) + 1);
  assert.deepEqual([...new Set(played.values())].sort(), [8]);
});

test("more rounds than a full rotation: partners repeat as few times as they must", () => {
  // 4 players: three rounds use every pairing once; five rounds is ten partnerships over six pairs, so four repeats at least.
  const s = generateSchedule({ players: people(4), courts: 1, rounds: 5, seed: 3 });
  assertSound(s, 4, 1, 5);
  assert.equal(s.stats.partnerRepeats, 4);
  // 8 players, 10 rounds: 20 partnerships over 28 pairs, so a good schedule repeats nobody until all 28 are used... which here are 7 rounds' worth.
  const t = generateSchedule({ players: people(8), courts: 2, rounds: 10, seed: 3 });
  assertSound(t, 8, 2, 10);
  assert.ok(t.stats.partnerRepeats <= 12, `${t.stats.partnerRepeats} repeats over 10 rounds of 8 players`);
  assert.ok(t.stats.maxPartnerCount <= 2);
});

test("fewer rounds than a full rotation never repeat a partner", () => {
  const s = generateSchedule({ players: people(8), courts: 2, rounds: 4, seed: 9 });
  assertSound(s, 8, 2, 4);
  assert.equal(s.stats.partnerRepeats, 0);
});

test("courts are shared out: nobody is stuck on one court", () => {
  const s = generateSchedule({ players: people(12), courts: 3, seed: "courts" });
  const onCourt = new Map<string, number>();
  for (const r of s.rounds) for (const m of r.matches) for (const p of [...m.a, ...m.b]) onCourt.set(`${p}/${m.court}`, (onCourt.get(`${p}/${m.court}`) ?? 0) + 1);
  for (const p of people(12)) {
    const counts = [1, 2, 3].map((c) => onCourt.get(`${p}/${c}`) ?? 0);
    assert.ok(Math.max(...counts) - Math.min(...counts) <= 4, `player ${p}: ${counts.join("/")}`);
    assert.ok(Math.min(...counts) >= 1, `player ${p} plays on every court: ${counts.join("/")}`);
  }
});

test("the circle method pairs every two players exactly once", () => {
  for (const m of [4, 6, 8, 10, 14]) {
    const seen = new Set<string>();
    for (const round of circleRounds(m)) {
      assert.equal(round.length, m / 2);
      assert.deepEqual(round.flat().sort((a, b) => a - b), Array.from({ length: m }, (_, i) => i));
      for (const [x, y] of round) seen.add(`${Math.min(x, y)}-${Math.max(x, y)}`);
    }
    assert.equal(seen.size, (m * (m - 1)) / 2, `m=${m}`);
  }
});

test("what can't be scheduled is named, and the generator refuses it", () => {
  assert.equal(scheduleProblem({ players: people(3), courts: 1 }), "players_invalid");
  assert.equal(scheduleProblem({ players: people(49), courts: 1 }), "players_invalid");
  assert.equal(scheduleProblem({ players: [1, 2, 3, 3], courts: 1 }), "players_duplicate");
  assert.equal(scheduleProblem({ players: people(8), courts: 0 }), "courts_invalid");
  assert.equal(scheduleProblem({ players: people(8), courts: 2.5 }), "courts_invalid");
  assert.equal(scheduleProblem({ players: people(8), courts: 2, rounds: 0 }), "rounds_invalid");
  assert.equal(scheduleProblem({ players: people(8), courts: 2, rounds: 41 }), "rounds_invalid");
  assert.equal(scheduleProblem({ players: people(8), courts: 2 }), null);
  assert.throws(() => generateSchedule({ players: people(3), courts: 1 }), RangeError);
});

test("rounds default to a full rotation", () => {
  assert.deepEqual([4, 5, 8, 9, 12, 48].map(defaultRounds), [3, 5, 7, 9, 11, 40]);
  assert.deepEqual([8, 7, 3, 20].map((n) => courtsInUse(n, 2)), [2, 1, 0, 2]);
});

// ── Standings ─────────────────────────────────────────────────────────────

test("standings: total points, then wins, then point difference; level players share a rank", () => {
  const m = (a: [number, number], b: [number, number], sa: number | null, sb: number | null) => ({ a, b, scoreA: sa, scoreB: sb });
  const table = standings(people(8), [
    m([1, 2], [3, 4], 15, 9),
    m([5, 6], [7, 8], 12, 12),
    m([1, 3], [5, 7], 10, 14),
    m([2, 4], [6, 8], 13, 11),
    m([1, 4], [2, 3], null, null), // not played yet: counts for nothing
  ]);
  const by = new Map(table.map((r) => [r.player, r]));
  assert.equal(by.get(1)!.pointsFor, 25);
  assert.equal(by.get(1)!.played, 2);
  assert.equal(by.get(1)!.wins, 1);
  assert.equal(by.get(1)!.losses, 1);
  assert.equal(by.get(1)!.diff, 25 - 23);
  assert.equal(by.get(5)!.draws, 1);
  assert.equal(by.get(5)!.wins, 1);
  // 2: 15 + 13 = 28; 5 and 7: 12 + 14 = 26; 1: 25.
  assert.deepEqual(table.slice(0, 4).map((r) => r.player), [2, 5, 7, 1]);
  // 5 and 7 are level on points (26), wins (1) and difference (+4): they share second place, in event order.
  assert.deepEqual(table.slice(0, 4).map((r) => r.rank), [1, 2, 2, 4]);
});

test("standings break a points tie by wins, then by point difference", () => {
  const rows = standings(["a", "b", "c", "d"], [
    { a: ["a", "b"], b: ["c", "d"], scoreA: 12, scoreB: 12 }, // draw: 12 each
    { a: ["a", "c"], b: ["b", "d"], scoreA: 20, scoreB: 4 }, // a and c win big; b and d lose
    { a: ["a", "d"], b: ["b", "c"], scoreA: 4, scoreB: 20 }, // b and c win big; a and d lose
  ]);
  // a: 12+20+4 = 36 (1 win), b: 12+4+20 = 36 (1 win), c: 12+20+20 = 52, d: 12+4+4 = 20.
  assert.deepEqual(rows.map((r) => r.player), ["c", "a", "b", "d"]);
  // a and b are level on points and wins; a's difference (0 + 16 - 16) equals b's (0 - 16 + 16): shared second, in event order.
  assert.deepEqual(rows.map((r) => r.rank), [1, 2, 2, 4]);
  const wins = standings(["x", "y", "z", "w"], [
    { a: ["x", "y"], b: ["z", "w"], scoreA: 10, scoreB: 10 },
    { a: ["x", "z"], b: ["y", "w"], scoreA: 14, scoreB: 6 }, // x, z win
    { a: ["y", "z"], b: ["x", "w"], scoreA: 6, scoreB: 14 }, // x, w win
  ]);
  // x: 10+14+14 = 38 (2 wins); z: 10+14+6 = 30; y: 10+6+6 = 22; w: 10+6+14 = 30 (1 win each: z, w level on points and wins).
  assert.deepEqual(wins.map((r) => r.player), ["x", "z", "w", "y"]);
  const byDiff = standings(["p", "q", "r", "s"], [
    { a: ["p", "q"], b: ["r", "s"], scoreA: 13, scoreB: 11 },
    { a: ["p", "r"], b: ["q", "s"], scoreA: 9, scoreB: 15 },
  ]);
  // p: 22 (1 win, diff +2-6 = -4); q: 28 (2 wins); r: 20; s: 26 (1 win... s lost match 1, won match 2).
  assert.deepEqual(byDiff.map((r) => r.player), ["q", "s", "p", "r"]);
});

test("standings list a player with no games, ignore a stranger, and are the same every time", () => {
  const matches = [{ a: [1, 2] as [number, number], b: [3, 99] as [number, number], scoreA: 15, scoreB: 9 }];
  const t = standings(people(5), matches);
  assert.equal(t.length, 5);
  assert.equal(t.find((r) => r.player === 5)!.played, 0);
  assert.equal(t.find((r) => r.player === 99), undefined);
  assert.deepEqual(standings(people(5), matches), t);
  // Rank is by position until two are level: the three with nothing share the last place.
  assert.deepEqual(t.map((r) => r.rank), [1, 1, 3, 4, 4]);
});

// ── Scores and set-up ─────────────────────────────────────────────────────

test("a score is two whole numbers that add up to the points of the match", () => {
  assert.deepEqual(checkScore(15, 9, 24), { ok: true });
  assert.deepEqual(checkScore(12, 12, 24), { ok: true });
  assert.deepEqual(checkScore(24, 0, 24), { ok: true });
  assert.deepEqual(checkScore(15, 8, 24), { ok: false, code: "total_mismatch" });
  assert.deepEqual(checkScore(-1, 25, 24), { ok: false, code: "score_invalid" });
  assert.deepEqual(checkScore(25, -1, 24), { ok: false, code: "score_invalid" });
  assert.deepEqual(checkScore(7.5, 16.5, 24), { ok: false, code: "score_invalid" });
  assert.deepEqual(checkScore("15", 9, 24), { ok: false, code: "score_invalid" });
  assert.deepEqual(checkScore(null, null, 24), { ok: false, code: "score_invalid" });
  assert.deepEqual(checkScore(Number.NaN, 9, 24), { ok: false, code: "score_invalid" });
  assert.deepEqual(checkScore(30, -6, 24), { ok: false, code: "score_invalid" });
});

test("set-up: a title, 4 to 48 players, 1 to 12 courts, points, rounds that default to a full rotation", () => {
  const ok = checkSetup({ title: "  Friday   social ", players: 8, courts: 2, pointsPerMatch: 24 });
  assert.deepEqual(ok, { ok: true, value: { title: "Friday social", players: 8, courts: 2, pointsPerMatch: 24, rounds: 7 } });
  assert.deepEqual(checkSetup({ title: "x", players: 9, courts: 2, pointsPerMatch: 21, rounds: 4 }), { ok: true, value: { title: "x", players: 9, courts: 2, pointsPerMatch: 21, rounds: 4 } });
  const bad = (o: object) => (checkSetup({ title: "x", players: 8, courts: 2, pointsPerMatch: 24, ...o }) as { code?: string }).code;
  assert.equal(bad({ title: "   " }), "title_required");
  assert.equal(bad({ title: "x".repeat(81) }), "title_too_long");
  assert.equal(bad({ players: 3 }), "players_invalid");
  assert.equal(bad({ players: 49 }), "players_invalid");
  assert.equal(bad({ players: "8" }), "players_invalid");
  assert.equal(bad({ courts: 0 }), "courts_invalid");
  assert.equal(bad({ courts: 13 }), "courts_invalid");
  assert.equal(bad({ pointsPerMatch: 3 }), "points_invalid");
  assert.equal(bad({ pointsPerMatch: 100 }), "points_invalid");
  assert.equal(bad({ pointsPerMatch: 21.5 }), "points_invalid");
  assert.equal(bad({ rounds: 0 }), "rounds_invalid");
  assert.equal(bad({ rounds: 41 }), "rounds_invalid");
});
