// Skill ratings (build sheet item 2.1, module `ratings`): the job
// (lib/ratings) and the `ratings.*` endpoints through their real route files
// and the real wrapper (lib/app-api.ts), on a real Postgres. Made-up people
// only (the golden seed): 1 Olivia (owner), 2 Adam (admin), 3 Mia, 4 Pete, 5,
// 6, 7 Tama, 9, 10 (members), and 99 who is in no club.
//
// The proofs: a result counts only once the other side (or an admin) agrees,
// never on the entering side's word alone; it moves the ratings exactly once,
// however often it is confirmed, refreshed or rebuilt, also with refreshes
// racing each other; a result disputed or voided after it counted is taken
// out and the ratings are recomputed without it (and it counts again when an
// admin validates it); the stored ratings always equal the pure replay of the
// ledger; a first rating starts from the person's stated level, and that seed
// is frozen; weeks freeze into history; the board, your own rating and
// history, and another member's rating show only what they may; the module
// off answers 404; deleting an account and merging two take the ratings with
// them.
//
// Needs Postgres (DATA_GUARD_TEST_URL's server). CI sets
// DATA_GUARD_REQUIRE_DB=1, so it can't be skipped silently.
import { describe, before, after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { existsSync } from "node:fs";
import { createHash } from "node:crypto";
import pg from "pg";
import { ENDPOINTS, type Endpoint } from "@luvallplay/api/contract";
import { periodOf, replayRatings, type RatingDiscipline } from "@luvallplay/core/rating";
import { migrate } from "../scripts/db/migrate.mjs";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `ratings_api_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");
const APP_DIR = new URL("../app/api/v1/app", import.meta.url).pathname;
const routeFile = (e: Endpoint) => `${APP_DIR}${e.path.replace(/\{(\w+)\}/g, "[$1]")}/route.ts`;
const mine = () => Object.entries(ENDPOINTS as Record<string, Endpoint>).filter(([id]) => id.startsWith("ratings."));

test("the ratings endpoints are signed-in club endpoints of the ratings module, each a GET with a route file", () => {
  const all = mine();
  assert.deepEqual(all.map(([id]) => id).sort(), ["ratings.board", "ratings.history", "ratings.me", "ratings.player"]);
  for (const [id, e] of all) {
    assert.equal(e.auth, "session", id);
    assert.equal(e.scope, "club", id);
    assert.equal(e.module, "ratings", id);
    assert.equal(e.method, "GET", id);
    assert.ok(existsSync(routeFile(e)), `${id}: no route file at ${routeFile(e)}`);
  }
});

describe("skill ratings on a real database", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const saved = { ...process.env };
  let admin: pg.Client;
  let database: typeof import("../lib/database.ts");
  let job: typeof import("../lib/ratings/job.ts");
  let refresh: typeof import("../lib/ratings/refresh.ts");
  const sha = (s: string) => createHash("sha256").update(s).digest("hex");
  const [OLIVIA, ADAM, MIA, PETE, P5, P6, TAMA, P9, P10, STRANGER] = [1, 2, 3, 4, 5, 6, 7, 9, 10, 99];
  const tokens = new Map<number, string>();
  const said = (r: { status: number; json: unknown }) => `${r.status} ${JSON.stringify(r.json)}`;
  const SPORT = "badminton";
  const OPTIONS = { arenaTable: null };

  type Handler = (request: Request, args: { params: Promise<Record<string, string>> }) => Promise<Response>;
  async function call(id: string, playerId: number, o: { id?: number; body?: unknown; query?: Record<string, string> } = {}) {
    const e = (ENDPOINTS as Record<string, Endpoint>)[id];
    const mod = (await import(routeFile(e))) as Record<string, Handler>;
    const params: Record<string, string> = { club: "three-wolves", ...(e.path.includes("{id}") ? { id: String(o.id) } : {}) };
    const path = e.path.replace(/\{(\w+)\}/g, (_, k: string) => encodeURIComponent(params[k]));
    const qs = o.query ? `?${new URLSearchParams(o.query)}` : "";
    const r = await mod[e.method](
      new Request(`http://localhost/api/v1/app${path}${qs}`, {
        method: e.method,
        headers: { authorization: `Bearer ${tokens.get(playerId)}`, "content-type": "application/json" },
        ...(e.method === "GET" ? {} : { body: JSON.stringify(o.body ?? {}) }),
      }),
      { params: Promise.resolve(params) },
    );
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { status: r.status, json: (await r.json()) as Record<string, any> };
  }
  const rows = async (sql: string, params: unknown[] = []) => (await admin.query(sql, params)).rows;
  /** A game that began two hours ago with these players in it, the first being the poster. */
  async function game(ids: number[]): Promise<number> {
    const m = (await admin.query(`INSERT INTO open_matches (tenant_id, created_by, starts_at, slots, filled) VALUES (1, $1, now() - interval '2 hours', $2, $2) RETURNING id`, [ids[0], ids.length])).rows[0];
    for (const p of ids) await admin.query(`INSERT INTO open_match_players (tenant_id, match_id, player_id) VALUES (1, $1, $2)`, [m.id, p]);
    return Number(m.id);
  }
  /** A result entered by `who` (side a, with `partnerId` for doubles), validated by the rules alone. */
  async function entered(who: number, players: number[], partnerId?: number): Promise<number> {
    const g = await game(players);
    const r = await call("results.create", who, { id: g, body: { games: [[21, 15], [21, 17]], ...(partnerId ? { partnerId } : {}) } });
    assert.equal(r.status, 201, said(r));
    assert.equal(r.json.result.validatedBy, "rules");
    return Number(r.json.result.id);
  }
  const rating = async (id: number, discipline: RatingDiscipline = "singles") =>
    (await rows(`SELECT * FROM ratings WHERE player_id = $1 AND sport = $2 AND discipline = $3`, [id, SPORT, discipline]))[0];
  /** Waits for the refresh a request starts after its answer (outside a request it runs at once, in the background). */
  async function settled(check: () => Promise<boolean>, what: string) {
    for (let i = 0; i < 100; i++) {
      if (await check()) return;
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.fail(`timed out waiting for: ${what}`);
  }
  const quiet = async () => {
    // Two reads 150 ms apart that agree: no background refresh is still writing.
    const read = async () => JSON.stringify(await rows(`SELECT player_id, discipline, rating, games FROM ratings ORDER BY 1, 2`));
    let a = await read();
    for (;;) {
      await new Promise((r) => setTimeout(r, 150));
      const b = await read();
      if (a === b) return;
      a = b;
    }
  };
  const auditClean = async (discipline: RatingDiscipline = "singles") => assert.deepEqual(await job.auditRatings(database.sql, SPORT, discipline), [], "stored ratings equal the replay");

  before(async () => {
    assert.ok(BASE_URL, "DATA_GUARD_TEST_URL must be set (DATA_GUARD_REQUIRE_DB=1)");
    const root = new pg.Client({ connectionString: urlFor("postgres") });
    await root.connect();
    await root.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await root.query(`CREATE DATABASE ${NAME}`);
    await root.end();
    admin = new pg.Client({ connectionString: urlFor(NAME) });
    await admin.connect();
    await migrate(admin, { log: () => {} });
    await admin.query(SEED);
    await admin.query(`INSERT INTO players (id, email, first_name, last_name, lang) VALUES ($1, 'stranger@example.com', 'Sam', 'Stranger', 'en')`, [STRANGER]);
    for (const id of [OLIVIA, ADAM, MIA, PETE, P5, P6, TAMA, P9, P10, STRANGER]) {
      const token = `ratings-${process.pid}-${id}`;
      tokens.set(id, token);
      await admin.query(`INSERT INTO player_sessions (player_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 day')`, [id, sha(token)]);
    }
    process.env.POSTGRES_URL = urlFor(NAME);
    process.env.DATABASE_DRIVER = "postgres";
    process.env.RATE_LIMIT_STORE = "database";
    process.env.TENANT_SLUG = "three-wolves";
    process.env.MODULES_CACHE_MS = "0";
    for (const k of ["TENANT_SCOPE", "APP_DATABASE_URL", "VERCEL_ENV", "POLLS_PILOT_TENANTS", "RATINGS_PILOT_TENANTS"]) delete process.env[k];
    process.env.POLLS_AVAILABILITY = "available";
    process.env.RATINGS_AVAILABILITY = "available";
    for (const m of ["polls", "ratings"]) {
      await admin.query(`INSERT INTO tenant_modules (tenant_id, module_id, enabled) VALUES (1, $1, TRUE) ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = TRUE`, [m]);
    }
    // Mia said she plays at an advanced level; Pete gave none.
    await admin.query(`INSERT INTO player_sport_profiles (player_id, sport, level) VALUES ($1, $2, 'advanced')`, [MIA, SPORT]);
    database = await import("../lib/database.ts");
    job = await import("../lib/ratings/job.ts");
    refresh = await import("../lib/ratings/refresh.ts");
  });
  after(async () => {
    await database?.closeDatabase();
    process.env = saved;
    await admin?.end();
    const root = new pg.Client({ connectionString: urlFor("postgres") });
    await root.connect();
    await root.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await root.end();
  });

  let first: number;

  test("Arena challenges confirmed by both sides count; the rest of the Arena doesn't (then the Arena is cleared for the tests below)", async () => {
    const counting = (await rows(`SELECT id FROM arena_challenges WHERE status = 'completed' AND NOT auto_confirmed AND disputed_at IS NULL AND NOT resolved_by_admin AND retired_by IS NULL ORDER BY id`)).map((r) => `arena:1:${r.id}`);
    assert.ok(counting.length > 0, "the golden seed has a confirmed challenge");
    const r = await refresh.refreshClubRatings(database.sql, 1, { arenaTable: "arena_challenges" });
    assert.deepEqual((await rows(`SELECT match_id FROM rating_matches WHERE excluded_at IS NULL ORDER BY match_id`)).map((x) => x.match_id), counting);
    assert.ok(r.rebuilt.length >= 1);
    await auditClean(r.rebuilt[0].discipline);
    await admin.query(`DELETE FROM rating_history; DELETE FROM ratings; DELETE FROM rating_matches; UPDATE arena_challenges SET status = 'void'`);
  });

  test("a result validated by the rules alone, on the entering side's word, doesn't count", async () => {
    first = await entered(MIA, [MIA, PETE]);
    const r = await refresh.refreshClubRatings(database.sql, 1, OPTIONS);
    assert.deepEqual([r.ledger.added, r.rebuilt.length], [0, 0]);
    assert.equal((await rows(`SELECT count(*)::int AS n FROM rating_matches`))[0].n, 0);
    assert.equal(await rating(MIA), undefined);
  });

  test("once the other side confirms, the ratings move: seeded from the stated level (or the default), once", async () => {
    const r = await call("results.confirm", PETE, { id: first });
    assert.equal(r.status, 200, said(r));
    await settled(async () => (await rating(MIA))?.games === 1, "Mia's first rating");
    await quiet();
    const mia = await rating(MIA);
    const pete = await rating(PETE);
    assert.deepEqual([mia.seed_rating, mia.seed_rd, mia.seed_level, mia.seed_source], [1700, 250, "advanced", "level"]);
    assert.deepEqual([pete.seed_rating, pete.seed_rd, pete.seed_level, pete.seed_source], [1500, 350, null, "default"]);
    assert.ok(mia.rating > 1700 && pete.rating < 1500, `${mia.rating} / ${pete.rating}`);
    assert.deepEqual([mia.games, mia.wins, pete.games, pete.losses], [1, 1, 1, 1]);
    assert.equal((await rows(`SELECT match_id FROM rating_matches`)).map((x) => x.match_id).join(), `result:1:${first}`);
    await auditClean();
  });

  test("idempotent: confirming again, refreshing and rebuilding again write nothing", async () => {
    const before = await rows(`SELECT player_id, rating, rd, volatility, games, updated_at FROM ratings ORDER BY 1`);
    assert.equal((await call("results.confirm", PETE, { id: first })).status, 200);
    for (let i = 0; i < 3; i++) {
      const r = await refresh.refreshClubRatings(database.sql, 1, OPTIONS);
      assert.deepEqual([r.ledger.added, r.ledger.reincluded, r.ledger.excluded, r.rebuilt.length], [0, 0, 0, 0]);
      const b = await job.rebuildRatings(database.sql, SPORT, "singles");
      assert.deepEqual([b.seeded, b.updated, b.reset, b.history.written, b.history.removed], [0, 0, 0, 0, 0]);
    }
    await quiet();
    assert.deepEqual(await rows(`SELECT player_id, rating, rd, volatility, games, updated_at FROM ratings ORDER BY 1`), before);
  });

  test("a later change of level never reseeds", async () => {
    await admin.query(`UPDATE player_sport_profiles SET level = 'beginner' WHERE player_id = $1 AND sport = $2`, [MIA, SPORT]);
    await job.rebuildRatings(database.sql, SPORT, "singles");
    assert.equal((await rating(MIA)).seed_rating, 1700);
    await auditClean();
  });

  test("racing refreshes and rebuilds apply a new game exactly once", async () => {
    const id = await entered(TAMA, [TAMA, P9]);
    // Confirmed straight in the database: no refresh is started by a request.
    await admin.query(`UPDATE match_results SET validated_by = 'confirmed', confirmed_by = $2, confirmed_at = now() WHERE id = $1`, [id, P9]);
    const runs = await Promise.all(Array.from({ length: 6 }, () => refresh.refreshClubRatings(database.sql, 1, OPTIONS)));
    assert.equal(runs.reduce((n, r) => n + r.ledger.added, 0), 1, "ledgered once");
    await Promise.all(Array.from({ length: 6 }, () => job.rebuildRatings(database.sql, SPORT, "singles")));
    assert.deepEqual([(await rating(TAMA)).games, (await rating(P9)).games], [1, 1]);
    assert.equal((await rows(`SELECT count(*)::int AS n FROM rating_matches WHERE excluded_at IS NULL`))[0].n, 2);
    await auditClean();
  });

  test("a result disputed after it counted is taken out and the ratings recomputed; an admin's validation brings it back", async () => {
    const counted = await rating(MIA);
    const d = await call("results.dispute", PETE, { id: first, body: { note: "wrong score" } });
    assert.equal(d.status, 200, said(d));
    await settled(async () => (await rating(MIA))?.games === 0, "Mia's rating back to her seed");
    await quiet();
    const back = await rating(MIA);
    assert.deepEqual([back.rating, back.rd, back.games, back.pending], [1700, 250, 0, null], "back to the frozen seed");
    assert.equal((await rows(`SELECT excluded_reason FROM rating_matches WHERE match_id = $1`, [`result:1:${first}`]))[0].excluded_reason, "disputed");
    await auditClean();

    const v = await call("results.resolve", ADAM, { id: first, body: { outcome: "validate" } });
    assert.equal(v.status, 200, said(v));
    await settled(async () => (await rating(MIA))?.games === 1, "Mia's rating with the game again");
    await quiet();
    assert.equal((await rating(MIA)).rating, counted.rating, "the same numbers as before: a recompute, not a delta");
    await auditClean();
  });

  test("a result voided after it counted is taken out", async () => {
    const id = await entered(P5, [P5, P6]);
    assert.equal((await call("results.confirm", P6, { id })).status, 200);
    await settled(async () => (await rating(P5))?.games === 1, "P5's rating");
    const v = await call("results.resolve", ADAM, { id, body: { outcome: "void" } });
    assert.equal(v.status, 200, said(v));
    await settled(async () => (await rating(P5))?.games === 0, "P5's rating back to the seed");
    await quiet();
    assert.equal((await rows(`SELECT excluded_reason FROM rating_matches WHERE match_id = $1`, [`result:1:${id}`]))[0].excluded_reason, "void");
    await auditClean();
  });

  test("the stored ratings are the replay of the ledger, to the last bit", async () => {
    const ledger = await job.loadLedger(database.sql, SPORT, "singles");
    const seeds = new Map(
      (await rows(`SELECT player_id, seed_rating, seed_rd, seed_volatility FROM ratings WHERE sport = $1 AND discipline = 'singles'`, [SPORT])).map((r) => [
        Number(r.player_id),
        { rating: r.seed_rating, rd: r.seed_rd, volatility: r.seed_volatility },
      ]),
    );
    const replay = replayRatings(ledger, { sport: SPORT, discipline: "singles", seeds });
    for (const [id, r] of replay.ratings) {
      const s = await rating(id);
      assert.deepEqual([s.rating, s.rd, s.volatility, s.games], [r.rating, r.rd, r.volatility, r.games], `player ${id}`);
    }
  });

  test("a week freezes into history two days after its Sunday; the open week stays pending", async () => {
    assert.equal((await rows(`SELECT count(*)::int AS n FROM rating_history`))[0].n, 0);
    assert.ok(Array.isArray((await rating(MIA)).pending));
    // The week the games were played in is the ledger's own (stage 1 fixes a game's date in the club's time zone, which
    // is a day ahead of UTC for part of every day): take it from the ledger, not from the UTC date.
    const played = (await rows(`SELECT max(played_on)::text AS d FROM rating_matches WHERE sport = $1`, [SPORT]))[0].d as string;
    const period = periodOf(played);
    const monday = new Date((period + 1) * 7 * 86_400_000 + Date.parse("1970-01-05T00:00:00Z"));
    const later = new Date(monday.getTime() + 2 * 86_400_000).toISOString().slice(0, 10);
    const b = await job.rebuildRatings(database.sql, SPORT, "singles", later);
    assert.ok(b.history.written >= 2, JSON.stringify(b));
    const h = await rows(`SELECT * FROM rating_history WHERE player_id = $1`, [MIA]);
    assert.equal(h.length, 1);
    assert.equal(h[0].before_rating, 1700);
    assert.equal(h[0].after_rating, (await rating(MIA)).rating);
    assert.equal((await rating(MIA)).pending, null);
    const again = await job.rebuildRatings(database.sql, SPORT, "singles", later);
    assert.deepEqual([again.updated, again.history.written, again.history.removed], [0, 0, 0]);

    const r = await call("ratings.history", MIA, { query: { discipline: "singles" } });
    assert.equal(r.status, 200, said(r));
    assert.equal(r.json.weeks.length, 1);
    const g = r.json.weeks[0].games[0];
    assert.deepEqual([g.result, g.opponents[0].name !== null, g.partners.length], ["win", true, 0]);
    assert.ok(!JSON.stringify(r.json).includes("clubId"), "history names no club");
    // Back to today: that week is open again, so it is pending, not history.
    await job.rebuildRatings(database.sql, SPORT, "singles");
    assert.equal((await rows(`SELECT count(*)::int AS n FROM rating_history`))[0].n, 0);
  });

  test("the board lists the club's active members who show on leaderboards; your own rating is always yours", async () => {
    const r = await call("ratings.board", OLIVIA, { query: { discipline: "singles" } });
    assert.equal(r.status, 200, said(r));
    const listed = [...r.json.ranked, ...r.json.provisional].map((e: { playerId: number }) => e.playerId).sort((a: number, b: number) => a - b);
    // Tama (7) hides from leaderboards in the seed; P5 and P6 have no game left.
    assert.deepEqual(listed, [MIA, PETE, P9].sort((a, b) => a - b));
    assert.equal((await call("ratings.player", MIA, { id: TAMA })).status, 404, "a member who hides can't be looked up");
    assert.ok(r.json.provisional.every((e: { reliability: string; rank: number }) => e.reliability === "low" && e.rank === 0));
    assert.equal(r.json.you, null, "Olivia hasn't played");

    await admin.query(`UPDATE club_members SET leaderboard_visible = FALSE WHERE tenant_id = 1 AND user_id = $1`, [PETE]);
    const hidden = await call("ratings.board", MIA, { query: { discipline: "singles" } });
    assert.ok(![...hidden.json.ranked, ...hidden.json.provisional].some((e: { playerId: number }) => e.playerId === PETE), "Pete hid from boards");
    assert.equal((await call("ratings.player", MIA, { id: PETE })).status, 404, "nor can he be looked up");
    const own = await call("ratings.board", PETE, { query: { discipline: "singles" } });
    assert.equal(own.json.you.games, 1, "but he sees his own");
    const me = await call("ratings.me", PETE);
    assert.equal(me.status, 200, said(me));
    assert.deepEqual(me.json.ratings.map((x: { discipline: string }) => x.discipline), ["singles"]);
    assert.equal((await call("ratings.player", PETE, { id: PETE })).status, 200);
    await admin.query(`UPDATE club_members SET leaderboard_visible = TRUE WHERE tenant_id = 1 AND user_id = $1`, [PETE]);

    const other = await call("ratings.player", PETE, { id: MIA });
    assert.equal(other.status, 200, said(other));
    assert.equal(other.json.ratings[0].rating, Math.round((await rating(MIA)).rating));
    assert.equal(said(await call("ratings.board", STRANGER)), '403 {"error":"not_member"}');
  });

  test("with the module off the endpoints answer 404 module_off, and a confirmed result moves nothing", async () => {
    await admin.query(`UPDATE tenant_modules SET enabled = FALSE WHERE tenant_id = 1 AND module_id = 'ratings'`);
    try {
      for (const id of ["ratings.board", "ratings.me", "ratings.history"]) assert.equal(said(await call(id, MIA)), '404 {"error":"module_off"}', id);
      const id = await entered(P10, [P10, OLIVIA]);
      assert.equal((await call("results.confirm", OLIVIA, { id })).status, 200);
      await new Promise((r) => setTimeout(r, 400));
      assert.equal((await rows(`SELECT count(*)::int AS n FROM rating_matches WHERE match_id = $1`, [`result:1:${id}`]))[0].n, 0);
    } finally {
      await admin.query(`UPDATE tenant_modules SET enabled = TRUE WHERE tenant_id = 1 AND module_id = 'ratings'`);
    }
  });

  test("doubles are rated apart from singles, each player against a virtual opponent", async () => {
    const id = await entered(MIA, [MIA, TAMA, PETE, P9], TAMA);
    assert.equal((await call("results.confirm", PETE, { id })).status, 200);
    await settled(async () => (await rating(MIA, "doubles"))?.games === 1, "Mia's doubles rating");
    await quiet();
    assert.equal((await rating(MIA)).games, 1, "singles unchanged");
    await auditClean("doubles");
    await auditClean("singles");
  });

  test("a merge moves the duplicate's games to the kept account; a game with both on it stays out", async () => {
    // Two accounts of one person (50 kept, 51 the duplicate), both members. 51 lost to Mia in singles,
    // and 50 and 51 played on opposite sides of one doubles game: after the merge, one person on both sides.
    const [KEEP, DUPE] = [50, 51];
    for (const [id, email] of [[KEEP, "keep@x.test"], [DUPE, "dupe@x.test"]] as const) {
      await admin.query(`INSERT INTO players (id, email, first_name, last_name, lang) VALUES ($1, $2, 'Kit', 'Same', 'en')`, [id, email]);
      await admin.query(`INSERT INTO club_members (tenant_id, user_id, role, status) VALUES (1, $1, 'member', 'active')`, [id]);
    }
    const single = await entered(MIA, [MIA, DUPE]);
    const double = await entered(MIA, [MIA, KEEP, PETE, DUPE], KEEP);
    await admin.query(`UPDATE match_results SET validated_by = 'confirmed' WHERE id = ANY($1::int[])`, [[single, double]]);
    await refresh.refreshClubRatings(database.sql, 1, OPTIONS);
    assert.equal((await rating(DUPE)).games, 1);
    assert.equal((await rating(DUPE, "doubles")).games, 1);

    const { runMerge } = await import("../lib/player-merge.ts");
    await admin.query("BEGIN");
    try {
      const m = await runMerge((text, params) => admin.query(text, params), "keep@x.test", "dupe@x.test");
      assert.ok(m.moved.some((x) => x.label === "rated games" && x.n === 2), JSON.stringify(m.moved));
      await admin.query("COMMIT");
    } catch (e) {
      await admin.query("ROLLBACK");
      throw e;
    }
    assert.equal(await rating(DUPE), undefined, "the duplicate's ratings went with it");
    const d = await job.rebuildRatings(database.sql, SPORT, "doubles");
    assert.equal(d.rejected, 1);
    assert.equal((await rows(`SELECT excluded_reason FROM rating_matches WHERE match_id = $1`, [`result:1:${double}`]))[0].excluded_reason, "replay:bad_players");
    await job.rebuildRatings(database.sql, SPORT, "singles");
    assert.equal((await rating(KEEP)).games, 1, "the duplicate's singles game is the kept account's now");
    assert.equal(await rating(DUPE), undefined);
    // A refresh never brings a game the replay refused back.
    await refresh.refreshClubRatings(database.sql, 1, OPTIONS);
    assert.ok((await rows(`SELECT excluded_at FROM rating_matches WHERE match_id = $1`, [`result:1:${double}`]))[0].excluded_at);
    await auditClean("singles");
    await auditClean("doubles");
  });

  test("deleting an account takes its ratings and history; opponents keep the game", async () => {
    const { forgetAccountData } = await import("../lib/account-data.ts");
    const { runAsClub } = await import("../lib/tenant-context.ts");
    const later = new Date(Date.now() + 21 * 86_400_000).toISOString().slice(0, 10);
    await job.rebuildRatings(database.sql, SPORT, "singles", later);
    assert.ok((await rows(`SELECT 1 FROM rating_history WHERE player_id = $1`, [TAMA])).length > 0);
    // A rebuild between the first pass and the account row's scrub may seed it again; the final pass takes that too.
    await forgetAccountData(database.sql, { id: TAMA, email: "player7@golden.test" }, { asClub: runAsClub, deleteFiles: async () => {} });
    await job.rebuildRatings(database.sql, SPORT, "singles", later);
    await admin.query(`UPDATE players SET deleted_at = now() WHERE id = $1`, [TAMA]);
    const r = await forgetAccountData(database.sql, { id: TAMA, email: "player7@golden.test" }, { asClub: runAsClub, final: true, deleteFiles: async () => {} });
    assert.ok((r.removed.ratings ?? 0) >= 1 && (r.removed.rating_history ?? 0) >= 1, JSON.stringify(r.removed));
    assert.equal((await rows(`SELECT count(*)::int AS n FROM ratings WHERE player_id = $1`, [TAMA]))[0].n, 0);
    assert.equal((await rows(`SELECT count(*)::int AS n FROM rating_history WHERE player_id = $1`, [TAMA]))[0].n, 0);
    assert.ok((await rows(`SELECT 1 FROM rating_matches WHERE $1 = ANY(side_a) OR $1 = ANY(side_b)`, [TAMA])).length > 0, "the ledger keeps the bare id");
    // A deleted account is never seeded again; the opponent's game still counts.
    await job.rebuildRatings(database.sql, SPORT, "singles");
    assert.equal(await rating(TAMA), undefined);
    assert.equal((await rating(P9)).games, 1);
    await auditClean();
  });
});
