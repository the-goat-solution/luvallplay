// The mini game round robin: players from the mini game day's sign-ups (or
// the regulars' list), two tiers, partners drawn again every round (tier 1 +
// tier 2), as many rounds as an admin chose, players taking turns to sit out
// when the count isn't a multiple of 4, standings per player.
//
// The draw rules run on their own over many random nights; the setup (who
// plays, tier guesses, rounds) and the round by round flow (a round's last
// score draws the next one, exactly once) run on a real Postgres through
// the real functions. Needs Postgres (DATA_GUARD_TEST_URL's server) for
// that part; CI sets DATA_GUARD_REQUIRE_DB=1, so it can't be skipped silently.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import pg from "pg";
import { migrate } from "../scripts/db/migrate.mjs";
import {
  DEFAULT_ROUNDS,
  computePlayerStandings,
  isLegacyDraw,
  legacyMatches,
  roundFinished,
  roundsOf,
  type Match,
  type Score,
} from "../lib/mini-game.ts";
import { LEGACY_ROSTER, PLAYER_NAMES, drawRound, legacyTierOf, previewNight, roundPlan, type DrawPlayer } from "../lib/mini-game-roster.ts";

const key = (x: string, y: string) => [x, y].sort().join(" + ");

/** n players, the first `ones` in tier 1. */
const squad = (n: number, ones: number): DrawPlayer[] => Array.from({ length: n }, (_, i) => ({ name: `P${i + 1}`, tier: i < ones ? 1 : 2 }));

/**
 * Checks every rule a night's games must keep, for any number of players.
 * Returns how often opponents met again, and partners repeated.
 */
function checkNight(night: Match[], players: DrawPlayer[], rounds: number): { repeatMeetings: number; mostMeetings: number; repeatPartners: number } {
  const { gamesPerRound, sittingOut } = roundPlan(players.length);
  const tier = new Map(players.map((p) => [p.name, p.tier]));
  assert.equal(night.length, rounds * gamesPerRound, `${rounds} rounds of ${gamesPerRound} games`);
  assert.deepEqual(night.map((m) => m.number), night.map((_, i) => i + 1), "games numbered 1, 2, 3… in running order");
  assert.equal(new Set(night.map((m) => m.id)).size, night.length, "game ids are unique");
  const partners = new Set<string>();
  const met = new Map<string, number>();
  const satOut = new Map(players.map((p) => [p.name, 0]));
  let repeatPartners = 0;
  for (const [round, games] of roundsOf(night)) {
    assert.equal(games.length, gamesPerRound, `round ${round}: ${gamesPerRound} games`);
    const playing = games.flatMap((m) => [...m.a, ...m.b]);
    assert.equal(new Set(playing).size, playing.length, `round ${round}: nobody plays twice`);
    for (const n of playing) assert.ok(tier.has(n), `round ${round}: ${n} is one of tonight's players`);
    const sitting = players.filter((p) => !playing.includes(p.name));
    assert.equal(sitting.length, sittingOut, `round ${round}: ${sittingOut} sit out`);
    for (const p of sitting) satOut.set(p.name, satOut.get(p.name)! + 1);
    // Taking turns: nobody sits out twice before everyone has once.
    const counts = [...satOut.values()];
    assert.ok(Math.max(...counts) - Math.min(...counts) <= 1, `round ${round}: sit-outs taken in turn (${counts})`);
    // As many tier 1 + tier 2 pairs as the players on court allow.
    const ones = playing.filter((n) => tier.get(n) === 1).length;
    const twos = playing.length - ones;
    const mixed = games.flatMap((m) => [m.a, m.b]).filter((pair) => tier.get(pair[0]) !== tier.get(pair[1])).length;
    assert.equal(mixed, Math.min(ones, twos), `round ${round}: ${Math.min(ones, twos)} tier 1 + tier 2 pairs`);
    for (const m of games) {
      for (const pair of [m.a, m.b]) {
        if (partners.has(key(...pair))) repeatPartners++;
        partners.add(key(...pair));
      }
      for (const x of m.a) for (const y of m.b) met.set(key(x, y), (met.get(key(x, y)) ?? 0) + 1);
    }
  }
  const counts = [...met.values()];
  return { repeatMeetings: counts.reduce((s, n) => s + n - 1, 0), mostMeetings: Math.max(...counts), repeatPartners };
}

