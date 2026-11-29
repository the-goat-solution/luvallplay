// The mini game round robin: two tiers, partners drawn again every round
// (tier 1 + tier 2), 6 rounds of 4 games, standings per player.
//
// The draw rules run on their own over many random nights; the round by
// round flow (a round's last score draws the next one, exactly once) runs
// on a real Postgres through the real functions. Needs Postgres
// (DATA_GUARD_TEST_URL's server) for that part; CI sets
// DATA_GUARD_REQUIRE_DB=1, so it can't be skipped silently.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import pg from "pg";
import { migrate } from "../scripts/db/migrate.mjs";
import {
  ROUNDS,
  computePlayerStandings,
  isLegacyDraw,
  legacyMatches,
  roundFinished,
  roundsOf,
  type Match,
  type Score,
} from "../lib/mini-game.ts";
import { PLAYER_NAMES, drawRound, previewNight, tierOf } from "../lib/mini-game-roster.ts";

const key = (x: string, y: string) => [x, y].sort().join(" + ");

/** Checks every rule a night's games must keep; returns how often opponents met again. */
function checkNight(night: Match[], rounds = ROUNDS): { repeatMeetings: number; mostMeetings: number } {
  assert.equal(night.length, rounds * 4, `${rounds} rounds of 4 games`);
  assert.deepEqual(night.map((m) => m.number), night.map((_, i) => i + 1), "games numbered 1, 2, 3… in running order");
  assert.equal(new Set(night.map((m) => m.id)).size, night.length, "game ids are unique");
  const partners = new Set<string>();
  const met = new Map<string, number>();
  for (const [round, games] of roundsOf(night)) {
    assert.equal(games.length, 4, `round ${round}: 4 games, one per court`);
    const playing = games.flatMap((m) => [...m.a, ...m.b]);
    assert.deepEqual([...playing].sort(), [...PLAYER_NAMES].sort(), `round ${round}: all 16 players, each once`);
    for (const m of games) {
      for (const pair of [m.a, m.b]) {
        assert.deepEqual(pair.map(tierOf).sort(), [1, 2], `round ${round}: ${pair.join(" & ")} is a tier 1 with a tier 2`);
        assert.ok(!partners.has(key(...pair)), `round ${round}: ${pair.join(" & ")} were partners before`);
        partners.add(key(...pair));
      }
      for (const x of m.a) for (const y of m.b) met.set(key(x, y), (met.get(key(x, y)) ?? 0) + 1);
    }
  }
  const counts = [...met.values()];
  return { repeatMeetings: counts.reduce((s, n) => s + n - 1, 0), mostMeetings: Math.max(...counts) };
}

