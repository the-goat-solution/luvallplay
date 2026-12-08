// Open matches (build sheet item 1.6, module `polls`): the `openMatches.*`
// endpoints of the players' app API through their real route files and the real
// wrapper (lib/app-api.ts), on a real Postgres. Made-up people only (the golden
// seed): 1 Olivia (owner), 2 Adam (admin), 3 Mia, 4 Pete, 5, 6, 7 Tama (hidden
// from the leaderboard), 9, 10 (members), and 99 who is in no club.
//
// The proofs: a game with a free slot is listed and a joiner fills it; two or
// many people tapping the last slot at once never both get it (the counter
// always equals the people in the game); a GET never joins; only members see
// and join; the poster cancels, a joiner leaves; and every trigger tells the
// right people once (the Inbox's "Notifications" thread is counted).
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
import { DEFAULT_WORD_LISTS } from "@luvallplay/core/social";
import { migrate } from "../scripts/db/migrate.mjs";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `open_matches_api_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");
const APP_DIR = new URL("../app/api/v1/app", import.meta.url).pathname;
const routeFile = (e: Endpoint) => `${APP_DIR}${e.path.replace(/\{(\w+)\}/g, "[$1]")}/route.ts`;
const mine = () => Object.entries(ENDPOINTS as Record<string, Endpoint>).filter(([id]) => id.startsWith("openMatches."));

test("the open-matches endpoints are signed-in club endpoints of the polls module, each with a route file; only the taps are POSTs", () => {
  const all = mine();
  assert.deepEqual(all.map(([id]) => id).sort(), ["openMatches.cancel", "openMatches.create", "openMatches.get", "openMatches.join", "openMatches.leave", "openMatches.list"]);
  for (const [id, e] of all) {
    assert.equal(e.auth, "session", id);
    assert.equal(e.scope, "club", id);
    assert.equal(e.module, "polls", id);
    assert.ok(existsSync(routeFile(e)), `${id}: no route file at ${routeFile(e)}`);
  }
  // A link opens the game with a GET; nothing that changes the game is a GET.
  for (const [id, e] of all) assert.equal(e.method === "GET", id === "openMatches.list" || id === "openMatches.get", id);
});

describe("open matches over HTTP", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const saved = { ...process.env };
  let admin: pg.Client;
  let database: typeof import("../lib/database.ts");
  const sha = (s: string) => createHash("sha256").update(s).digest("hex");
  const [OLIVIA, ADAM, MIA, PETE, P5, P6, TAMA, P9, P10, STRANGER] = [1, 2, 3, 4, 5, 6, 7, 9, 10, 99];
  const tokens = new Map<number, string>();
  // Days from today (UTC midnight), so the games are always ahead of the clock and inside the 60-day limit.
  const TODAY = (() => {
    const d = new Date();
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  })();
  const day = (n: number, hour = 7) => new Date(TODAY + n * 86_400_000 + hour * 3_600_000).toISOString();
  const said = (r: { status: number; json: unknown }) => `${r.status} ${JSON.stringify(r.json)}`;

  type Handler = (request: Request, args: { params: Promise<Record<string, string>> }) => Promise<Response>;
  async function call(id: string, playerId: number, o: { id?: number; body?: unknown } = {}) {
    const e = (ENDPOINTS as Record<string, Endpoint>)[id];
    const mod = (await import(routeFile(e))) as Record<string, Handler>;
    const params: Record<string, string> = { club: "three-wolves", ...(e.path.includes("{id}") ? { id: String(o.id) } : {}) };
    const path = e.path.replace(/\{(\w+)\}/g, (_, k: string) => encodeURIComponent(params[k]));
    const r = await mod[e.method](
      new Request(`http://localhost/api/v1/app${path}`, {
        method: e.method,
        headers: { authorization: `Bearer ${tokens.get(playerId)}`, "content-type": "application/json" },
        ...(e.method === "GET" ? {} : { body: JSON.stringify(o.body ?? {}) }),
      }),
      { params: Promise.resolve(params) },
    );
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { status: r.status, json: (await r.json()) as Record<string, any> };
  }
  const post = async (who: number, extra: Record<string, unknown> = {}) => call("openMatches.create", who, { body: { startsAt: day(10), slots: 4, place: "Court 3", level: "intermediate", ...extra } });
  const resetLimits = () => admin.query(`DELETE FROM rate_limits`);

  /** The counter must always equal the people in the game, and never pass the slots. */
  async function assertCounters() {
    const bad = (
      await admin.query(
        `SELECT m.id, m.filled, m.slots, (SELECT count(*)::int FROM open_match_players p WHERE p.match_id = m.id) AS n FROM open_matches m
          WHERE m.filled <> (SELECT count(*) FROM open_match_players p WHERE p.match_id = m.id) OR m.filled > m.slots`,
      )
    ).rows;
    assert.deepEqual(bad, [], "filled equals the people in each game");
  }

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
    // A person with an account who is in no club.
    await admin.query(`INSERT INTO players (id, email, first_name, last_name, lang) VALUES ($1, 'stranger@example.com', 'Sam', 'Stranger', 'en')`, [STRANGER]);
    for (const id of [OLIVIA, ADAM, MIA, PETE, P5, P6, TAMA, P9, P10, STRANGER]) {
      const token = `open-matches-${process.pid}-${id}`;
      tokens.set(id, token);
      await admin.query(`INSERT INTO player_sessions (player_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 day')`, [id, sha(token)]);
    }
    process.env.POSTGRES_URL = urlFor(NAME);
    process.env.DATABASE_DRIVER = "postgres";
    process.env.RATE_LIMIT_STORE = "database";
    process.env.TENANT_SLUG = "three-wolves";
    process.env.MODULES_CACHE_MS = "0";
    for (const k of ["TENANT_SCOPE", "APP_DATABASE_URL", "VERCEL_ENV", "POLLS_PILOT_TENANTS"]) delete process.env[k];
    process.env.POLLS_AVAILABILITY = "available";
    await admin.query(`INSERT INTO tenant_modules (tenant_id, module_id, enabled) VALUES (1, 'polls', TRUE) ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = TRUE`);
    database = await import("../lib/database.ts");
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

  test("module off: every endpoint is 404 module_off", async () => {
    await admin.query(`UPDATE tenant_modules SET enabled = FALSE WHERE tenant_id = 1 AND module_id = 'polls'`);
    try {
      for (const [id, e] of mine()) assert.equal(said(await call(id, OLIVIA, { id: 1, body: e.method === "GET" ? undefined : {} })), '404 {"error":"module_off"}', id);
    } finally {
      await admin.query(`UPDATE tenant_modules SET enabled = TRUE WHERE tenant_id = 1 AND module_id = 'polls'`);
    }
  });

  test("only active members: a person in no club, and one who left, are refused everything", async () => {
    assert.equal(said(await call("openMatches.list", STRANGER)), '403 {"error":"not_member"}');
    assert.equal(said(await post(STRANGER)), '403 {"error":"not_member"}');
    await admin.query(`UPDATE club_members SET status = 'disabled' WHERE user_id = $1`, [P6]);
    try {
      assert.equal(said(await call("openMatches.list", P6)), '403 {"error":"not_member"}');
    } finally {
      await admin.query(`UPDATE club_members SET status = 'active' WHERE user_id = $1`, [P6]);
    }
  });

  test("posting: the rules refuse, the strict body refuses extras, and nothing is saved on a refusal", async () => {
    assert.equal(said(await post(ADAM, { startsAt: "2020-01-01T07:00:00Z" })), '400 {"error":"starts_in_past"}');
    assert.equal(said(await post(ADAM, { startsAt: "tomorrow" })), '400 {"error":"starts_invalid"}');
    assert.equal(said(await post(ADAM, { startsAt: new Date(Date.now() + 90 * 86_400_000).toISOString() })), '400 {"error":"starts_too_far"}');
    assert.equal(said(await post(ADAM, { note: "x".repeat(201) })), '400 {"error":"note_too_long"}');
    assert.equal((await post(ADAM, { slots: 1 })).status, 400);
    assert.equal((await post(ADAM, { surprise: true })).status, 400, "an unknown field is refused");
    assert.equal((await post(ADAM, { level: "pro" })).status, 400);
    assert.equal((await admin.query(`SELECT count(*)::int AS n FROM open_matches`)).rows[0].n, 0);
  });

  let g = 0; // the main game
  test("a free slot appears as open for the club, with who is in, and the poster is in from the start", async () => {
    const made = await post(ADAM, { slots: 2, note: "Friendly doubles" });
    assert.equal(made.status, 201, JSON.stringify(made.json));
    g = made.json.match.id;
    assert.deepEqual({ state: made.json.match.state, slots: made.json.match.slots, filled: made.json.match.filled, free: made.json.match.freeSlots }, { state: "open", slots: 2, filled: 1, free: 1 });
    assert.deepEqual({ mine: made.json.match.mine, joined: made.json.match.joined, canJoin: made.json.match.canJoin, canCancel: made.json.match.canCancel }, { mine: true, joined: true, canJoin: false, canCancel: true });
    const list = await call("openMatches.list", MIA);
    assert.equal(list.status, 200);
    const seen = list.json.matches.find((m: { id: number }) => m.id === g);
    assert.ok(seen, "Mia sees it");
    assert.deepEqual({ state: seen.state, canJoin: seen.canJoin, joined: seen.joined, mine: seen.mine, canLeave: seen.canLeave }, { state: "open", canJoin: true, joined: false, mine: false, canLeave: false });
    assert.deepEqual(seen.people, [{ name: seen.poster, you: false, poster: true }]);
    assert.equal(seen.place, "Court 3");
  });

  test("opening a game (GET) never joins it; a stranger can't see it; an unknown id is 404", async () => {
    for (let i = 0; i < 3; i++) assert.equal((await call("openMatches.get", MIA, { id: g })).status, 200);
    assert.equal((await call("openMatches.list", MIA)).status, 200);
    assert.deepEqual((await admin.query(`SELECT filled, (SELECT count(*)::int FROM open_match_players WHERE match_id = $1) AS n FROM open_matches WHERE id = $1`, [g])).rows[0], { filled: 1, n: 1 });
    assert.equal(said(await call("openMatches.get", STRANGER, { id: g })), '403 {"error":"not_member"}');
    assert.equal(said(await call("openMatches.get", MIA, { id: 99999 })), '404 {"error":"not_found"}');
  });

  test("names follow the polls rule: a hidden member is 'a player' to others, but names show to those in the game", async () => {
    assert.equal((await call("openMatches.join", TAMA, { id: g })).status, 200);
    const asMia = (await call("openMatches.get", MIA, { id: g })).json.match;
    assert.equal(asMia.state, "full");
    assert.deepEqual(asMia.people.map((p: { name: string | null }) => p.name === null), [false, true], "Tama is hidden from the leaderboard: no name for Mia");
    const asTama = (await call("openMatches.get", TAMA, { id: g })).json.match;
    assert.ok(asTama.people.every((p: { name: string | null }) => p.name), "those in the game see each other");
    const asOlivia = (await call("openMatches.get", OLIVIA, { id: g })).json.match;
    assert.ok(asOlivia.people.every((p: { name: string | null }) => p.name), "an admin sees every name");
    // Put it back: Tama leaves, the slot is free again.
    const left = await call("openMatches.leave", TAMA, { id: g });
    assert.equal(left.status, 200);
    assert.deepEqual({ state: left.json.match.state, filled: left.json.match.filled, joined: left.json.match.joined }, { state: "open", filled: 1, joined: false });
  });

  test("the last slot, tapped by six people at once, goes to exactly one; the rest are told it is full and nothing changes for them", async () => {
    await resetLimits();
    const tappers = [MIA, PETE, P5, P9, P10, OLIVIA];
    const results = await Promise.all(tappers.map((who) => call("openMatches.join", who, { id: g })));
    const won = results.filter((r) => r.status === 200);
    const lost = results.filter((r) => r.status !== 200);
    assert.equal(won.length, 1, results.map(said).join(" | "));
    assert.ok(lost.every((r) => said(r) === '409 {"error":"full"}'), lost.map(said).join(" | "));
    assert.equal(won[0].json.match.state, "full");
    assert.deepEqual((await admin.query(`SELECT filled, slots, (SELECT count(*)::int FROM open_match_players WHERE match_id = $1) AS n FROM open_matches WHERE id = $1`, [g])).rows[0], { filled: 2, slots: 2, n: 2 });
    await assertCounters();
  });

  test("a full game: joining is refused, and leaving frees the slot for the next person", async () => {
    const winner = (await admin.query(`SELECT player_id FROM open_match_players WHERE match_id = $1 AND player_id <> $2`, [g, ADAM])).rows[0].player_id as number;
    const other = [MIA, PETE, P5, P9, P10, OLIVIA].find((p) => p !== winner)!;
    assert.equal(said(await call("openMatches.join", other, { id: g })), '409 {"error":"full"}');
    assert.equal(said(await call("openMatches.join", winner, { id: g })), '409 {"error":"already_in"}');
    assert.equal((await call("openMatches.leave", winner, { id: g })).status, 200);
    assert.equal(said(await call("openMatches.leave", winner, { id: g })), '409 {"error":"not_in"}', "leaving twice changes nothing");
    assert.equal((await call("openMatches.join", other, { id: g })).status, 200, "the freed slot goes to the next tap");
    assert.equal(said(await call("openMatches.leave", ADAM, { id: g })), '409 {"error":"poster"}', "the poster cancels instead");
    await assertCounters();
  });

  test("one person tapping Join four times at once is in once", async () => {
    await resetLimits();
    const made = (await post(OLIVIA, { slots: 6 })).json.match.id as number;
    const results = await Promise.all([1, 2, 3, 4].map(() => call("openMatches.join", MIA, { id: made })));
    assert.equal(results.filter((r) => r.status === 200).length, 1, results.map(said).join(" | "));
    assert.ok(results.filter((r) => r.status !== 200).every((r) => said(r) === '409 {"error":"already_in"}'));
    assert.deepEqual((await admin.query(`SELECT filled, (SELECT count(*)::int FROM open_match_players WHERE match_id = $1) AS n FROM open_matches WHERE id = $1`, [made])).rows[0], { filled: 2, n: 2 });
    await assertCounters();
  });

  test("more people than slots at once: a 4-slot game with 3 free takes exactly three of eight", async () => {
    await resetLimits();
    const made = (await post(PETE, { slots: 4 })).json.match.id as number;
    const results = await Promise.all([OLIVIA, ADAM, MIA, P5, P9, P10, TAMA, P6].map((who) => call("openMatches.join", who, { id: made })));
    assert.equal(results.filter((r) => r.status === 200).length, 3, results.map(said).join(" | "));
    assert.ok(results.filter((r) => r.status !== 200).every((r) => said(r) === '409 {"error":"full"}'));
    assert.deepEqual((await admin.query(`SELECT filled, (SELECT count(*)::int FROM open_match_players WHERE match_id = $1) AS n FROM open_matches WHERE id = $1`, [made])).rows[0], { filled: 4, n: 4 });
    await assertCounters();
  });

  test("joins and leaves at the same time keep the counter honest", async () => {
    await resetLimits();
    const made = (await post(P9, { slots: 8 })).json.match.id as number;
    for (const who of [MIA, PETE, P5]) assert.equal((await call("openMatches.join", who, { id: made })).status, 200);
    await Promise.all([
      ...[MIA, PETE, P5].map((who) => call("openMatches.leave", who, { id: made })),
      ...[OLIVIA, ADAM, P10, TAMA].map((who) => call("openMatches.join", who, { id: made })),
    ]);
    await assertCounters();
    assert.equal((await admin.query(`SELECT filled FROM open_matches WHERE id = $1`, [made])).rows[0].filled, 5, "the poster and four who joined");
  });

  test("a person can post three open games, not a fourth; cancelling one makes room", async () => {
    await resetLimits();
    const ids: number[] = [];
    for (let i = 0; i < 3; i++) {
      const r = await post(P10, { startsAt: day(20 + i) });
      assert.equal(r.status, 201, JSON.stringify(r.json));
      ids.push(r.json.match.id);
    }
    assert.equal(said(await post(P10, { startsAt: day(25) })), '409 {"error":"too_many"}');
    assert.equal((await call("openMatches.cancel", P10, { id: ids[0] })).status, 200);
    assert.equal((await post(P10, { startsAt: day(25) })).status, 201);
  });

  test("someone blocked either way with the poster neither sees nor joins the game", async () => {
    await resetLimits();
    const made = (await post(ADAM, { startsAt: day(12) })).json.match.id as number;
    await admin.query(`INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [P6, ADAM]);
    try {
      assert.equal(said(await call("openMatches.get", P6, { id: made })), '404 {"error":"not_found"}');
      assert.ok(!(await call("openMatches.list", P6)).json.matches.some((m: { id: number }) => m.id === made));
      assert.equal(said(await call("openMatches.join", P6, { id: made })), '404 {"error":"not_found"}');
      assert.ok((await call("openMatches.list", MIA)).json.matches.some((m: { id: number }) => m.id === made), "everyone else still sees it");
    } finally {
      await admin.query(`DELETE FROM user_blocks`);
    }
  });

  test("someone suspended from Community can't post or join", async () => {
    await resetLimits();
    const open = (await post(MIA, { startsAt: day(13) })).json.match.id as number;
    await admin.query(`INSERT INTO player_suspensions (player_id, action, scope, reason_code, created_by) VALUES ($1, 'suspend', 'social', 'spam', $2)`, [P5, OLIVIA]);
    try {
      assert.equal(said(await post(P5, { startsAt: day(14) })), '403 {"error":"suspended"}');
      assert.equal(said(await call("openMatches.join", P5, { id: open })), '403 {"error":"suspended"}');
    } finally {
      await admin.query(`DELETE FROM player_suspensions`);
    }
  });

  test("a game whose time has come can't be joined, left or cancelled; it leaves the list but a link still says so", async () => {
    await resetLimits();
    const made = (await post(PETE, { startsAt: day(15) })).json.match.id as number;
    assert.equal((await call("openMatches.join", MIA, { id: made })).status, 200);
    await admin.query(`UPDATE open_matches SET starts_at = now() - interval '1 minute' WHERE id = $1`, [made]);
    assert.equal(said(await call("openMatches.join", P9, { id: made })), '409 {"error":"started"}');
    assert.equal(said(await call("openMatches.leave", MIA, { id: made })), '409 {"error":"started"}');
    assert.equal(said(await call("openMatches.cancel", PETE, { id: made })), '409 {"error":"started"}');
    assert.ok(!(await call("openMatches.list", OLIVIA)).json.matches.some((m: { id: number }) => m.id === made), "expired games leave the list");
    const link = (await call("openMatches.get", MIA, { id: made })).json.match;
    assert.deepEqual({ state: link.state, canJoin: link.canJoin, canLeave: link.canLeave }, { state: "started", canJoin: false, canLeave: false });
  });

  test("only the poster cancels; cancelling again changes nothing; a cancelled game takes no joins", async () => {
    await resetLimits();
    const made = (await post(OLIVIA, { startsAt: day(16) })).json.match.id as number;
    assert.equal((await call("openMatches.join", MIA, { id: made })).status, 200);
    assert.equal(said(await call("openMatches.cancel", MIA, { id: made })), '403 {"error":"forbidden"}');
    assert.equal(said(await call("openMatches.cancel", ADAM, { id: made })), '403 {"error":"forbidden"}', "not even another admin: it is the poster's game");
    const done = await call("openMatches.cancel", OLIVIA, { id: made });
    assert.equal(done.status, 200);
    assert.equal(done.json.match.state, "cancelled");
    assert.equal((await call("openMatches.cancel", OLIVIA, { id: made })).status, 200);
    assert.equal(said(await call("openMatches.join", P9, { id: made })), '409 {"error":"cancelled"}');
    assert.equal(said(await call("openMatches.leave", MIA, { id: made })), '409 {"error":"cancelled"}');
    assert.ok(!(await call("openMatches.list", MIA)).json.matches.some((m: { id: number }) => m.id === made));
    assert.equal((await call("openMatches.get", MIA, { id: made })).json.match.state, "cancelled");
  });

  test("what the poster writes passes the word filter, and their game's page can block them, without ever naming a hidden member", async () => {
    await resetLimits();
    // A member off the leaderboard with nothing in the Arena: nobody sees them, until they post a game.
    const HIDDEN = 98;
    await admin.query(`INSERT INTO players (id, email, first_name, last_name, lang, leaderboard_visible) VALUES ($1, 'hana@example.com', 'Hana', 'Hidden', 'en', FALSE)`, [HIDDEN]);
    await admin.query(`INSERT INTO club_members (tenant_id, user_id, role, status) VALUES (1, $1, 'member', 'active')`, [HIDDEN]);
    tokens.set(HIDDEN, `open-matches-${process.pid}-${HIDDEN}`);
    await admin.query(`INSERT INTO player_sessions (player_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 day')`, [HIDDEN, sha(tokens.get(HIDDEN)!)]);
    const block = (who: number, id: number) => call("safety.block", who, { id });
    assert.equal(said(await block(MIA, HIDDEN)), '404 {"error":"not_found"}', "nothing to block them from yet");

    assert.equal(said(await post(HIDDEN, { startsAt: day(20), note: `a ${DEFAULT_WORD_LISTS.reject[0]} game` })), '400 {"error":"not_allowed"}');
    const made = await post(HIDDEN, { startsAt: day(20), note: "Bring a spare racket" });
    assert.equal(made.status, 201, JSON.stringify(made.json));
    assert.equal(made.json.match.posterId, null, "none on your own game");
    const id = made.json.match.id as number;
    const asMia = (await call("openMatches.get", MIA, { id })).json.match;
    assert.deepEqual({ posterId: asMia.posterId, poster: asMia.poster }, { posterId: HIDDEN, poster: null });

    assert.equal(said(await block(MIA, HIDDEN)), '200 {"ok":true}');
    assert.equal(said(await call("openMatches.get", MIA, { id })), '404 {"error":"not_found"}', "the game is gone for the one who blocked");
    const mine = (await call("safety.blocks", MIA)).json.blocked.find((b: { playerId: number }) => b.playerId === HIDDEN);
    assert.equal(mine.name, null, "the list of blocks doesn't name someone off the leaderboard");
    assert.equal((await call("openMatches.get", PETE, { id })).status, 200, "everyone else still sees it");
  });

  test("every counter ends equal to the people in its game", assertCounters);
});
