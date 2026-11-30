// An admin swaps an Arena score that was entered the wrong way round
// (Admin → Arena → Results → Swap score). The two pairs' scores trade
// places, the other pair becomes the winner, and points follow: they're
// worked out from the records. A peak rank reached only on the wrong win
// doesn't stay.
//
// Needs Postgres (DATA_GUARD_TEST_URL's server). CI sets
// DATA_GUARD_REQUIRE_DB=1, so it can't be skipped silently.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import pg from "pg";
import { migrate } from "../scripts/db/migrate.mjs";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `arena_swap_${process.pid}`;
const SEED = readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");

// The fixture: game 1, players 4 & 5 beat 6 & 7 21–15 (confirmed);
// game 3 is accepted, not played; game 5 is disputed, entered 21–19.
const GAME = 1;
const OPEN = 3;
const DISPUTED = 5;

describe("an admin swaps a score entered the wrong way round", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  let c: pg.Client;
  let arena: typeof import("../lib/arena-db.ts");
  let database: typeof import("../lib/database.ts");
  const saved = { driver: process.env.DATABASE_DRIVER, url: process.env.POSTGRES_URL };
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const game = async (id: number) =>
    (await c.query(`SELECT status, score_posting, score_accepting, resolved_by_admin, retired_by FROM arena_challenges WHERE id = $1`, [id])).rows[0];
  const world = async () => {
    arena.invalidateWorld();
    return arena.loadWorld({ skipSync: true });
  };
  const winnersOf = (w: Awaited<ReturnType<typeof world>>, id: number) =>
    w.results
      .filter((r) => r.challengeId === id && r.won)
      .map((r) => r.playerId)
      .sort((a, b) => a - b);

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
    arena = await import("../lib/arena-db.ts");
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

  test("the scores trade places, the other pair wins, and their points follow", async () => {
    const before = await world();
    assert.deepEqual(winnersOf(before, GAME), [4, 5]);
    const wpBefore = new Map([4, 5, 6, 7].map((id) => [id, before.ranks.get(id)!.wpChallenges]));

    await arena.adminResolve(GAME, "swap", "");

    assert.deepEqual(await game(GAME), { status: "completed", score_posting: 15, score_accepting: 21, resolved_by_admin: true, retired_by: null });
    const after = await world();
    assert.deepEqual(winnersOf(after, GAME), [6, 7], "6 & 7 are the winners now");
    // A win's base points move from the old winners to the new ones.
    for (const id of [4, 5]) assert.ok(after.ranks.get(id)!.wpChallenges < wpBefore.get(id)!, `player ${id} loses the win's points`);
    for (const id of [6, 7]) assert.ok(after.ranks.get(id)!.wpChallenges > wpBefore.get(id)!, `player ${id} gets the win's points`);
  });

  test("a peak rank held up only by the wrong win comes down to what the points earn now", async () => {
    const { indexForWp } = await import("../lib/ranks.ts");
    // Put it back the way it was entered, with player 4's stored peak above
    // what anyone here earns, then swap again.
    await arena.adminResolve(GAME, "swap", "");
    await c.query(`UPDATE arena_player_ranks SET peak_index = 9, seen_index = 9 WHERE player_id = 4`);
    await arena.adminResolve(GAME, "swap", "");
    const w = await world();
    const earned = indexForWp(w.ranks.get(4)!.wpTotal);
    assert.ok(earned < 9);
    const { rows } = await c.query(`SELECT peak_index, seen_index FROM arena_player_ranks WHERE player_id = 4`);
    assert.deepEqual(rows[0], { peak_index: earned, seen_index: earned });
    assert.equal(w.ranks.get(4)!.earned, earned, "the rank shown is what the points earn");
    // A player whose stored peak isn't above their points keeps it.
    const { rows: six } = await c.query(`SELECT peak_index FROM arena_player_ranks WHERE player_id = 6`);
    assert.equal(six[0].peak_index, 1);
  });

  test("swapping twice puts it back", async () => {
    await arena.adminResolve(GAME, "swap", "");
    assert.deepEqual([(await game(GAME)).score_posting, (await game(GAME)).score_accepting], [21, 15]);
    assert.deepEqual(winnersOf(await world(), GAME), [4, 5]);
  });

  test("a disputed score can be swapped: it is settled the other way round", async () => {
    await arena.adminResolve(DISPUTED, "swap", "");
    const g = await game(DISPUTED);
    assert.deepEqual([g.status, g.score_posting, g.score_accepting, g.resolved_by_admin], ["completed", 19, 21, true]);
    assert.deepEqual(winnersOf(await world(), DISPUTED), [10, 11]);
  });

  test("a game with no score, or one decided by a retirement, can't be swapped", async () => {
    const refuses = (id: number) =>
      assert.rejects(arena.adminResolve(id, "swap", ""), (err: unknown) => err instanceof arena.ArenaError && err.code === "not_swappable");
    const open = await game(OPEN);
    await refuses(OPEN);
    assert.deepEqual(await game(OPEN), open, "untouched");

    await c.query(`UPDATE arena_challenges SET retired_by = 'accepting', score_posting = NULL, score_accepting = NULL WHERE id = $1`, [GAME]);
    await refuses(GAME);
    assert.equal((await game(GAME)).retired_by, "accepting");
  });
});