describe("the draw", () => {
  test("two tiers of 8: the old tiers 1 and 2 are tier 1, the old tiers 3 and 4 are tier 2", () => {
    assert.equal(PLAYER_NAMES.length, 16);
    assert.equal(new Set(PLAYER_NAMES).size, 16, "no name twice");
    const tier1 = PLAYER_NAMES.filter((n) => tierOf(n) === 1).sort();
    const tier2 = PLAYER_NAMES.filter((n) => tierOf(n) === 2).sort();
    assert.deepEqual(tier1, ["Hòa", "Khoai Lang", "Sơn", "Huy", "Quang", "Timba", "Hùng", "Tố Anh"].sort());
    assert.deepEqual(tier2, ["Jason", "Hiếu", "Ly", "Uyên", "Trang", "Gia Minh", "Tú", "Kelcee"].sort());
  });

  test("6 rounds of 4 games: 24 games, 6 each", () => {
    assert.equal(ROUNDS, 6);
    const night = previewNight();
    assert.equal(night.length, 24);
    for (const name of PLAYER_NAMES) assert.equal(night.filter((m) => [...m.a, ...m.b].includes(name)).length, 6, `${name} plays 6`);
  });

  test("over 150 random nights: every round everyone plays once, with a new partner from the other tier, never the same partner twice", () => {
    const nights = 150;
    let repeats = 0;
    let worst = 0;
    for (let i = 0; i < nights; i++) {
      const r = checkNight(previewNight());
      repeats += r.repeatMeetings;
      worst = Math.max(worst, r.mostMeetings);
    }
    // Opponents are spread out. Each round is drawn from the results so far
    // (it can't plan the rounds after it), and on average a night has about
    // 5 repeat meetings out of 96 player-vs-player meetings; no two players
    // ever face each other more than twice.
    assert.ok(repeats / nights < 7, `average repeat meetings per night ${repeats / nights}`);
    assert.ok(worst <= 2, `two players met ${worst} times in one night`);
  });

  test("partners change every round, and the draw doesn't always list the same player first", () => {
    const night = previewNight();
    const rounds = roundsOf(night);
    for (let r = 1; r < rounds.length; r++) {
      const before = new Set(rounds[r - 1][1].flatMap((m) => [key(...m.a), key(...m.b)]));
      for (const m of rounds[r][1]) for (const pair of [m.a, m.b]) assert.ok(!before.has(key(...pair)));
    }
    const firstTiers = new Set<number>();
    for (let i = 0; i < 20; i++) for (const m of previewNight()) firstTiers.add(tierOf(m.a[0])!);
    assert.deepEqual([...firstTiers].sort(), [1, 2], "either tier can be listed first");
  });

  test("each round is drawn from the games so far: numbers carry on, and past partners are avoided", () => {
    let history: Match[] = [];
    for (let round = 1; round <= ROUNDS; round++) {
      const games = drawRound({ history, round });
      assert.deepEqual(games.map((m) => m.round), [round, round, round, round]);
      assert.equal(games[0].number, history.length + 1);
      assert.equal(games[0].id, `r${round}-1`);
      history = [...history, ...games];
    }
    checkNight(history);
  });

  test("with more rounds than partners to go round, the draw still works and keeps repeat partners to the fewest", () => {
    let history: Match[] = [];
    for (let round = 1; round <= 9; round++) history = [...history, ...drawRound({ history, round })];
    // 8 rounds use up every tier 1 + tier 2 partnership exactly once; round 9 must repeat all 8 pairs.
    const first8 = new Set(history.filter((m) => m.round <= 8).flatMap((m) => [key(...m.a), key(...m.b)]));
    assert.equal(first8.size, 64, "8 rounds: all 64 partnerships, none twice");
  });
});

describe("standings per player", () => {
  const m = (number: number, a: [string, string], b: [string, string], round = 1): Match => ({ id: `g${number}`, round, number, a, b });

  test("both winners get 2 points; ranked by points, then point difference, then points scored", () => {
    const games = [m(1, ["A", "B"], ["C", "D"]), m(2, ["A", "C"], ["B", "D"], 2)];
    const scores: Record<string, Score> = { g1: { a: 21, b: 15 }, g2: { a: 19, b: 21 } };
    const s = computePlayerStandings([], games, scores);
    const by = Object.fromEntries(s.map((x) => [x.name, x]));
    assert.deepEqual([by.A.won, by.A.lost, by.A.points, by.A.diff], [1, 1, 2, 4]);
    assert.deepEqual([by.B.won, by.B.lost, by.B.points, by.B.diff], [2, 0, 4, 8]);
    assert.deepEqual([by.C.won, by.C.lost, by.C.points, by.C.diff], [0, 2, 0, -8]);
    assert.deepEqual([by.D.won, by.D.lost, by.D.points, by.D.diff], [1, 1, 2, -4]);
    assert.deepEqual(s.map((x) => x.name), ["B", "A", "D", "C"]);
    assert.deepEqual(s.map((x) => x.place), [1, 2, 3, 4]);
    assert.deepEqual(by.A.form, ["W", "L"]);
  });

  test("points scored breaks a tie on points and difference; players level on all three share a place", () => {
    const games = [m(1, ["A", "B"], ["C", "D"]), m(2, ["E", "F"], ["G", "H"])];
    const s = computePlayerStandings([], games, { g1: { a: 21, b: 19 }, g2: { a: 23, b: 21 } });
    assert.deepEqual(s.map((x) => [x.name, x.place]), [["E", 1], ["F", 1], ["A", 3], ["B", 3], ["G", 5], ["H", 5], ["C", 7], ["D", 7]]);
  });

  test("games with no score yet don't count, and players listed but not yet playing show with zeros", () => {
    const s = computePlayerStandings(["Z"], [m(1, ["A", "B"], ["C", "D"])], {});
    assert.equal(s.length, 5);
    assert.ok(s.every((x) => x.played === 0 && x.place === 1));
  });

  test("a round is finished once all its games have scores", () => {
    const games = [m(1, ["A", "B"], ["C", "D"]), m(2, ["E", "F"], ["G", "H"])];
    assert.equal(roundFinished(games, { g1: { a: 21, b: 3 } }), false);
    assert.equal(roundFinished(games, { g1: { a: 21, b: 3 }, g2: { a: 5, b: 21 } }), true);
    assert.equal(roundFinished([], {}), false);
  });

  test("a draw with fixed teams reads as games between its teams' players", () => {
    const teams = [{ id: 1, players: ["A", "B"] as [string, string] }, { id: 2, players: ["C", "D"] as [string, string] }];
    const old = [{ id: "1-2", round: 1, number: 1, teamA: 1, teamB: 2 }];
    assert.ok(isLegacyDraw(old));
    assert.ok(!isLegacyDraw([m(1, ["A", "B"], ["C", "D"])]));
    assert.deepEqual(legacyMatches(teams, old), [{ id: "1-2", round: 1, number: 1, a: ["A", "B"], b: ["C", "D"] }]);
  });
});

