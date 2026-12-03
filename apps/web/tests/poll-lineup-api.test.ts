// Lineups with a waiting list (build sheet item 1.4, module `polls`): the
// `polls.lineup*` endpoints of the players' app API through their real route
// files and the real wrapper (lib/app-api.ts), on a real Postgres. Made-up
// people only (the golden seed): 1 Olivia (owner), 2 Adam (admin), members
// 3 Mia, 4 Pete, 5, 6, 7 (hidden from the leaderboard), 9 and 10.
//
// The exit test of item 1.4: an over-subscribed poll produces a lineup plus
// an ordered waiting list.
//
// Needs Postgres (DATA_GUARD_TEST_URL's server). CI sets
// DATA_GUARD_REQUIRE_DB=1, so it can't be skipped silently.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { existsSync } from "node:fs";
import { createHash } from "node:crypto";
import pg from "pg";
import { ENDPOINTS, type Endpoint, type ResponseOf } from "@luvallplay/api/contract";
import { migrate } from "../scripts/db/migrate.mjs";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `poll_lineup_api_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");
const APP_DIR = new URL("../app/api/v1/app", import.meta.url).pathname;

const lineupEndpoints = () => Object.entries(ENDPOINTS as Record<string, Endpoint>).filter(([id]) => id.startsWith("polls.lineup"));
type Answer = Partial<ResponseOf<"polls.lineup">> & { lineup: NonNullable<ResponseOf<"polls.lineup">["lineup"]>; poll: ResponseOf<"polls.get">["poll"]; error?: string };
const routeFile = (e: Endpoint) => `${APP_DIR}${e.path.replace(/\{(\w+)\}/g, "[$1]")}/route.ts`;

test("the lineup endpoints are signed-in club endpoints of the polls module, each with a route file", () => {
  const all = lineupEndpoints();
  assert.deepEqual(all.map(([id]) => id).sort(), ["polls.lineup", "polls.lineupBuild", "polls.lineupJoin", "polls.lineupPublish", "polls.lineupWithdraw"]);
  for (const [id, e] of all) {
    assert.equal(e.auth, "session", id);
    assert.equal(e.scope, "club", id);
    assert.equal(e.module, "polls", id);
    assert.ok(existsSync(routeFile(e)), `${id}: no route file at ${routeFile(e)}`);
  }
  assert.equal((ENDPOINTS as Record<string, Endpoint>)["polls.lineupBuild"].method, "PUT", "building is a PUT: sent twice, it is the same");
});

describe("lineups over HTTP", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const saved = { ...process.env };
  let admin: pg.Client;
  let database: typeof import("../lib/database.ts");
  const sha = (s: string) => createHash("sha256").update(s).digest("hex");
  const OLIVIA = 1;
  const ADAM = 2;
  const MIA = 3;
  const PETE = 4;
  const P5 = 5;
  const P6 = 6;
  const HIDDEN = 7;
  const P9 = 9;
  const P10 = 10;
  const PEOPLE = [OLIVIA, ADAM, MIA, PETE, P5, P6, HIDDEN, P9, P10];
  const tokens = new Map<number, string>();
  const day = (n: number, hour = 7) => new Date(Date.UTC(2030, 0, n, hour)).toISOString();
  let pollId = 0;
  let o10 = 0;
  let o11 = 0;

  type Handler = (request: Request, args: { params: Promise<Record<string, string>> }) => Promise<Response>;
  async function call(id: string, playerId: number, o: { id?: number | string; body?: unknown; raw?: string } = {}) {
    const e = (ENDPOINTS as Record<string, Endpoint>)[id];
    const mod = (await import(routeFile(e))) as Record<string, Handler>;
    const params: Record<string, string> = { club: "three-wolves", ...(e.path.includes("{id}") ? { id: String(o.id ?? pollId) } : {}) };
    const path = e.path.replace(/\{(\w+)\}/g, (_, k: string) => encodeURIComponent(params[k]));
    const body = o.raw !== undefined ? o.raw : o.body !== undefined ? JSON.stringify(o.body) : e.method === "GET" ? undefined : "{}";
    const r = await mod[e.method](
      new Request(`http://localhost/api/v1/app${path}`, {
        method: e.method,
        headers: { authorization: `Bearer ${tokens.get(playerId)}`, "content-type": "application/json" },
        ...(e.method === "GET" ? {} : { body }),
      }),
      { params: Promise.resolve(params) },
    );
    return { status: r.status, json: (await r.json()) as Answer };
  }
  const said = (r: { status: number; json: unknown }) => `${r.status} ${JSON.stringify(r.json)}`;
  const setPolls = async (on: boolean) => {
    await admin.query(`DELETE FROM rate_limits`);
    await admin.query(`INSERT INTO tenant_modules (tenant_id, module_id, enabled) VALUES (1, 'polls', $1) ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = $1`, [on]);
  };
  const on = async () => {
    process.env.POLLS_AVAILABILITY = "available";
    await setPolls(true);
  };
  const ids = (xs: { id: number }[]) => xs.map((x) => x.id);
  const courts = (l: Answer["lineup"]) => l.courtList.map((c) => ids(c.players));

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
    for (const id of PEOPLE) {
      const token = `poll-lineup-api-${process.pid}-${id}`;
      tokens.set(id, token);
      await admin.query(`INSERT INTO player_sessions (player_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 day')`, [id, sha(token)]);
    }
    process.env.POSTGRES_URL = urlFor(NAME);
    process.env.DATABASE_DRIVER = "postgres";
    process.env.RATE_LIMIT_STORE = "database";
    process.env.TENANT_SLUG = "three-wolves";
    process.env.MODULES_CACHE_MS = "0";
    for (const k of ["TENANT_SCOPE", "APP_DATABASE_URL", "VERCEL_ENV", "POLLS_PILOT_TENANTS", "POLLS_AVAILABILITY"]) delete process.env[k];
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

  test("off for the club: every lineup endpoint answers 404 module_off", async () => {
    for (const off of [async () => (delete process.env.POLLS_AVAILABILITY, setPolls(true)), async () => ((process.env.POLLS_AVAILABILITY = "available"), setPolls(false))]) {
      await off();
      for (const [id, e] of lineupEndpoints()) {
        assert.equal(said(await call(id, OLIVIA, e.method === "GET" ? { id: 1 } : { id: 1, raw: "{" })), '404 {"error":"module_off"}', id);
      }
    }
  });

  test("an over-subscribed poll: the admin builds a lineup plus an ordered waiting list", async () => {
    await on();
    const made = await call("polls.create", ADAM, { body: { title: "Thursday night", options: [{ startsAt: day(10), endsAt: day(10, 9) }, { startsAt: day(11) }] } });
    assert.equal(made.status, 201, said(made));
    pollId = made.json.poll.id;
    [o10, o11] = made.json.poll.options.map((o) => o.id);
    // Seven answers for the 10th: five yes, one maybe, one no.
    const answers: [number, "yes" | "maybe" | "no"][] = [[MIA, "yes"], [PETE, "yes"], [P5, "maybe"], [P6, "yes"], [HIDDEN, "yes"], [P9, "no"], [P10, "yes"]];
    for (const [who, answer] of answers) {
      const r = await call("polls.vote", who, { body: { votes: [{ optionId: o10, answer }] } });
      assert.equal(r.status, 200, said(r));
    }
    // When each last changed their answer (first come, first served); the maybe was the very first.
    const minutesAgo: Record<number, number> = { [P5]: 90, [MIA]: 60, [PETE]: 50, [P6]: 40, [HIDDEN]: 30, [P10]: 20, [P9]: 10 };
    for (const [who, m] of Object.entries(minutesAgo)) await admin.query(`UPDATE poll_votes SET updated_at = now() - ($2 || ' minutes')::interval WHERE player_id = $1`, [who, String(m)]);

    // Not while the poll is open; not a member; not a bad setup or another poll's time.
    assert.equal(said(await call("polls.lineupBuild", ADAM, { body: { optionId: o10, courts: 1, perCourt: 2 } })), '409 {"error":"poll_open"}');
    await call("polls.close", OLIVIA);
    assert.equal(said(await call("polls.lineupBuild", MIA, { body: { optionId: o10, courts: 1, perCourt: 2 } })), '403 {"error":"forbidden"}');
    assert.equal(said(await call("polls.lineupBuild", ADAM, { body: { optionId: o10, courts: 0, perCourt: 2 } })), '400 {"error":"courts_invalid"}');
    assert.equal(said(await call("polls.lineupBuild", ADAM, { body: { optionId: o10, courts: 1, perCourt: 9 } })), '400 {"error":"per_court_invalid"}');
    assert.equal(said(await call("polls.lineupBuild", ADAM, { body: { optionId: 999999, courts: 1, perCourt: 2 } })), '400 {"error":"unknown_option"}');
    assert.equal(said(await call("polls.lineupBuild", ADAM, { id: 999999, body: { optionId: o10, courts: 1, perCourt: 2 } })), '404 {"error":"not_found"}');
    assert.equal(said(await call("polls.lineupBuild", ADAM, { raw: '{"optionId":"x"}' })), '400 {"error":"bad_request"}');
    assert.equal(Number((await admin.query(`SELECT count(*)::int AS n FROM poll_lineups`)).rows[0].n), 0, "nothing half made");

    // One court of two: the first two yes play; the other yes wait by time, then the maybe.
    const built = await call("polls.lineupBuild", ADAM, { body: { optionId: o10, courts: 1, perCourt: 2 } });
    assert.equal(built.status, 200, said(built));
    const l = built.json.lineup;
    assert.equal(l.published, false);
    assert.deepEqual([l.optionId, l.courts, l.perCourt, l.capacity, l.openSpots], [o10, 1, 2, 2, 0]);
    assert.deepEqual(courts(l), [[MIA, PETE]]);
    assert.deepEqual(l.waiting.map((e) => [e.id, e.waitPosition, e.source]), [[P6, 1, "yes"], [HIDDEN, 2, "yes"], [P10, 3, "yes"], [P5, 4, "maybe"]]);
    assert.equal(l.waiting.some((e) => e.id === P9), false, "who said no isn't on it");
    assert.ok(l.waiting.every((e) => e.name !== null), "an admin sees every name");

    // Built again with two courts (a PUT: the same again is the same).
    const two = (await call("polls.lineupBuild", ADAM, { body: { optionId: o10, courts: 2, perCourt: 2 } })).json.lineup;
    assert.deepEqual(courts(two), [[MIA, PETE], [P6, HIDDEN]]);
    assert.deepEqual(ids(two.waiting), [P10, P5]);
    const again = (await call("polls.lineupBuild", ADAM, { body: { optionId: o10, courts: 2, perCourt: 2 } })).json.lineup;
    assert.deepEqual([courts(again), ids(again.waiting)], [courts(two), ids(two.waiting)]);
    // Another time: only Mia and Pete answered nothing there, so nobody plays.
    const other = (await call("polls.lineupBuild", ADAM, { body: { optionId: o11, courts: 1, perCourt: 2 } })).json.lineup;
    assert.deepEqual([other.optionId, courts(other), other.waiting], [o11, [[]], []]);
    const back = (await call("polls.lineupBuild", ADAM, { body: { optionId: o10, courts: 1, perCourt: 2 } })).json.lineup;
    assert.deepEqual([courts(back), ids(back.waiting)], [[[MIA, PETE]], [P6, HIDDEN, P10, P5]]);
    assert.equal(Number((await admin.query(`SELECT count(*)::int AS n FROM poll_lineups`)).rows[0].n), 1, "one lineup per poll");
  });

  test("a draft is the admins'; publishing shows it to members, once", async () => {
    await on();
    assert.deepEqual((await call("polls.lineup", MIA)).json, { lineup: null, canManage: false, promoted: null });
    assert.equal(said(await call("polls.lineupJoin", P9)), '404 {"error":"no_lineup"}');
    assert.equal(said(await call("polls.lineupWithdraw", MIA, { body: { playerId: MIA } })), '404 {"error":"no_lineup"}');
    assert.equal(said(await call("polls.lineupPublish", MIA)), '403 {"error":"forbidden"}');

    const pub = await call("polls.lineupPublish", OLIVIA);
    assert.equal(pub.status, 200, said(pub));
    assert.equal(pub.json.lineup.published, true);
    const first = (await admin.query(`SELECT published_at, published_by FROM poll_lineups`)).rows[0];
    assert.equal(first.published_by, OLIVIA);
    await call("polls.lineupPublish", ADAM);
    assert.deepEqual((await admin.query(`SELECT published_at, published_by FROM poll_lineups`)).rows[0], first, "the first publish stands");
    assert.equal(said(await call("polls.lineupBuild", ADAM, { body: { optionId: o10, courts: 2, perCourt: 2 } })), '409 {"error":"published"}');

    const mia = (await call("polls.lineup", MIA)).json;
    assert.equal(mia.canManage, false);
    assert.deepEqual(mia.lineup.mine, { status: "playing", court: 1, waitPosition: null });
    assert.deepEqual([mia.lineup.canJoin, mia.lineup.canLeave], [false, true]);
    // Mia sees herself and Pete; the member hidden from the leaderboard is a place without a name.
    assert.equal(mia.lineup.courtList[0].players.find((e) => e.id === MIA)?.me, true);
    assert.ok(mia.lineup.courtList[0].players.every((e) => e.name !== null));
    assert.equal(mia.lineup.waiting.find((e) => e.id === HIDDEN)?.name, null);
    assert.deepEqual(mia.lineup.withdrawn, []);
    const p9 = (await call("polls.lineup", P9)).json.lineup;
    assert.deepEqual([p9.mine, p9.canJoin, p9.canLeave], [null, true, false]);
  });

  test("a spot frees: the first person waiting takes it; late joiners go to the back", async () => {
    await on();
    assert.equal(said(await call("polls.lineupWithdraw", MIA, { body: { playerId: PETE } })), '403 {"error":"forbidden"}', "a member takes only themselves off");
    const left = await call("polls.lineupWithdraw", MIA, { body: { playerId: MIA } });
    assert.equal(left.status, 200, said(left));
    assert.equal(left.json.promoted, P6);
    assert.deepEqual(courts(left.json.lineup), [[PETE, P6]]);
    assert.deepEqual(left.json.lineup.waiting.map((e) => [e.id, e.waitPosition]), [[HIDDEN, 1], [P10, 2], [P5, 3]]);
    assert.deepEqual(left.json.lineup.mine, { status: "withdrawn", court: null, waitPosition: null });
    const row = (await admin.query(`SELECT status, court, promoted_at FROM poll_lineup_entries WHERE player_id = $1`, [P6])).rows[0];
    assert.deepEqual([row.status, row.court, row.promoted_at !== null], ["playing", 1, true], "promoted_at is the data for item 1.7's notification");
    assert.equal(said(await call("polls.lineupWithdraw", MIA, { body: { playerId: MIA } })), '409 {"error":"already_out"}');
    assert.equal(said(await call("polls.lineupWithdraw", OLIVIA, { body: { playerId: 24 } })), '404 {"error":"not_in_lineup"}');

    // Mia changes her mind: to the back of the list, as a late joiner; then the member who said no.
    const back = await call("polls.lineupJoin", MIA);
    assert.equal(back.status, 200, said(back));
    assert.deepEqual(back.json.lineup.mine, { status: "waiting", court: null, waitPosition: 4 });
    assert.equal(said(await call("polls.lineupJoin", MIA)), '409 {"error":"already_in"}');
    const late = (await call("polls.lineupJoin", P9)).json.lineup;
    assert.deepEqual(late.waiting.map((e) => [e.id, e.waitPosition, e.source]), [[HIDDEN, 1, "yes"], [P10, 2, "yes"], [P5, 3, "maybe"], [MIA, 4, "late"], [P9, 5, "late"]]);

    // An admin takes someone waiting off: nobody is promoted, the rest move up.
    const off = await call("polls.lineupWithdraw", ADAM, { body: { playerId: P10 } });
    assert.equal(off.json.promoted, null);
    assert.deepEqual(off.json.lineup.waiting.map((e) => [e.id, e.waitPosition]), [[HIDDEN, 1], [P5, 2], [MIA, 3], [P9, 4]]);
    assert.deepEqual(ids(off.json.lineup.withdrawn), [P10], "an admin sees who left");

    // Someone who is no longer in the club can't join.
    await admin.query(`UPDATE club_members SET status = 'disabled' WHERE user_id = $1`, [P10]);
    try {
      assert.equal(said(await call("polls.lineupJoin", P10)), '403 {"error":"not_member"}');
    } finally {
      await admin.query(`UPDATE club_members SET status = 'active' WHERE user_id = $1`, [P10]);
    }
  });

  test("two changes at once: both land, one after the other, and the list stays in order", async () => {
    await on();
    const [a, b] = await Promise.all([call("polls.lineupWithdraw", PETE, { body: { playerId: PETE } }), call("polls.lineupWithdraw", P6, { body: { playerId: P6 } })]);
    assert.equal(a.status, 200, said(a));
    assert.equal(b.status, 200, said(b));
    const now = (await call("polls.lineup", OLIVIA)).json.lineup;
    assert.deepEqual(courts(now).map((c) => [...c].sort((x, y) => x - y)), [[P5, HIDDEN]], "the first two waiting took both spots");
    assert.deepEqual(now.waiting.map((e) => [e.id, e.waitPosition]), [[MIA, 1], [P9, 2]]);
    const rows = (await admin.query(`SELECT status, court, wait_position FROM poll_lineup_entries ORDER BY player_id`)).rows;
    assert.equal(rows.filter((r) => r.status === "playing").length, 2);
  });

  test("once its time has begun, nobody joins or leaves", async () => {
    await on();
    await admin.query(`UPDATE poll_options SET starts_at = now() - interval '1 minute', ends_at = NULL WHERE id = $1`, [o10]);
    assert.equal(said(await call("polls.lineupWithdraw", MIA, { body: { playerId: MIA } })), '409 {"error":"started"}');
    assert.equal(said(await call("polls.lineupJoin", P10)), '409 {"error":"started"}');
    const seen = (await call("polls.lineup", MIA)).json.lineup;
    assert.deepEqual([seen.started, seen.canJoin, seen.canLeave], [true, false, false]);
  });

  test("the database keeps one lineup per poll, a court only while playing and a place only while waiting", async () => {
    const lineupId = (await admin.query(`SELECT id FROM poll_lineups`)).rows[0].id;
    await assert.rejects(
      admin.query(`INSERT INTO poll_lineups (tenant_id, poll_id, option_id, courts, per_court, created_by) VALUES (1, $1, $2, 1, 2, $3)`, [pollId, o11, ADAM]),
      /poll_lineups_one_per_poll/,
    );
    await assert.rejects(
      admin.query(`INSERT INTO poll_lineup_entries (tenant_id, lineup_id, player_id, status, source, joined_at) VALUES (1, $1, 24, 'playing', 'late', now())`, [lineupId]),
      /poll_lineup_entries_playing_check/,
    );
    await assert.rejects(
      admin.query(`INSERT INTO poll_lineup_entries (tenant_id, lineup_id, player_id, status, court, source, joined_at) VALUES (1, $1, 24, 'waiting', 1, 'late', now())`, [lineupId]),
      /poll_lineup_entries_(playing|waiting)_check/,
    );
    await assert.rejects(admin.query(`UPDATE poll_lineups SET courts = 21`), /poll_lineups_courts_check/);
  });
});
