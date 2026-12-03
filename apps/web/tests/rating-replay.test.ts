// Rating persistence (build sheet item 2.1), the pure half: the replay that
// rebuilds every rating of a sport and discipline from the ledger, the weekly
// freeze, seeds from the onboarding level, the reliability badge and the
// "why did my rating move" split. The job in lib/ratings stores exactly what
// these return, so these properties are what makes a stored rating auditable.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BOARD_MAX_RD,
  DEFAULT_RD,
  explainPeriod,
  oldestOpenPeriod,
  periodOf,
  periodStart,
  rateMatches,
  ratedPeriodFor,
  ratingDrift,
  reliability,
  replayRatings,
  updateRating,
  type LedgerMatch,
  type Rating,
} from "@luvallplay/core/rating";
import { LEVEL_START_RATING, PROFILE_LEVELS, SEED_RD_WITH_LEVEL, seedFromLevel, startingRating } from "@luvallplay/core/player-profile";

const near = (actual: number, expected: number, tolerance: number, what = "") =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${what} expected ${expected} ± ${tolerance}, got ${actual}`);

let seq = 0;
const at = (date: string, sideA: number[], sideB: number[], winner: LedgerMatch["winner"] = "a", over: Partial<LedgerMatch> = {}): LedgerMatch => ({
  id: `result:1:${String(++seq).padStart(5, "0")}`,
  source: "match-result",
  sport: "badminton",
  clubId: 1,
  date,
  sideA,
  sideB,
  winner,
  period: periodOf(date),
  ...over,
});
const doubles = { sport: "badminton", discipline: "doubles" as const };
const singles = { sport: "badminton", discipline: "singles" as const };
const settled = (entries: [number, number, number?][]) => new Map<number, Rating>(entries.map(([id, rating, rd]) => [id, { rating, rd: rd ?? 80, volatility: 0.06 }]));

// A small deterministic random source, so the property runs are reproducible.
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}
function randomLedger(seed: number, n: number, size: 1 | 2): LedgerMatch[] {
  const r = rng(seed);
  const out: LedgerMatch[] = [];
  const firstDay = Date.parse("2026-06-01T00:00:00Z");
  for (let k = 0; k < n; k++) {
    const ids = new Set<number>();
    while (ids.size < size * 2) ids.add(1 + Math.floor(r() * 12));
    const list = [...ids];
    const date = new Date(firstDay + Math.floor(r() * 120) * 86_400_000).toISOString().slice(0, 10);
    out.push(at(date, list.slice(0, size), list.slice(size), r() < 0.5 ? "a" : "b", { id: `p:${seed}:${String(k).padStart(4, "0")}` }));
  }
  return out;
}

// ── Seeds (item 1.1 level) ──────────────────────────────────────────────────

test("a seed comes from the stated level: startingRating with RD 250, or 1500 / 350 when there is none", () => {
  for (const level of PROFILE_LEVELS) {
    assert.deepEqual(seedFromLevel(level), { rating: LEVEL_START_RATING[level], rd: SEED_RD_WITH_LEVEL, volatility: 0.06, level, source: "level" });
    assert.equal(seedFromLevel(level).rating, startingRating(level));
  }
  assert.deepEqual(
    [startingRating("beginner"), startingRating("improver"), startingRating("intermediate"), startingRating("advanced"), startingRating("competitive")],
    [1200, 1350, 1500, 1700, 1900],
  );
  for (const none of [null, undefined, "", "expert", 3]) assert.deepEqual(seedFromLevel(none), { rating: 1500, rd: DEFAULT_RD, volatility: 0.06, level: null, source: "default" });
  // A seeded rating is still provisional: it has to be played in.
  assert.ok(SEED_RD_WITH_LEVEL > BOARD_MAX_RD);
});

test("a seeded player's first week starts exactly at the seed, however long ago they onboarded", () => {
  const seeds = new Map<number, Rating>([[1, seedFromLevel("advanced")], [2, seedFromLevel(null)]]);
  const r = replayRatings([at("2026-11-24", [1], [2])], { ...singles, seeds });
  const week = r.weeks.find((w) => w.playerId === 1)!;
  assert.deepEqual(week.before, { rating: 1700, rd: 250, volatility: 0.06 });
  assert.equal(week.idleWeeks, 0);
  const expected = updateRating({ rating: 1700, rd: 250, volatility: 0.06 }, [{ opponent: { rating: 1500, rd: 350 }, score: 1 }]);
  assert.equal(r.ratings.get(1)!.rating, expected.rating);
  assert.equal(r.ratings.get(1)!.rd, expected.rd);
  // Someone with no seed is Glicko-2's new player.
  assert.deepEqual(r.weeks.find((w) => w.playerId === 2)!.before, { rating: 1500, rd: 350, volatility: 0.06 });
});

test("a seeded beginner's first wins move the rating fast: a wrong self-report corrects itself", () => {
  const seeds = new Map<number, Rating>([[1, seedFromLevel("beginner")], [2, seedFromLevel("beginner")], ...settled([[3, 1500], [4, 1500]])]);
  const r = replayRatings([at("2026-11-24", [1, 2], [3, 4])], { ...doubles, seeds });
  assert.ok(r.ratings.get(1)!.rating - 1200 > 100, `moved ${r.ratings.get(1)!.rating - 1200}`);
  const fell = 1500 - r.ratings.get(3)!.rating;
  assert.ok(fell > 0 && fell < (r.ratings.get(1)!.rating - 1200) / 2, `the settled losers move much less (${fell})`);
});

// ── The design's expected outcomes (2.1 design §6, ± 0.5) ──────────────────

test("beating a stronger pair gains more than an equal one, which gains more than a weaker one", () => {
  const delta = (opp: number) => replayRatings([at("2026-11-24", [1, 2], [3, 4])], { ...doubles, seeds: settled([[1, 1500], [2, 1500], [3, opp], [4, opp]]) }).ratings.get(1)!.rating - 1500;
  near(delta(1700), 26.6, 0.5, "#1");
  near(delta(1500), 17.4, 0.5, "#2");
  near(delta(1300), 8.6, 0.5, "#3");
  assert.ok(delta(1700) > delta(1500) && delta(1500) > delta(1300));
  assert.ok(delta(1700) > 3 * delta(1300) * 0.95, "beating stronger gains about 3x more");
});

test("a low-reliability player moves more than a high-reliability one on the same result", () => {
  const run = (rd: number) => replayRatings([at("2026-11-24", [1, 2], [3, 4])], { ...doubles, seeds: settled([[1, 1500, rd], [2, 1500], [3, 1500], [4, 1500]]) }).ratings.get(1)!;
  const low = run(300);
  const high = run(60);
  near(low.rating - 1500, 148, 0.5, "#4");
  near(high.rating - 1500, 10.1, 0.5, "#5");
  assert.ok(low.rd < 300 && low.rd > 200);
});

test("losing as favourites costs more than as underdogs; a mixed-strength pair moves together", () => {
  const run = (seeds: Map<number, Rating>, winner: "a" | "b") => replayRatings([at("2026-11-24", [1, 2], [3, 4], winner)], { ...doubles, seeds }).ratings;
  near(run(settled([[1, 1700], [2, 1700], [3, 1500], [4, 1500]]), "b").get(1)!.rating - 1700, -26.6, 0.5, "#6");
  near(run(settled([[1, 1500], [2, 1500], [3, 1700], [4, 1700]]), "b").get(1)!.rating - 1500, -8.6, 0.5, "#7");
  const mixed = run(settled([[1, 1700], [2, 1300], [3, 1500], [4, 1500]]), "a");
  near(mixed.get(1)!.rating - 1700, mixed.get(2)!.rating - 1300, 1e-9, "#8 partners move together");
});

// ── Replay ──────────────────────────────────────────────────────────────────

test("property: without seeds, the replay is exactly rateMatches, for singles and doubles ledgers", () => {
  for (const [size, input] of [[1, singles], [2, doubles]] as const) {
    for (let seed = 1; seed <= 25; seed++) {
      const ledger = randomLedger(seed * 7 + size, 40, size);
      const replay = replayRatings(ledger, input).ratings;
      const engine = rateMatches(ledger);
      assert.equal(replay.size, engine.size);
      for (const [id, e] of engine) {
        const r = replay.get(id)!;
        near(r.rating, e.rating, 1e-9, `seed ${seed} player ${id} rating`);
        near(r.rd, e.rd, 1e-9, `seed ${seed} player ${id} rd`);
        near(r.volatility, e.volatility, 1e-12, `seed ${seed} player ${id} volatility`);
        assert.deepEqual([r.games, r.wins, r.losses, r.draws, r.lastPlayed, r.lastPeriod], [e.games, e.wins, e.losses, e.draws, e.lastPlayed, e.lastPeriod]);
      }
    }
  }
});

test("property: the same ledger in any order, with ids repeated, gives the same numbers to the last bit", () => {
  for (let seed = 1; seed <= 20; seed++) {
    const ledger = randomLedger(seed, 30, 2);
    const r = rng(seed + 1000);
    const shuffled = [...ledger, ledger[3], ledger[7]].map((m) => [r(), m] as const).sort((a, b) => a[0] - b[0]).map(([, m]) => m);
    const a = replayRatings(ledger, doubles);
    const b = replayRatings(shuffled, doubles);
    assert.deepEqual(b.ratings, a.ratings, `seed ${seed}`);
    assert.deepEqual(b.weeks, a.weeks, `seed ${seed}`);
    // And nothing drifts against itself.
    assert.deepEqual(ratingDrift([...a.ratings.values()], b.ratings), []);
  }
});

test("each week's lines add up to exactly that week's change, and the weeks chain", () => {
  for (let seed = 1; seed <= 10; seed++) {
    const { weeks, ratings } = replayRatings(randomLedger(seed, 40, 2), doubles);
    const last = new Map<number, Rating>();
    for (const w of weeks) {
      near(w.games.reduce((s, g) => s + g.points, 0), w.after.rating - w.before.rating, 1e-9, `player ${w.playerId} week ${w.period}`);
      const prev = last.get(w.playerId);
      if (prev) assert.equal(w.before.rating, prev.rating, "no decay: idle weeks never move the rating");
      last.set(w.playerId, w.after);
    }
    for (const [id, r] of ratings) assert.equal(last.get(id)!.rating, r.rating);
  }
});

test("explainPeriod on Glickman's example: +47.43, -54.40, -28.98, which sum to the change", () => {
  const before = { rating: 1500, rd: 200, volatility: 0.06 };
  const { after, games } = explainPeriod(before, [
    { opponent: { rating: 1400, rd: 30 }, score: 1 },
    { opponent: { rating: 1550, rd: 100 }, score: 0 },
    { opponent: { rating: 1700, rd: 300 }, score: 0 },
  ]);
  assert.deepEqual(games.map((g) => g.points.toFixed(2)), ["47.43", "-54.40", "-28.98"]);
  near(games.reduce((s, g) => s + g.points, 0), after.rating - before.rating, 1e-9);
  near(games[0].expected, 0.639, 0.001);
  // Clamped by maxChange: the parts are scaled, still adding up.
  const clamped = explainPeriod(before, [{ opponent: { rating: 2500, rd: 30 }, score: 1 }], { maxChange: 5 });
  near(clamped.games[0].points, 5, 1e-9);
});

test("weeks sat out widen RD, never the rating; idle weeks are counted on the week that follows", () => {
  const ledger = [at("2026-09-01", [1], [2]), at("2026-11-24", [1], [3])];
  const { weeks } = replayRatings(ledger, singles);
  const [first, second] = weeks.filter((w) => w.playerId === 1);
  assert.equal(second.idleWeeks, second.period - first.period - 1);
  assert.equal(second.before.rating, first.after.rating);
  assert.ok(second.before.rd > first.after.rd);
});

test("a voided match taken out of the ledger is as if it never happened (recompute, not a reverse delta)", () => {
  const ledger = randomLedger(42, 30, 2);
  const without = ledger.filter((_, k) => k !== 5);
  const once = replayRatings(without, doubles);
  const again = replayRatings(without.concat(), doubles);
  assert.deepEqual(again.ratings, once.ratings);
  assert.notDeepEqual(replayRatings(ledger, doubles).ratings, once.ratings);
});

test("a late match counts in the open week, and a week freezes two days after its Sunday", () => {
  const monday = "2026-11-30"; // period P starts
  const P = periodOf(monday);
  assert.equal(periodStart(P), monday);
  assert.equal(oldestOpenPeriod("2026-11-30"), P - 1, "Monday: last week is still open");
  assert.equal(oldestOpenPeriod("2026-12-01"), P - 1, "Tuesday: still open");
  assert.equal(oldestOpenPeriod("2026-12-02"), P, "Wednesday: last week froze");
  assert.equal(ratedPeriodFor("2026-11-26", "2026-12-01"), P - 1, "on time: its own week");
  assert.equal(ratedPeriodFor("2026-11-26", "2026-12-03"), P, "late: the open week");
  assert.equal(ratedPeriodFor("2026-11-10", "2026-12-03"), P);
  assert.equal(ratedPeriodFor("2026-12-03", "2026-12-03"), P);
});

test("entries that can't be rated are rejected with a reason, never thrown, and the rest still count", () => {
  const ledger = [
    at("2026-11-24", [1, 2], [3, 4]),
    at("2026-11-24", [1, 2], [2, 4], "a", { id: "self" }),
    at("2026-11-24", [5], [6], "a", { id: "singles" }),
    at("2026-11-24", [5, 6], [7, 8], "a", { id: "sport", sport: "pickleball" }),
    at("2026-11-24", [5, 6], [7, 8], "a", { id: "early", period: periodOf("2026-11-24") - 1 }),
    at("2026-11-24", [5, 6], [7, 0], "a", { id: "zero" }),
    at("2026-11-24", [5, 6], [7, 8], "c" as "a", { id: "winner" }),
  ];
  const r = replayRatings(ledger, doubles);
  assert.deepEqual(
    r.rejected.sort((a, b) => a.matchId.localeCompare(b.matchId)),
    [
      { matchId: "early", reason: "bad_period" },
      { matchId: "self", reason: "bad_players" },
      { matchId: "singles", reason: "wrong_discipline" },
      { matchId: "sport", reason: "wrong_sport" },
      { matchId: "winner", reason: "bad_winner" },
      { matchId: "zero", reason: "bad_players" },
    ],
  );
  assert.deepEqual([...r.ratings.keys()].sort(), [1, 2, 3, 4]);
});

test("ratingDrift names every player whose stored rating differs from the replay", () => {
  const { ratings } = replayRatings(randomLedger(9, 20, 2), doubles);
  const stored = [...ratings.values()].map((r) => ({ playerId: r.playerId, rating: r.rating, rd: r.rd, volatility: r.volatility, games: r.games }));
  assert.deepEqual(ratingDrift(stored, ratings), []);
  const tampered = stored.map((s, k) => (k === 0 ? { ...s, rating: s.rating + 1 } : s));
  assert.deepEqual(ratingDrift(tampered, ratings).map((d) => d.playerId), [stored[0].playerId]);
  assert.deepEqual(ratingDrift([...stored, { playerId: 999, rating: 1500, rd: 350, volatility: 0.06, games: 0 }], ratings), [], "a row with no games and no replay is fine");
  assert.deepEqual(ratingDrift([...stored, { playerId: 999, rating: 1600, rd: 300, volatility: 0.06, games: 2 }], ratings).map((d) => d.playerId), [999]);
});

// ── Reliability ─────────────────────────────────────────────────────────────

test("reliability: low is provisional (under 5 games or RD over 110), high is RD 75 or less", () => {
  assert.equal(reliability({ rd: 60, games: 4 }), "low");
  assert.equal(reliability({ rd: 111, games: 40 }), "low");
  assert.equal(reliability({ rd: 110, games: 5 }), "medium");
  assert.equal(reliability({ rd: 76, games: 9 }), "medium");
  assert.equal(reliability({ rd: 75, games: 5 }), "high");
  assert.equal(reliability({ rd: 30, games: 200 }), "high");
});