// ---------------------------------------------------------------------------
// On a real database
// ---------------------------------------------------------------------------

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `mini_game_${process.pid}`;
const SEED = readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");

describe("a night of the round robin, round by round", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  let c: pg.Client;
  let lib: typeof import("../lib/mini-game-db.ts");
  let database: typeof import("../lib/database.ts");
  const saved = { driver: process.env.DATABASE_DRIVER, url: process.env.POSTGRES_URL };
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const score = (i: number): [number, number] => (i % 2 ? [21, 10 + (i % 9)] : [12 + (i % 8), 21]);
  /** Locks in every game of the current round that has no score yet. */
  const playRound = async () => {
    const { draw } = await lib.getMiniGameState();
    const open = draw!.matches.filter((m) => !draw!.scores[m.id]);
    for (const m of open) assert.equal(await lib.lockScore(draw!.id, m.id, ...score(m.number)), "ok");
  };

  before(async () => {
    assert.ok(BASE_URL, "DATA_GUARD_TEST_URL must be set (DATA_GUARD_REQUIRE_DB=1)");
    const admin = new pg.Client({ connectionString: urlFor("postgres") });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${NAME}`);
    await admin.end();
    c = new pg.Client({ connectionString: urlFor(NAME) });
    await c.connect();
    await migrate(c, { log: () => {} });
    await c.query(SEED);
    process.env.DATABASE_DRIVER = "postgres";
    process.env.POSTGRES_URL = urlFor(NAME);
    database = await import("../lib/database.ts");
    lib = await import("../lib/mini-game-db.ts");
  });
  after(async () => {
    await database?.closeDatabase();
    for (const [k, v] of [["DATABASE_DRIVER", saved.driver], ["POSTGRES_URL", saved.url]] as const) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await c?.end();
    const admin = new pg.Client({ connectionString: urlFor("postgres") });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await admin.end();
  });

  test("a draw made before partners rotated still plays out as it was, and its saved results stay team results", async () => {
    // The fixture's live draw has fixed teams: MG8 & MG9 against MG10 & MG11.
    const { draw } = await lib.getMiniGameState();
    assert.equal(draw!.id, 2);
    assert.deepEqual(draw!.matches, [{ id: "m1", round: 1, number: 1, a: ["MG8", "MG9"], b: ["MG10", "MG11"] }]);
    assert.deepEqual([draw!.totalMatches, draw!.totalRounds], [1, 1]);
    assert.equal(await lib.lockScore(2, "m1", 21, 12), "ok");
    const after = await lib.getMiniGameState();
    assert.equal(after.draw!.matches.length, 1, "no extra rounds are added to a fixed-teams draw");
    const { rows } = await c.query(`SELECT mg_name, team_id, wins, finish_place, teams_count FROM rr_results WHERE draw_id = 2 ORDER BY mg_name`);
    assert.deepEqual(
      rows.map((r) => [r.mg_name, r.team_id, r.wins, r.finish_place, r.teams_count]),
      [["MG10", 2, 0, 2, 2], ["MG11", 2, 0, 2, 2], ["MG8", 1, 1, 1, 2], ["MG9", 1, 1, 1, 2]],
    );
    await c.query(`UPDATE mini_game_draws SET archived_at = NOW() WHERE id = 2`);
  });

  test("the draw makes round 1 only: 4 games, 24 in the night", async () => {
    await lib.createDraw();
    const { draw } = await lib.getMiniGameState();
    assert.equal(draw!.matches.length, 4);
    assert.deepEqual([draw!.totalMatches, draw!.totalRounds], [24, 6]);
    assert.deepEqual(new Set(draw!.matches.map((m) => m.round)), new Set([1]));
    const { rows } = await c.query(`SELECT teams FROM mini_game_draws WHERE id = $1`, [draw!.id]);
    assert.deepEqual(rows[0].teams, [], "no fixed teams stored");
    // A second draw while this one is live changes nothing.
    await lib.createDraw();
    assert.deepEqual((await lib.getMiniGameState()).draw!.matches, draw!.matches);
  });

  test("round 2 isn't drawn until round 1's last score is in; then everyone has a new partner", async () => {
    const { draw } = await lib.getMiniGameState();
    const [g1, g2, g3, g4] = draw!.matches;
    for (const g of [g1, g2, g3]) assert.equal(await lib.lockScore(draw!.id, g.id, 21, 15), "ok");
    assert.equal((await lib.getMiniGameState()).draw!.matches.length, 4, "still one round with a game to go");
    assert.equal(await lib.lockScore(draw!.id, "r2-1", 21, 15), "invalid", "a game that isn't drawn yet can't be scored");

    assert.equal(await lib.lockScore(draw!.id, g4.id, 18, 21), "ok");
    const next = (await lib.getMiniGameState()).draw!;
    assert.equal(next.matches.length, 8);
    assert.deepEqual(next.matches.slice(4).map((m) => [m.id, m.round, m.number]), [["r2-1", 2, 5], ["r2-2", 2, 6], ["r2-3", 2, 7], ["r2-4", 2, 8]]);
    checkNight(next.matches, 2);
    assert.equal(await lib.lockScore(draw!.id, g4.id, 21, 0), "already-locked", "a locked score stays");
  });

  test("everyone opening the page as a round ends adds that round once", async () => {
    // Round 2's last score goes in without the follow-up draw (as if the
    // connection dropped), then many pages load at the same moment.
    const { draw } = await lib.getMiniGameState();
    for (const m of draw!.matches.filter((x) => x.round === 2)) {
      await c.query(`INSERT INTO mini_game_scores (draw_id, match_id, score_a, score_b) VALUES ($1, $2, 21, 17)`, [draw!.id, m.id]);
    }
    const states = await Promise.all(Array.from({ length: 8 }, () => lib.getMiniGameState()));
    const { rows } = await c.query(`SELECT matches FROM mini_game_draws WHERE id = $1`, [draw!.id]);
    assert.equal(rows[0].matches.length, 12, "exactly one round 3");
    for (const s of states) assert.deepEqual(s.draw!.matches, rows[0].matches, "every page shows the same round 3");
    checkNight(rows[0].matches, 3);
  });

  test("after round 6 the night is over: 24 games, and every player's result is saved with places out of 16", async () => {
    for (let i = 0; i < 4; i++) await playRound();
    const { draw } = await lib.getMiniGameState();
    assert.equal(draw!.matches.length, 24);
    assert.equal(Object.keys(draw!.scores).length, 24, "every game scored");
    checkNight(draw!.matches);
    await lib.getMiniGameState();
    assert.equal((await lib.getMiniGameState()).draw!.matches.length, 24, "no round 7");

    const standings = computePlayerStandings([], draw!.matches, draw!.scores);
    const { rows } = await c.query(
      `SELECT mg_name, team_id, wins, losses, points_for, points_against, rr_points, finish_place, teams_count FROM rr_results WHERE draw_id = $1`,
      [draw!.id],
    );
    assert.equal(rows.length, 16);
    const byName = new Map(rows.map((r) => [r.mg_name, r]));
    for (const s of standings) {
      const r = byName.get(s.name)!;
      assert.deepEqual(
        [r.team_id, r.wins, r.losses, r.points_for, r.points_against, r.rr_points, r.finish_place, r.teams_count],
        [0, s.won, s.lost, s.pointsFor, s.pointsAgainst, s.points, s.place, 16],
        s.name,
      );
      assert.equal(r.wins + r.losses, 6, `${s.name} played 6`);
    }
    assert.equal(rows.reduce((n, r) => n + r.wins, 0), 48, "two winners in each of 24 games");
  });
});
