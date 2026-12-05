// King of the Court (build sheet item 2.7): packages/core/src/rotation/king.ts.
// Pure: no database. A hand-checked example (8 players, 2 courts), then property
// tests over many sizes, court counts, seeds and made-up scores: nobody on two
// courts, everyone on one court or a bye, winners up and losers down, waits
// shared fairly, and the same input always giving the same round.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  RUNNABLE_FORMATS,
  courtsInUse,
  kingMove,
  kingNextCourt,
  kingProblem,
  kingStandings,
  kingWinner,
  planKingRound,
  plansEachRound,
  type KingMatch,
  type KingRound,
} from "@luvallplay/core/rotation";

type Round = KingRound<number>;

const people = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
const sorted = (xs: readonly number[]) => [...xs].sort((a, b) => a - b);
const label = (pair: readonly number[]) => sorted(pair).join("+");
const everyone = (r: Pick<Round, "matches" | "byes">) => sorted([...r.matches.flatMap((x) => [...x.a, ...x.b]), ...r.byes]);
const onCourt = (r: Round, c: number) => {
  const x = r.matches.find((y) => y.court === c)!;
  return sorted([...x.a, ...x.b]);
};
const scored = (r: { round: number; matches: { court: number; a: [number, number]; b: [number, number] }[]; byes: number[] }, scores: [number, number][]): Round => ({
  round: r.round,
  byes: r.byes,
  matches: r.matches.map((m, i) => ({ ...m, scoreA: scores[i][0], scoreB: scores[i][1] })),
});

/** A small seeded generator for made-up scores (mulberry32). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Plays a whole night with made-up scores out of `points` (ties happen: the generator allows even totals). */
function night(n: number, courts: number, rounds: number, seed: number, points = 24, scoreSeed = seed + 7): Round[] {
  const players = people(n);
  const rand = rng(scoreSeed);
  const played: Round[] = [];
  for (let i = 0; i < rounds; i++) {
    const r = planKingRound({ players, courts, previous: played, seed });
    const scores = r.matches.map((): [number, number] => {
      const a = Math.floor(rand() * (points + 1));
      return [a, points - a];
    });
    played.push(scored(r, scores));
  }
  return played;
}

test("King of the Court is a runnable format that plans each round from the scores so far", () => {
  assert.ok(RUNNABLE_FORMATS.includes("king_of_court"));
  assert.equal(plansEachRound("king_of_court"), true);
  assert.equal(plansEachRound("mexicano"), true);
  assert.equal(plansEachRound("americano"), false);
});

test("the movement rule: winners up one court (the top court stays), losers down one (the bottom court stays)", () => {
  assert.equal(kingNextCourt(3, true, 4), 2);
  assert.equal(kingNextCourt(1, true, 4), 1);
  assert.equal(kingNextCourt(3, false, 4), 4);
  assert.equal(kingNextCourt(4, false, 4), 4);
  assert.equal(kingMove(3, true, 4), "up");
  assert.equal(kingMove(3, false, 4), "down");
  assert.equal(kingMove(1, true, 4), "stay");
  assert.equal(kingMove(4, false, 4), "stay");
  // One court only: everybody stays.
  assert.equal(kingMove(1, true, 1), "stay");
  assert.equal(kingMove(1, false, 1), "stay");
});

test("8 players, 2 courts: round 1 by level, then winners up and losers down, with fresh partners", () => {
  const players = people(8);
  const levels = new Map(players.map((p) => [p, p]));
  const r1 = planKingRound({ players, courts: 2, previous: [], levels, seed: "night" });
  assert.equal(r1.round, 1);
  assert.deepEqual(r1.byes, []);
  // The strongest four start on the King court, the next four on court 2.
  assert.deepEqual(onCourt({ ...r1, matches: r1.matches.map((m) => ({ ...m, scoreA: null, scoreB: null })) }, 1), [5, 6, 7, 8]);
  const m1 = r1.matches.find((m) => m.court === 1)!;
  const m2 = r1.matches.find((m) => m.court === 2)!;
  // Side a wins on court 1, side b on court 2.
  const done = scored(r1, [[15, 9], [8, 16]]);
  const r2 = planKingRound({ players, courts: 2, previous: [done], seed: "night" });
  assert.equal(r2.round, 2);
  assert.deepEqual(everyone(r2), players);
  // Court 1: the winners of both courts. Court 2: the losers of both.
  assert.deepEqual(onCourt({ ...r2, matches: r2.matches.map((m) => ({ ...m, scoreA: null, scoreB: null })) }, 1), sorted([...m1.a, ...m2.b]));
  assert.deepEqual(onCourt({ ...r2, matches: r2.matches.map((m) => ({ ...m, scoreA: null, scoreB: null })) }, 2), sorted([...m1.b, ...m2.a]));
  // Fresh partners: nobody partners who they partnered in round 1.
  const before = new Set([m1.a, m1.b, m2.a, m2.b].map((p) => label(p)));
  for (const x of r2.matches) for (const pair of [x.a, x.b]) assert.ok(!before.has(label(pair)), `${pair} partnered last round`);
});