describe("the draw", () => {
  test("the regulars' list: two tiers of 8 (the old tiers 1 and 2 are tier 1, the old tiers 3 and 4 tier 2)", () => {
    assert.equal(PLAYER_NAMES.length, 16);
    assert.equal(new Set(PLAYER_NAMES).size, 16, "no name twice");
    const tier1 = LEGACY_ROSTER.filter((p) => p.tier === 1).map((p) => p.name).sort();
    assert.deepEqual(tier1, ["Hòa", "Khoai Lang", "Sơn", "Huy", "Quang", "Timba", "Hùng", "Tố Anh"].sort());
    assert.equal(legacyTierOf("kelcee"), 2, "matched in any case");
    assert.equal(legacyTierOf("Someone New"), undefined);
  });

  test("how a round works out: games of 4, the rest sit out", () => {
    assert.deepEqual(roundPlan(16), { gamesPerRound: 4, sittingOut: 0 });
    assert.deepEqual(roundPlan(13), { gamesPerRound: 3, sittingOut: 1 });
    assert.deepEqual(roundPlan(7), { gamesPerRound: 1, sittingOut: 3 });
    assert.deepEqual(roundPlan(4), { gamesPerRound: 1, sittingOut: 0 });
  });

  test("the number of rounds is whatever was chosen: 6 by default, 24 games for 16 players", () => {
    assert.equal(DEFAULT_ROUNDS, 6);
    assert.equal(previewNight(LEGACY_ROSTER, DEFAULT_ROUNDS).length, 24);
    for (const rounds of [1, 3, 8, 10]) {
      const night = previewNight(LEGACY_ROSTER, rounds);
      assert.equal(night.length, rounds * 4);
      for (const p of LEGACY_ROSTER) assert.equal(night.filter((m) => [...m.a, ...m.b].includes(p.name)).length, rounds, `${p.name} plays ${rounds}`);
    }
  });

  test("16 regulars over 150 nights: everyone plays every round, a new tier 1 + tier 2 partner each time, opponents spread out", () => {
    const nights = 150;
    let repeats = 0;
    let worst = 0;
    for (let i = 0; i < nights; i++) {
      const r = checkNight(previewNight(LEGACY_ROSTER, 6), LEGACY_ROSTER, 6);
      assert.equal(r.repeatPartners, 0, "never the same partner twice");
      repeats += r.repeatMeetings;
      worst = Math.max(worst, r.mostMeetings);
    }
    // Each round is drawn from the results so far (it can't plan the rounds
    // after it): about 5 repeat meetings in a night of 96.
    assert.ok(repeats / nights < 7, `average repeat meetings per night ${repeats / nights}`);
    assert.ok(worst <= 2, `two players met ${worst} times in one night`);
  });

  // [players, tier 1 count, rounds]
  const shapes: [number, number, number][] = [
    [13, 7, 6], // 1 sits out a round
    [14, 5, 7], // 2 sit out, tiers uneven
    [15, 8, 6], // 3 sit out
    [12, 6, 6],
    [10, 3, 5], // tier 2 much bigger: some tier 2 pairs every round
    [18, 9, 6],
    [20, 10, 6], // 5 games a round
    [9, 0, 4], // nobody in tier 1
    [8, 4, 4],
  ];
  for (const [n, ones, rounds] of shapes) {
    test(`${n} players (${ones} in tier 1), ${rounds} rounds: sit-outs taken in turn, as many cross-tier pairs as possible, no partner twice`, () => {
      const players = squad(n, ones);
      for (let i = 0; i < 20; i++) {
        const r = checkNight(previewNight(players, rounds), players, rounds);
        assert.equal(r.repeatPartners, 0, "never the same partner twice");
      }
    });
  }

  test("with very few players, repeat partners can't be avoided, but every game still has 4 different players", () => {
    const players = squad(5, 2);
    checkNight(previewNight(players, 8), players, 8);
  });

  test("the bigger tier's extra players take turns pairing within their tier", () => {
    const players = squad(12, 4); // 8 in tier 2: 2 tier 2 pairs a round
    const same = new Map<string, number>();
    for (const m of previewNight(players, 8)) {
      for (const pair of [m.a, m.b]) if (pair.every((x) => Number(x.slice(1)) > 4)) for (const x of pair) same.set(x, (same.get(x) ?? 0) + 1);
    }
    const counts = players.filter((p) => p.tier === 2).map((p) => same.get(p.name) ?? 0);
    // 8 rounds × 4 tier 2 players in same-tier pairs = 32 turns over 8 players: 4 each.
    assert.ok(Math.max(...counts) - Math.min(...counts) <= 1, `turns ${counts}`);
  });

  test("partners change every round, and the draw doesn't always list the same player first", () => {
    const rounds = roundsOf(previewNight(LEGACY_ROSTER, 6));
    for (let r = 1; r < rounds.length; r++) {
      const before = new Set(rounds[r - 1][1].flatMap((m) => [key(...m.a), key(...m.b)]));
      for (const m of rounds[r][1]) for (const pair of [m.a, m.b]) assert.ok(!before.has(key(...pair)));
    }
    const firstTiers = new Set<number>();
    for (let i = 0; i < 20; i++) for (const m of previewNight(LEGACY_ROSTER, 2)) firstTiers.add(legacyTierOf(m.a[0])!);
    assert.deepEqual([...firstTiers].sort(), [1, 2], "either tier can be listed first");
  });

  test("each round is drawn from the games so far: numbers carry on", () => {
    let history: Match[] = [];
    for (let round = 1; round <= 4; round++) {
      const games = drawRound({ players: LEGACY_ROSTER, history, round });
      assert.deepEqual(games.map((m) => m.round), [round, round, round, round]);
      assert.equal(games[0].number, history.length + 1);
      assert.equal(games[0].id, `r${round}-1`);
      history = [...history, ...games];
    }
  });

  test("more rounds than partners to go round: 8 rounds use every tier 1 + tier 2 partnership once, and round 9 still draws", () => {
    let history: Match[] = [];
    for (let round = 1; round <= 9; round++) history = [...history, ...drawRound({ players: LEGACY_ROSTER, history, round })];
    const first8 = new Set(history.filter((m) => m.round <= 8).flatMap((m) => [key(...m.a), key(...m.b)]));
    assert.equal(first8.size, 64, "8 rounds: all 64 partnerships, none twice");
    assert.equal(history.length, 36);
  });

  test("fewer than 4 players, or two with the same name, can't be drawn", () => {
    assert.throws(() => drawRound({ players: squad(3, 1), history: [], round: 1 }), /at least 4/);
    assert.throws(() => drawRound({ players: [...squad(4, 2), { name: "P1", tier: 2 }], history: [], round: 1 }), /different/);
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
    // No mini game day near today and no memberships on the sign-up lists:
    // this night is the regulars' list, as before players came from sign-ups.
    await c.query(`UPDATE sessions SET mini_game = FALSE`);
    await c.query(`UPDATE memberships SET status = 'cancelled'`);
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

  test("with no mini game day, the page offers the regulars' list: 16 players, 6 rounds of 4 games", async () => {
    const state = await lib.getMiniGameState();
    assert.equal(state.draw, null);
    assert.deepEqual(state.players, PLAYER_NAMES);
    assert.deepEqual(state.setup, { date: null, rounds: 6, gamesPerRound: 4, sittingOut: 0 });
  });

  test("the draw makes round 1 only: 4 games, 24 in the night", async () => {
    assert.equal(await lib.createDraw(), "ok");
    const { draw } = await lib.getMiniGameState();
    assert.equal(draw!.matches.length, 4);
    assert.deepEqual([draw!.totalMatches, draw!.totalRounds], [24, 6]);
    assert.deepEqual(new Set(draw!.matches.map((m) => m.round)), new Set([1]));
    const { rows } = await c.query(`SELECT teams FROM mini_game_draws WHERE id = $1`, [draw!.id]);
    assert.deepEqual(
      [rows[0].teams.format, rows[0].teams.date, rows[0].teams.rounds, rows[0].teams.players],
      ["rotating", null, 6, LEGACY_ROSTER],
      "the regulars, their tiers and the rounds are stored with the draw",
    );
    // A second draw while this one is live changes nothing.
    assert.equal(await lib.createDraw(), "exists");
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
    checkNight(next.matches, LEGACY_ROSTER, 2);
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
    checkNight(rows[0].matches, LEGACY_ROSTER, 3);
  });

  test("after round 6 the night is over: 24 games, and every player's result is saved with places out of 16", async () => {
    for (let i = 0; i < 4; i++) await playRound();
    const { draw } = await lib.getMiniGameState();
    assert.equal(draw!.matches.length, 24);
    assert.equal(Object.keys(draw!.scores).length, 24, "every game scored");
    checkNight(draw!.matches, LEGACY_ROSTER, 6);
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

describe("players from the mini game day's sign-ups", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  const DB = `mini_game_setup_${process.pid}`;
  let c: pg.Client;
  let lib: typeof import("../lib/mini-game-db.ts");
  let setup: typeof import("../lib/mini-game-setup.ts");
  let database: typeof import("../lib/database.ts");
  let today = "";
  const saved = { driver: process.env.DATABASE_DRIVER, url: process.env.POSTGRES_URL };
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const plusDays = (n: number) => {
    const d = new Date(`${today}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };
  const playDay = async (date: string, mini: boolean) => {
    await c.query(`INSERT INTO sessions (date, courts, max_spots, mini_game, registration_locked) VALUES ($1, 4, 16, $2, $2) ON CONFLICT DO NOTHING`, [date, mini]);
    await c.query(`UPDATE sessions SET mini_game = $2 WHERE date = $1`, [date, mini]);
  };
  const book = (date: string, first: string, last: string, email: string) =>
    c.query(`INSERT INTO bookings (session_date, first_name, last_name, email, status) VALUES ($1, $2, $3, $4, 'confirmed') RETURNING id`, [date, first, last, email]);
  const byName = (s: Awaited<ReturnType<typeof setup.getMiniGameSetup>>) => Object.fromEntries(s.players.map((p) => [p.name, p]));

  before(async () => {
    assert.ok(BASE_URL, "DATA_GUARD_TEST_URL must be set (DATA_GUARD_REQUIRE_DB=1)");
    const admin = new pg.Client({ connectionString: urlFor("postgres") });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${DB}`);
    await admin.end();
    c = new pg.Client({ connectionString: urlFor(DB) });
    await c.connect();
    await migrate(c, { log: () => {} });
    await c.query(SEED);
    await c.query(`UPDATE sessions SET mini_game = FALSE`);
    await c.query(`UPDATE memberships SET status = 'cancelled'`);
    await c.query(`UPDATE mini_game_draws SET archived_at = NOW()`);
    process.env.DATABASE_DRIVER = "postgres";
    process.env.POSTGRES_URL = urlFor(DB);
    database = await import("../lib/database.ts");
    lib = await import("../lib/mini-game-db.ts");
    setup = await import("../lib/mini-game-setup.ts");
    const { getClubToday } = await import("../lib/dates.ts");
    today = getClubToday().dateKey;
    await c.query(`DELETE FROM bookings WHERE session_date BETWEEN $1::date AND $1::date + 3`, [today]);

    await playDay(today, true);
    // Accounts: one linked to a regular's mini game name; one (not playing
    // tonight) linked to "Huy".
    await c.query(
      `INSERT INTO players (email, first_name, last_name, minigame_name) VALUES
       ('kl@mg.test', 'Khang', 'Le', 'Khoai Lang'), ('huy.other@mg.test', 'Huy', 'Other', 'Huy')`,
    );
    // Round robin records under two first names, and a court board tier.
    await c.query(
      `INSERT INTO rr_results (draw_id, mg_name, session_date, team_id, wins, losses, points_for, points_against, rr_points, finish_place, teams_count) VALUES
       (1, 'Sam', '2026-01-02', 0, 5, 1, 120, 90, 10, 1, 16), (1, 'Wen', '2026-01-02', 0, 1, 5, 90, 120, 2, 16, 16)`,
    );
    await c.query(`INSERT INTO casual_play_profiles (email, tier) VALUES ('ly.h@mg.test', 1)`);
    await setup.rememberTiers({ "zed@mg.test": 1 }, null);

    for (const [first, last, email] of [
      ["Khang", "Le", "KL@mg.test"],
      ["Ly", "Hoang", "ly.h@mg.test"],
      ["Ly", "Nguyen", "ly.n@mg.test"],
      ["Kelcee", "Lee", "kel@mg.test"],
      ["Huy", "Tran", "huy@mg.test"],
      ["Sam", "Star", "sam@mg.test"],
      ["Wen", "Weak", "wen@mg.test"],
      ["Zed", "Saved", "zed@mg.test"],
      ["Amy", "A", "amy@mg.test"],
      ["Bob", "B", "bob@mg.test"],
      ["Cat", "C", "cat@mg.test"],
      ["Dan", "D", "dan@mg.test"],
      ["Dan", "D", "dan@mg.test"], // booked twice
    ]) await book(today, first, last, email);
    // Someone who can't come, with a stand-in.
    const { rows } = await book(today, "Orig", "Person", "orig@mg.test");
    await c.query(`INSERT INTO session_fill_ins (session_date, booking_id, first_name, last_name, email) VALUES ($1, $2, 'Fil', 'Stand', 'fil@mg.test')`, [today, rows[0].id]);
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
    await admin.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
    await admin.end();
  });

  test("today's mini game day gives the players: each person once, a stand-in instead of who they replace", async () => {
    assert.equal(await setup.findMiniGameDay(), today);
    const s = await setup.getMiniGameSetup();
    assert.equal(s.date, today);
    assert.deepEqual(
      s.players.map((p) => p.name).sort(),
      ["Amy", "Bob", "Cat", "Dan", "Fil", "Huy T.", "Kelcee", "Khoai Lang", "Ly H.", "Ly N.", "Sam", "Wen", "Zed"].sort(),
    );
  });

  test("names: a linked mini game name is kept, first names otherwise, made unique (and never someone else's linked name)", async () => {
    const p = byName(await setup.getMiniGameSetup());
    assert.equal(p["Khoai Lang"].email, "kl@mg.test");
    assert.equal(p["Khoai Lang"].linked, true);
    assert.equal(p["Khoai Lang"].fullName, "Khang Le");
    assert.equal(p["Ly H."].email, "ly.h@mg.test", "two Lys: last initials");
    assert.equal(p["Ly N."].email, "ly.n@mg.test");
    assert.equal(p["Huy T."].email, "huy@mg.test", "'Huy' is linked to another account");
    assert.equal(p.Kelcee.linked, false);
  });

  test("tier guesses, first match wins: saved, past mini game, court board, round robin results, then evening up", async () => {
    const s = await setup.getMiniGameSetup();
    const p = byName(s);
    assert.deepEqual([p.Zed.tier, p.Zed.tierSource], [1, "saved"]);
    assert.deepEqual([p["Khoai Lang"].tier, p["Khoai Lang"].tierSource], [1, "past"], "linked to a regular's name");
    assert.deepEqual([p.Kelcee.tier, p.Kelcee.tierSource], [2, "past"], "plays under a regular's name nobody else has");
    assert.deepEqual([p["Ly H."].tier, p["Ly H."].tierSource], [1, "board"]);
    assert.deepEqual([p.Sam.tier, p.Sam.tierSource], [1, "results"], "won 5 of 6");
    assert.deepEqual([p.Wen.tier, p.Wen.tierSource], [2, "results"], "won 1 of 6");
    for (const n of ["Amy", "Bob", "Cat", "Dan", "Fil", "Huy T.", "Ly N."]) assert.equal(p[n].tierSource, "none", n);
    const ones = s.players.filter((x) => x.tier === 1).length;
    assert.ok(Math.abs(ones - (13 - ones)) <= 1, `tiers evened up: ${ones} and ${13 - ones}`);
  });

  test("before the start, the page gets the names, the rounds and how a round works out, and never a tier", async () => {
    const state = await lib.getMiniGameState();
    assert.equal(state.draw, null);
    assert.equal(state.players.length, 13);
    assert.deepEqual(state.setup, { date: today, rounds: 6, gamesPerRound: 3, sittingOut: 1 });
    const json = JSON.stringify(state);
    assert.ok(!json.includes("tier"), "no tiers");
    assert.ok(!json.includes("@mg.test"), "no emails");
  });

  test("rounds: the club default, then the day's own; an admin's tiers are saved for next time", async () => {
    await setup.saveDefaultRounds(4, null);
    assert.equal((await setup.getMiniGameSetup()).rounds, 4);
    assert.equal(await setup.getDefaultRoundsSetting(), 4);
    await setup.saveMiniGameDaySetup(today, 3, { "ly.n@mg.test": 1, "amy@mg.test": 2 }, null);
    const s = await setup.getMiniGameSetup();
    assert.deepEqual([s.rounds, s.roundsChosen], [3, true]);
    assert.deepEqual([byName(s)["Ly N."].tier, byName(s)["Ly N."].tierSource], [1, "saved"]);
    assert.deepEqual([byName(s).Amy.tier, byName(s).Amy.tierSource], [2, "saved"]);
    assert.equal(byName(s).Zed.tierSource, "saved", "earlier saved tiers are kept");
    // Out-of-range rounds aren't stored as such.
    assert.equal(setup.clampRounds("0"), null);
    assert.equal(setup.clampRounds("16"), null);
    assert.equal(setup.clampRounds(" 15 "), 15);
  });

  test("a mini game day up to 2 days ahead counts when today isn't one; 3 days ahead doesn't, nor a day with fewer than 4 players", async () => {
    await playDay(today, false);
    await playDay(plusDays(2), true);
    for (const [f, l, e] of [["A1", "X", "a1@mg.test"], ["A2", "X", "a2@mg.test"], ["A3", "X", "a3@mg.test"], ["A4", "X", "a4@mg.test"]]) await book(plusDays(2), f, l, e);
    assert.equal(await setup.findMiniGameDay(), plusDays(2));
    assert.equal((await setup.getMiniGameSetup()).players.length, 4);

    await playDay(plusDays(2), false);
    await playDay(plusDays(3), true);
    assert.equal(await setup.findMiniGameDay(), null);
    assert.equal((await setup.getMiniGameSetup()).date, null, "the regulars' list");

    await playDay(plusDays(3), false);
    await playDay(plusDays(1), true);
    await book(plusDays(1), "Solo", "One", "solo@mg.test");
    assert.equal(await setup.findMiniGameDay(), plusDays(1));
    const few = await setup.getMiniGameSetup();
    assert.deepEqual([few.date, few.players.length], [null, 16], "1 player: the regulars' list");
    await playDay(plusDays(1), false);
    await playDay(today, true);
  });

  test("a night of 13: 3 rounds of 3 games, one player sitting out each round in turn, results saved out of 13, tiers remembered", async () => {
    const before = await setup.getMiniGameSetup();
    assert.equal(await lib.createDraw(), "ok");
    const { rows } = await c.query(`SELECT teams FROM mini_game_draws WHERE archived_at IS NULL`);
    const info = rows[0].teams;
    assert.deepEqual([info.format, info.date, info.rounds], ["rotating", today, 3]);
    assert.deepEqual(info.players, before.players.map((p) => ({ name: p.name, tier: p.tier })), "the draw keeps tonight's players and tiers");

    let state = (await lib.getMiniGameState()).draw!;
    assert.deepEqual([state.totalMatches, state.totalRounds], [9, 3]);
    for (let r = 0; r < 3; r++) {
      state = (await lib.getMiniGameState()).draw!;
      for (const m of state.matches.filter((x) => !state.scores[x.id])) assert.equal(await lib.lockScore(state.id, m.id, 21, 10 + m.number), "ok");
    }
    state = (await lib.getMiniGameState()).draw!;
    assert.equal(state.matches.length, 9, "no round 4");
    checkNight(state.matches, info.players, 3);

    // A late sign-up doesn't change a night already under way.
    await book(today, "Late", "Comer", "late@mg.test");
    assert.equal((await lib.getMiniGameState()).players.length, 13);

    const { rows: results } = await c.query(`SELECT mg_name, wins, losses, teams_count FROM rr_results WHERE draw_id = $1`, [state.id]);
    assert.equal(results.length, 13);
    assert.ok(results.every((r) => r.teams_count === 13 && r.wins + r.losses <= 3 && r.wins + r.losses >= 2));
    assert.equal(results.filter((r) => r.wins + r.losses === 2).length, 3, "three different players sat out once each");

    // Every player's tier is now remembered: next time they're all "saved".
    await c.query(`UPDATE mini_game_draws SET archived_at = NOW()`);
    const next = await setup.getMiniGameDaySetup(today);
    for (const p of next.players.filter((x) => x.email !== "late@mg.test")) assert.equal(p.tierSource, "saved", p.name);
    assert.equal(byName(next).Late.tierSource, "none");
  });
});
