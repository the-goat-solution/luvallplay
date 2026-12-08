// Availability polls (build sheet item 1.3, module `polls`): the `polls.*`
// endpoints of the players' app API through their real route files and the
// real wrapper (lib/app-api.ts), on a real Postgres. Made-up people only
// (the golden seed): 1 Olivia (owner), 2 Adam (admin), 3 Mia, 4 Pete and
// 7 Tama (members; Tama is hidden from the leaderboard).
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
const NAME = `polls_api_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");
const APP_DIR = new URL("../app/api/v1/app", import.meta.url).pathname;

const pollsEndpoints = () => Object.entries(ENDPOINTS as Record<string, Endpoint>).filter(([id]) => id.startsWith("polls."));
/** Any of the polls endpoints' answers (or an error's). */
type Answer = Partial<ResponseOf<"polls.get"> & ResponseOf<"polls.list">> & { poll: ResponseOf<"polls.get">["poll"]; polls: ResponseOf<"polls.list">["polls"]; error?: string };
const routeFile = (e: Endpoint) => `${APP_DIR}${e.path.replace(/\{(\w+)\}/g, "[$1]")}/route.ts`;

test("the polls endpoints are signed-in club endpoints of the polls module, each with a route file", () => {
  const all = pollsEndpoints();
  // The lineup endpoints (item 1.4) are tested in poll-lineup-api.test.ts.
  assert.deepEqual(all.map(([id]) => id).sort(), [
    "polls.close", "polls.create", "polls.get", "polls.lineup", "polls.lineupBuild", "polls.lineupJoin", "polls.lineupPublish", "polls.lineupWithdraw", "polls.list", "polls.vote",
  ]);
  for (const [id, e] of all) {
    assert.equal(e.auth, "session", id);
    assert.equal(e.scope, "club", id);
    assert.equal(e.module, "polls", id);
    assert.ok(existsSync(routeFile(e)), `${id}: no route file at ${routeFile(e)}`);
  }
  assert.equal((ENDPOINTS as Record<string, Endpoint>)["polls.vote"].method, "PUT", "a vote is a PUT: sent twice, it is the same");
});

describe("polls over HTTP", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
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
  const TAMA = 7;
  const tokens = new Map<number, string>();
  const day = (n: number, hour = 7) => new Date(Date.UTC(2030, 0, n, hour)).toISOString();

  type Handler = (request: Request, args: { params: Promise<Record<string, string>> }) => Promise<Response>;
  async function call(id: string, playerId: number, o: { id?: number | string; club?: string; body?: unknown; raw?: string } = {}) {
    const e = (ENDPOINTS as Record<string, Endpoint>)[id];
    const mod = (await import(routeFile(e))) as Record<string, Handler>;
    const params: Record<string, string> = { club: o.club ?? "three-wolves", ...(e.path.includes("{id}") ? { id: String(o.id ?? 1) } : {}) };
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
  const newPoll = (extra: Record<string, unknown> = {}) => ({
    title: "Which night next week?",
    options: [{ startsAt: day(12), endsAt: day(12, 9), capacity: 2 }, { startsAt: day(10) }, { startsAt: day(11) }],
    closesAt: day(9),
    ...extra,
  });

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
    for (const id of [OLIVIA, ADAM, MIA, PETE, TAMA]) {
      const token = `polls-api-${process.pid}-${id}`;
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

  test("off for the club: every endpoint answers 404 module_off, whatever is sent", async () => {
    const offs: [string, () => Promise<unknown>][] = [
      ["the deployment's pilot list", async () => (delete process.env.POLLS_AVAILABILITY, setPolls(true))],
      ["the club's own switch", async () => ((process.env.POLLS_AVAILABILITY = "available"), setPolls(false))],
    ];
    for (const [why, off] of offs) {
      await off();
      for (const [id, e] of pollsEndpoints()) {
        assert.equal(said(await call(id, OLIVIA, e.method === "GET" ? {} : { raw: "{" })), '404 {"error":"module_off"}', `${why}: ${id}`);
      }
    }
  });

  test("an admin makes a poll; members can't; a bad poll says what is wrong", async () => {
    process.env.POLLS_AVAILABILITY = "available";
    await setPolls(true);
    assert.equal(said(await call("polls.create", MIA, { body: newPoll() })), '403 {"error":"forbidden"}');
    assert.equal(said(await call("polls.create", OLIVIA, { body: newPoll({ options: [{ startsAt: day(10) }] }) })), '400 {"error":"too_few_options"}');
    assert.equal(said(await call("polls.create", OLIVIA, { body: newPoll({ options: [{ startsAt: "2020-01-01T07:00:00Z" }, { startsAt: day(10) }] }) })), '400 {"error":"option_in_past"}');
    assert.equal(said(await call("polls.create", OLIVIA, { body: newPoll({ closesAt: day(20) }) })), '400 {"error":"closes_after_options"}');
    assert.equal(said(await call("polls.create", OLIVIA, { raw: '{"title":5}' })), '400 {"error":"bad_request"}');
    assert.equal(Number((await admin.query(`SELECT count(*)::int AS n FROM polls`)).rows[0].n), 0, "nothing half made");

    const made = await call("polls.create", ADAM, { body: newPoll() });
    assert.equal(made.status, 201, said(made));
    const poll = made.json.poll;
    assert.equal(poll.title, "Which night next week?");
    assert.equal(poll.open, true);
    assert.deepEqual(poll.options.map((o: { startsAt: string; position: number }) => [o.position, o.startsAt]), [[1, day(10)], [2, day(11)], [3, day(12)]], "in time order");
    assert.equal(made.json.canManage, true);
  });

  test("members answer, change their answers and see counts; a PUT twice is the same", async () => {
    process.env.POLLS_AVAILABILITY = "available";
    await setPolls(true);
    const poll = (await call("polls.list", MIA)).json.polls[0];
    const full = (await call("polls.get", MIA, { id: poll.id })).json.poll;
    const [o10, o11, o12] = full.options.map((o: { id: number }) => o.id);

    assert.equal((await call("polls.vote", MIA, { id: poll.id, body: { votes: [{ optionId: o10, answer: "no" }, { optionId: o12, answer: "yes" }] } })).status, 200);
    // Changed her mind about the 10th.
    const first = await call("polls.vote", MIA, { id: poll.id, body: { votes: [{ optionId: o10, answer: "maybe" }] } });
    const again = await call("polls.vote", MIA, { id: poll.id, body: { votes: [{ optionId: o10, answer: "maybe" }] } });
    assert.deepEqual(again.json, first.json, "the same answer again changes nothing");
    assert.equal(Number((await admin.query(`SELECT count(*)::int AS n FROM poll_votes WHERE player_id = $1`, [MIA])).rows[0].n), 2, "one row per time");
    await call("polls.vote", PETE, { id: poll.id, body: { votes: [{ optionId: o12, answer: "yes" }, { optionId: o11, answer: "yes" }] } });
    await call("polls.vote", TAMA, { id: poll.id, body: { votes: [{ optionId: o12, answer: "yes" }] } });

    // Refusals.
    assert.equal(said(await call("polls.vote", MIA, { id: poll.id, body: { votes: [{ optionId: 999999, answer: "yes" }] } })), '400 {"error":"unknown_option"}');
    assert.equal(said(await call("polls.vote", MIA, { id: poll.id, body: { votes: [{ optionId: o10, answer: "perhaps" }] } })), '400 {"error":"bad_request"}');
    assert.equal(said(await call("polls.vote", MIA, { id: 999999, body: { votes: [{ optionId: o10, answer: "yes" }] } })), '404 {"error":"not_found"}');

    const mia = (await call("polls.get", MIA, { id: poll.id })).json.poll;
    const by = (p: typeof mia, id: number) => p.options.find((o: { id: number }) => o.id === id);
    assert.deepEqual([by(mia, o12).yes, by(mia, o12).maybe, by(mia, o12).no], [3, 0, 0]);
    assert.deepEqual([by(mia, o10).myAnswer, by(mia, o11).myAnswer, by(mia, o12).myAnswer], ["maybe", null, "yes"]);
    assert.equal(by(mia, o12).spotsLeft, -1, "3 said yes for 2 places");
    assert.deepEqual(mia.ranking, [o12, o11, o10], "overlap: most yes first");
    assert.deepEqual([by(mia, o12).best, by(mia, o12).rank], [true, 1]);
    assert.equal(mia.responders, 3);
    assert.equal(mia.answered, true);
    // Mia sees herself and Pete by name; Tama is hidden from the leaderboard, so a count only.
    assert.deepEqual(by(mia, o12).voters.yes.map((v: { id: number }) => v.id).sort(), [MIA, PETE]);
    const olivia = (await call("polls.get", OLIVIA, { id: poll.id })).json.poll;
    assert.deepEqual(by(olivia, o12).voters.yes.map((v: { id: number }) => v.id).sort(), [MIA, PETE, TAMA], "an admin sees every member");
    assert.equal((await call("polls.get", MIA, { id: poll.id })).json.canManage, false);
  });

  test("only members: someone no longer in the club is refused, and their answers stop counting", async () => {
    process.env.POLLS_AVAILABILITY = "available";
    await setPolls(true);
    const poll = (await call("polls.list", PETE)).json.polls[0];
    await admin.query(`UPDATE club_members SET status = 'disabled' WHERE user_id = $1`, [PETE]);
    try {
      assert.equal(said(await call("polls.list", PETE)), '403 {"error":"not_member"}');
      assert.equal(said(await call("polls.get", PETE, { id: poll.id })), '403 {"error":"not_member"}');
      const seen = (await call("polls.get", MIA, { id: poll.id })).json.poll;
      assert.equal(seen.responders, 2, "Pete's answers aren't counted while he isn't a member");
    } finally {
      await admin.query(`UPDATE club_members SET status = 'active' WHERE user_id = $1`, [PETE]);
    }
    // Another club's name in the path is not this deployment's club.
    assert.equal(said(await call("polls.list", MIA, { club: "five-foxes" })), '404 {"error":"club_not_found"}');
  });

  test("closing: admins only, early; then answers are refused, and closing again changes nothing", async () => {
    process.env.POLLS_AVAILABILITY = "available";
    await setPolls(true);
    const poll = (await call("polls.list", MIA)).json.polls[0];
    const option = (await call("polls.get", MIA, { id: poll.id })).json.poll.options[0].id;
    assert.equal(said(await call("polls.close", MIA, { id: poll.id })), '403 {"error":"forbidden"}');
    const closed = await call("polls.close", OLIVIA, { id: poll.id });
    assert.equal(closed.status, 200);
    assert.equal(closed.json.poll.open, false);
    const at = (await admin.query(`SELECT closed_at, closed_by FROM polls WHERE id = $1`, [poll.id])).rows[0];
    assert.equal(at.closed_by, OLIVIA);
    assert.equal(said(await call("polls.vote", MIA, { id: poll.id, body: { votes: [{ optionId: option, answer: "yes" }] } })), '409 {"error":"poll_closed"}');
    await call("polls.close", ADAM, { id: poll.id });
    const still = (await admin.query(`SELECT closed_at, closed_by FROM polls WHERE id = $1`, [poll.id])).rows[0];
    assert.deepEqual(still, at, "the first close stands");
    // A poll whose closing time has passed is closed too, without anyone closing it.
    const other = (await call("polls.create", OLIVIA, { body: newPoll({ title: "Weekend?" }) })).json.poll;
    await admin.query(`UPDATE polls SET closes_at = now() - interval '1 minute' WHERE id = $1`, [other.id]);
    assert.equal(said(await call("polls.vote", MIA, { id: other.id, body: { votes: [{ optionId: other.options[0].id, answer: "yes" }] } })), '409 {"error":"poll_closed"}');
    const list = (await call("polls.list", MIA)).json.polls;
    assert.deepEqual(list.map((p: { open: boolean }) => p.open), [false, false]);
  });

  test("the database keeps one answer per member per time, and a time from another poll can't be answered", async () => {
    const [a, b] = (await admin.query(`SELECT id FROM polls ORDER BY id`)).rows.map((r) => r.id);
    const optB = (await admin.query(`SELECT id FROM poll_options WHERE poll_id = $1 LIMIT 1`, [b])).rows[0].id;
    await assert.rejects(admin.query(`INSERT INTO poll_votes (tenant_id, poll_id, option_id, player_id, answer) VALUES (1, $1, $2, $3, 'yes')`, [a, optB, MIA]), /poll_votes_option_in_poll_fkey/);
    const optA = (await admin.query(`SELECT id FROM poll_options WHERE poll_id = $1 LIMIT 1`, [a])).rows[0].id;
    await assert.rejects(admin.query(`INSERT INTO poll_votes (tenant_id, poll_id, option_id, player_id, answer) VALUES (1, $1, $2, $3, 'no')`, [a, optA, MIA]), /poll_votes_pkey/);
    await assert.rejects(admin.query(`INSERT INTO poll_options (tenant_id, poll_id, position, starts_at) VALUES (1, $1, 5, now() + interval '1 day')`, [a]), /poll_options_position_check/);
  });
});