test("a drawn game goes to the side that has scored more points tonight, then to a seeded coin", () => {
  const m = (scoreA: number, scoreB: number): KingMatch<number> => ({ court: 2, a: [1, 2], b: [3, 4], scoreA, scoreB });
  assert.equal(kingWinner(m(15, 9), 3, () => 0), "a");
  assert.equal(kingWinner(m(9, 15), 3, () => 0), "b");
  assert.equal(kingWinner({ ...m(0, 0), scoreA: null, scoreB: null }, 3, () => 0), null);
  const before = new Map([[1, 10], [2, 10], [3, 30], [4, 0]]);
  assert.equal(kingWinner(m(12, 12), 3, (p) => before.get(p) ?? 0), "b", "b has 30 points before this game, a has 20");
  // Level on points too: the coin depends only on seed, round and court, so it never changes.
  const coin = kingWinner(m(12, 12), 3, () => 0, "x");
  assert.ok(coin === "a" || coin === "b");
  assert.equal(kingWinner(m(12, 12), 3, () => 0, "x"), coin);
  const flips = new Set(Array.from({ length: 40 }, (_, i) => kingWinner(m(12, 12), 3, () => 0, `s${i}`)));
  assert.equal(flips.size, 2, "the coin goes both ways across seeds");
});

test("the table is by court reached, then points; unplayed players come last; ties share a rank", () => {
  const players = people(8);
  const levels = new Map(players.map((p) => [p, p]));
  const r1 = planKingRound({ players, courts: 2, previous: [], levels, seed: 3 });
  const done = scored(r1, [[15, 9], [8, 16]]);
  const t = kingStandings(players, 2, [done], 3);
  // Winners of both courts reached court 1, losers reached court 2.
  const winners = new Set([...r1.matches[0].a, ...r1.matches[1].b]);
  assert.deepEqual(t.slice(0, 4).map((r) => r.court), [1, 1, 1, 1]);
  assert.deepEqual(new Set(t.slice(0, 4).map((r) => r.player)), winners);
  assert.deepEqual(t.slice(4).map((r) => r.court), [2, 2, 2, 2]);
  // Inside court 1 the one with the most points is first: 16 (court 2 winners) before 15 (court 1 winners).
  assert.deepEqual(new Set(t.slice(0, 2).map((r) => r.player)), new Set(r1.matches[1].b));
  assert.deepEqual(t.map((r) => r.rank), [1, 1, 3, 3, 5, 5, 7, 7]);
  // Nobody has played: nobody has a court, everyone shares first place, in the event's own order.
  const empty = kingStandings(players, 2, [], 3);
  assert.deepEqual(empty.map((r) => r.court), Array(8).fill(null));
  assert.deepEqual(empty.map((r) => r.player), players);
  // A waiting player who never played is after everyone who did.
  const nine = people(9);
  const n1 = planKingRound({ players: nine, courts: 2, previous: [], seed: 1 });
  const nt = kingStandings(nine, 2, [scored(n1, [[13, 11], [14, 10]])], 1);
  assert.equal(nt[8].player, n1.byes[0]);
  assert.equal(nt[8].court, null);
});

test("a night needs a valid set-up and every earlier match scored", () => {
  const players = people(8);
  assert.equal(kingProblem({ players, courts: 2, previous: [] }), null);
  assert.equal(kingProblem({ players: [1, 2, 3], courts: 2, previous: [] }), "players_invalid");
  assert.equal(kingProblem({ players: [1, 1, 2, 3], courts: 1, previous: [] }), "players_duplicate");
  assert.equal(kingProblem({ players, courts: 0, previous: [] }), "courts_invalid");
  const r1 = planKingRound({ players, courts: 2, previous: [], seed: 1 });
  const open: Round = { ...r1, matches: r1.matches.map((m) => ({ ...m, scoreA: null, scoreB: null })) };
  assert.equal(kingProblem({ players, courts: 2, previous: [open] }), "scores_required");
  assert.throws(() => planKingRound({ players, courts: 2, previous: [open] }), RangeError);
});

test("more players than places: the longest-waiting come on, waits stay within one of each other, a bye is recorded", () => {
  const players = people(10);
  const played = night(10, 2, 12, 5);
  const count = new Map(players.map((p) => [p, 0]));
  for (const r of played) {
    assert.equal(r.byes.length, 2);
    for (const p of r.byes) count.set(p, count.get(p)! + 1);
  }
  const waits = [...count.values()];
  assert.ok(Math.max(...waits) - Math.min(...waits) <= 1, `waits ${waits.join(",")}`);
  // Nobody who waited is left waiting while somebody who played last round could wait instead.
  for (let i = 1; i < played.length; i++) for (const p of played[i].byes) assert.ok(!played[i - 1].byes.includes(p), `${p} waited twice running`);
});

test("property: every round is valid, winners move up, losers move down, waits are fair, and it is deterministic", () => {
  let nights = 0;
  for (let n = 4; n <= 22; n++) {
    for (const courts of [1, 2, 3, 5, 12]) {
      for (const seed of [1, 2, 99]) {
        nights++;
        const rounds = 9;
        const k = courtsInUse(n, courts);
        const players = people(n);
        // An even total lets games be drawn (settled by points so far, then the coin); an odd one never does.
        const total = n % 2 === 0 ? 20 : 21;
        const played = night(n, courts, rounds, seed, total, seed * 31 + n);
        // Deterministic: playing the same night again (same seed, same scores) gives the same rounds.
        assert.deepEqual(night(n, courts, rounds, seed, total, seed * 31 + n), played, `n=${n} courts=${courts} seed=${seed}`);

        const points = new Map<number, number>();
        const byes = new Map(players.map((p) => [p, 0]));
        played.forEach((r, i) => {
          const where = `n=${n} courts=${courts} seed=${seed} round=${r.round}`;
          // Everyone is on exactly one court or has a bye; nobody twice.
          assert.deepEqual(everyone(r), players, where);
          assert.equal(r.matches.length, k, where);
          assert.deepEqual(r.matches.map((m) => m.court), Array.from({ length: k }, (_, c) => c + 1), where);
          assert.equal(r.byes.length, n - 4 * k, where);
          for (const m of r.matches) assert.equal(new Set([...m.a, ...m.b]).size, 4, where);
          for (const p of r.byes) byes.set(p, byes.get(p)! + 1);
          const counts = [...byes.values()];
          assert.ok(Math.max(...counts) - Math.min(...counts) <= 1, `${where}: waits ${counts.join(",")}`);

          if (i > 0) {
            const last = played[i - 1];
            // Movement: anyone who played both rounds went where the result sends them.
            const here = new Map<number, number>();
            for (const m of r.matches) for (const p of [...m.a, ...m.b]) here.set(p, m.court);
            for (const m of last.matches) {
              const side = kingWinner(m, last.round, (p) => points.get(p) ?? 0, seed);
              assert.ok(side, where);
              const won = side === "a" ? m.a : m.b;
              for (const p of [...m.a, ...m.b]) {
                if (!here.has(p)) continue;
                const isWinner = won.includes(p);
                assert.equal(here.get(p), kingNextCourt(m.court, isWinner, k), `${where}: player ${p} ${isWinner ? "won" : "lost"} on court ${m.court}`);
              }
            }
            // Fresh partners: nobody partners who they partnered last round (always possible within a court of four).
            const before = new Set(last.matches.flatMap((m) => [label(m.a), label(m.b)]));
            for (const m of r.matches) for (const pair of [m.a, m.b]) assert.ok(!before.has(label(pair)), `${where}: ${pair} partnered last round`);
            // A longest-waiting player who is free to come on does: nobody waits twice running while the waiting list is no longer than the playing places.
            if (n - 4 * k <= 4 * k) for (const p of r.byes) assert.ok(!last.byes.includes(p), `${where}: ${p} waited twice running`);
          }
          for (const m of r.matches) {
            for (const p of m.a) points.set(p, (points.get(p) ?? 0) + m.scoreA!);
            for (const p of m.b) points.set(p, (points.get(p) ?? 0) + m.scoreB!);
          }
        });

        // The final table lists everyone once, by court reached and then points.
        const table = kingStandings(players, courts, played, seed);
        assert.deepEqual(sorted(table.map((r) => r.player)), players);
        for (let i = 1; i < table.length; i++) {
          const a = table[i - 1];
          const b = table[i];
          const ca = a.court ?? Infinity;
          const cb = b.court ?? Infinity;
          assert.ok(ca < cb || (ca === cb && a.pointsFor >= b.pointsFor), `table order n=${n} courts=${courts} seed=${seed}`);
        }
        // The court shown for the table is the court the next round would give them.
        const next = planKingRound({ players, courts, previous: played, seed });
        const nextCourt = new Map<number, number>();
        for (const m of next.matches) for (const p of [...m.a, ...m.b]) nextCourt.set(p, m.court);
        const last = played[played.length - 1];
        for (const m of last.matches) for (const p of [...m.a, ...m.b]) {
          if (nextCourt.has(p)) assert.equal(table.find((r) => r.player === p)!.court, nextCourt.get(p), `table court n=${n} courts=${courts} seed=${seed}`);
        }
      }
    }
  }
  assert.ok(nights > 200);
});

test("different seeds can give different nights (the seed matters)", () => {
  const a = night(12, 3, 4, 1);
  const b = night(12, 3, 4, 2);
  assert.notDeepEqual(a.map((r) => r.matches.map((m) => [m.a, m.b])), b.map((r) => r.matches.map((m) => [m.a, m.b])));
});
