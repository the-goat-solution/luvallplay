// Groups with three privacy levels (build sheet item 1.2; group = club): the
// `clubs.join*` endpoints of the players' app API through their real route
// files and the real wrapper (lib/app-api.ts), on a real Postgres, plus the
// members-only guard, the club list, the directory, a new account's
// membership and the notices. Made-up people only (the golden seed): 1
// Olivia (owner, platform admin), 2 Adam (admin), 3 Mia (member); new
// accounts 901+ are nobody's members until they join.
//
// Needs Postgres (DATA_GUARD_TEST_URL's server). CI sets
// DATA_GUARD_REQUIRE_DB=1, so it can't be skipped silently.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { existsSync } from "node:fs";
import { createHash } from "node:crypto";
import pg from "pg";
import { ENDPOINTS, type Endpoint } from "@luvallplay/api/contract";
import { migrate } from "../scripts/db/migrate.mjs";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `club_join_api_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");
const APP_DIR = new URL("../app/api/v1/app", import.meta.url).pathname;

const JOIN_IDS = ["clubs.join", "clubs.joinDecide", "clubs.joinRequests", "clubs.joinSettings", "clubs.joinState", "clubs.joinWithdraw"];
const routeFile = (e: Endpoint) => `${APP_DIR}${e.path.replace(/\{(\w+)\}/g, "[$1]")}/route.ts`;

test("the joining endpoints are signed-in club endpoints, each with a route file", () => {
  const all = Object.entries(ENDPOINTS as Record<string, Endpoint>).filter(([id]) => id.startsWith("clubs.join"));
  assert.deepEqual(all.map(([id]) => id).sort(), JOIN_IDS);
  for (const [id, e] of all) {
    assert.equal(e.auth, "session", id);
    assert.equal(e.scope, "club", id);
    assert.equal(e.module, undefined, `${id}: joining is part of every club, not a module`);
    assert.ok(existsSync(routeFile(e)), `${id}: no route file at ${routeFile(e)}`);
  }
});

type Json = Record<string, unknown> & { error?: string; action?: string; privacy?: string; invitePath?: string; requests?: { id: number; name: string; message: string | null }[] };

describe("joining over HTTP", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const saved = { ...process.env };
  let admin: pg.Client;
  let database: typeof import("../lib/database.ts");
  let guard: typeof import("../lib/club-join/guard.ts");
  const sha = (s: string) => createHash("sha256").update(s).digest("hex");
  const OLIVIA = 1;
  const ADAM = 2;
  const MIA = 3;
  const tokens = new Map<number, string>();
  let nextId = 900;

  type Handler = (request: Request, args: { params: Promise<Record<string, string>> }) => Promise<Response>;
  async function call(id: string, playerId: number, o: { id?: number; body?: unknown; query?: string } = {}) {
    const e = (ENDPOINTS as Record<string, Endpoint>)[id];
    const mod = (await import(routeFile(e))) as Record<string, Handler>;
    const params: Record<string, string> = { club: "three-wolves", ...(e.path.includes("{id}") ? { id: String(o.id ?? 1) } : {}) };
    const path = e.path.replace(/\{(\w+)\}/g, (_, k: string) => encodeURIComponent(params[k]));
    const hasBody = e.method !== "GET" && e.method !== "DELETE";
    const r = await mod[e.method](
      new Request(`http://localhost/api/v1/app${path}${o.query ?? ""}`, {
        method: e.method,
        headers: { authorization: `Bearer ${tokens.get(playerId)}`, "content-type": "application/json" },
        ...(hasBody ? { body: JSON.stringify(o.body ?? {}) } : {}),
      }),
      { params: Promise.resolve(params) },
    );
    return { status: r.status, json: (await r.json()) as Json };
  }
  const said = (r: { status: number; json: Json }) => `${r.status} ${r.json.error ?? r.json.action ?? ""}`;
  async function signIn(id: number) {
    const token = `club-join-${process.pid}-${id}`;
    tokens.set(id, token);
    await admin.query(`INSERT INTO player_sessions (player_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 day')`, [id, sha(token)]);
  }
  /** A new account with no place in any club. */
  async function newPerson(first: string): Promise<number> {
    const id = ++nextId;
    await admin.query(`INSERT INTO players (id, email, first_name, last_name, created_via) VALUES ($1, $2, $3, 'Golden', 'signup')`, [id, `join${id}@golden.test`, first]);
    await signIn(id);
    return id;
  }
  const setLevel = async (privacy: string) => {
    await admin.query(`DELETE FROM rate_limits`);
    const r = await call("clubs.joinSettings", ADAM, { body: { privacy } });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    return r.json;
  };
  const codeOf = (invitePath: string | undefined) => new URL(`http://x${invitePath}`).searchParams.get("invite");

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
    for (const id of [OLIVIA, ADAM, MIA]) await signIn(id);
    process.env.POSTGRES_URL = urlFor(NAME);
    process.env.DATABASE_DRIVER = "postgres";
    process.env.RATE_LIMIT_STORE = "database";
    process.env.TENANT_SLUG = "three-wolves";
    process.env.MODULES_CACHE_MS = "0";
    for (const k of ["TENANT_SCOPE", "APP_DATABASE_URL", "VERCEL_ENV"]) delete process.env[k];
    database = await import("../lib/database.ts");
    guard = await import("../lib/club-join/guard.ts");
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

  test("every club is public until changed: today's behaviour, nothing new is read or refused", async () => {
    assert.equal((await admin.query(`SELECT privacy, invite_code FROM tenants WHERE slug = 'three-wolves'`)).rows[0].privacy, "public");
    assert.equal(said(await call("clubs.joinState", MIA)), "200 member");
    // Someone with no row still uses the club's endpoints, and the club is in their list, as before.
    const nia = await newPerson("Nia");
    assert.equal((await call("me.home", nia)).status, 200);
    const list = await call("clubs.list", nia);
    assert.ok((list.json.clubs as { slug: string }[]).some((c) => c.slug === "three-wolves"));
    // They can join with one tap, and are then a member.
    assert.equal(said(await call("clubs.joinState", nia)), "200 join");
    assert.equal(said(await call("clubs.join", nia)), "200 member");
    assert.equal((await admin.query(`SELECT status, role FROM club_members WHERE tenant_id = 1 AND user_id = $1`, [nia])).rows[0]?.status, "active");
    // Asking is only for a request club.
    const ana = await newPerson("Ana");
    assert.equal((await call("clubs.join", ana, { body: { message: "hi" } })).json.action, "member", "on a public club, join is join");
  });

  test("only owners and admins see the requests and set the level; the server says so", async () => {
    for (const id of ["clubs.joinRequests", "clubs.joinSettings", "clubs.joinDecide"]) {
      const r = await call(id, MIA, { body: id === "clubs.joinDecide" ? { decision: "approve" } : { privacy: "private" } });
      assert.equal(said(r), "403 forbidden", id);
    }
    assert.equal((await admin.query(`SELECT privacy FROM tenants WHERE id = 1`)).rows[0].privacy, "public");
    const view = await call("clubs.joinRequests", ADAM);
    assert.deepEqual([view.status, view.json.privacy, view.json.invitePath, view.json.requests], [200, "public", "/c/three-wolves", []]);
    assert.equal((await call("clubs.joinState", ADAM)).json.canManage, true);
    assert.equal((await call("clubs.joinState", MIA)).json.canManage, false);
  });

  test("request to join: ask once, withdraw, ask again; an admin approves; the person is in", async () => {
    const set = await setLevel("request");
    assert.equal(set.privacy, "request");
    assert.match(String(codeOf(set.invitePath)), /^[A-Za-z0-9_-]{22}$/, "a request club gets an invite link with a code");

    const kai = await newPerson("Kai");
    assert.equal(said(await call("clubs.joinState", kai)), "200 request");
    // Not a member: the club's own endpoints are closed, the joining ones open.
    assert.equal(said(await call("me.home", kai)), "403 not_member");
    const list = await call("clubs.list", kai);
    assert.equal((list.json.clubs as { slug: string }[]).some((c) => c.slug === "three-wolves"), false, "not in their club list");
    // A note over 300 characters is refused; joining straight away is not offered.
    assert.equal(said(await call("clubs.join", kai, { body: { message: "x".repeat(301) } })), "400 message_too_long");

    const asked = await call("clubs.join", kai, { body: { message: "  I play on   Wednesdays " } });
    assert.equal(said(asked), "200 pending");
    assert.deepEqual((asked.json.request as { message: string }).message, "I play on Wednesdays");
    assert.equal(said(await call("clubs.join", kai, { body: {} })), "409 already_pending");
    assert.equal(said(await call("clubs.joinWithdraw", kai)), "200 request");
    assert.equal(said(await call("clubs.joinWithdraw", kai)), "404 no_request");
    assert.equal((await admin.query(`SELECT count(*)::int AS n FROM club_join_requests WHERE player_id = $1`, [kai])).rows[0].n, 0, "withdrawn: nothing kept");
    assert.equal(said(await call("clubs.join", kai, { body: {} })), "200 pending");

    const view = await call("clubs.joinRequests", ADAM);
    assert.equal(view.json.requests?.length, 1);
    const req = view.json.requests![0];
    assert.equal(req.name, "Kai G.", "the display name, never an email");
    assert.equal(req.message, null);

    const ok = await call("clubs.joinDecide", ADAM, { id: req.id, body: { decision: "approve" } });
    assert.deepEqual([ok.status, ok.json.requests], [200, []]);
    assert.equal(said(await call("clubs.joinDecide", OLIVIA, { id: req.id, body: { decision: "decline" } })), "409 decided");
    assert.equal(said(await call("clubs.joinDecide", ADAM, { id: 999999, body: { decision: "approve" } })), "404 not_found");
    const row = (await admin.query(`SELECT status, decided_by FROM club_join_requests WHERE id = $1`, [req.id])).rows[0];
    assert.deepEqual([row.status, row.decided_by], ["approved", ADAM]);
    assert.equal(said(await call("clubs.joinState", kai)), "200 member");
    assert.equal((await call("me.home", kai)).status, 200, "a member now");
  });

  test("a declined person waits a week; the switched-off and the suspended can't ask", async () => {
    const lea = await newPerson("Lea");
    assert.equal(said(await call("clubs.join", lea, { body: {} })), "200 pending");
    const id = (await call("clubs.joinRequests", ADAM)).json.requests!.find((r) => r.name.startsWith("Lea"))!.id;
    assert.equal((await call("clubs.joinDecide", ADAM, { id, body: { decision: "decline" } })).status, 200);
    assert.equal(said(await call("clubs.joinState", lea)), "200 request");
    assert.equal(said(await call("clubs.join", lea, { body: {} })), "429 too_soon");
    assert.equal(said(await call("me.home", lea)), "403 not_member");

    const max = await newPerson("Max");
    await admin.query(`INSERT INTO club_members (tenant_id, user_id, role, status) VALUES (1, $1, 'member', 'disabled')`, [max]);
    assert.equal(said(await call("clubs.joinState", max)), "200 blocked");
    assert.equal(said(await call("clubs.join", max, { body: {} })), "403 blocked");

    const sue = await newPerson("Sue");
    assert.equal(said(await call("clubs.join", sue, { body: {} })), "200 pending");
    await admin.query(`INSERT INTO player_suspensions (player_id, scope, reason_code) VALUES ($1, 'all', 'spam')`, [sue]);
    assert.equal(said(await call("clubs.join", sue, { body: {} })), "403 blocked");
    assert.equal((await call("clubs.joinRequests", ADAM)).json.requests!.some((r) => r.name.startsWith("Sue")), false, "a suspended person's request isn't listed");
    const sueReq = (await admin.query(`SELECT id FROM club_join_requests WHERE player_id = $1`, [sue])).rows[0].id;
    assert.equal(said(await call("clubs.joinDecide", ADAM, { id: sueReq, body: { decision: "approve" } })), "404 not_found");
  });

  test("private: never listed, never shown; only the invite link lets someone in, and a new link retires the old", async () => {
    await admin.query(`UPDATE tenants SET theme = jsonb_set(theme, '{directory}', '{"listed": true, "city": "Auckland"}') WHERE id = 1`);
    const listed = async (who: number) => ((await call("clubs.directory", who)).json.clubs as { slug: string }[]).map((c) => c.slug);
    assert.ok((await listed(MIA)).includes("three-wolves"), "a request club is listed when it opted in");
    const set = await setLevel("private");
    const code = codeOf(set.invitePath);
    assert.match(String(code), /^[A-Za-z0-9_-]{22}$/, "the code made for the request level stays");
    assert.equal((await listed(MIA)).includes("three-wolves"), false, "a private club is never listed");

    const ivy = await newPerson("Ivy");
    assert.equal(said(await call("clubs.joinState", ivy)), "200 invite_only");
    assert.equal(said(await call("clubs.join", ivy, { body: { message: "please" } })), "403 invite_only");
    assert.equal(said(await call("clubs.join", ivy, { body: { invite: "x".repeat(22) } })), "403 invite_only", "a wrong code");
    assert.equal(said(await call("me.home", ivy)), "403 not_member");
    assert.equal(said(await call("clubs.joinState", ivy, { query: `?invite=${code}` })), "200 join");
    assert.equal(said(await call("clubs.join", ivy, { body: { invite: code } })), "200 member");
    assert.equal((await call("me.home", ivy)).status, 200);

    await admin.query(`DELETE FROM rate_limits`);
    const fresh = await call("clubs.joinSettings", OLIVIA, { body: { newInviteLink: true } });
    const newCode = codeOf(fresh.json.invitePath);
    assert.notEqual(newCode, code);
    const zed = await newPerson("Zed");
    assert.equal(said(await call("clubs.join", zed, { body: { invite: code } })), "403 invite_only", "the old link no longer works");
    assert.equal(said(await call("clubs.join", zed, { body: { invite: newCode } })), "200 member");
  });

  test("a new account on a private club isn't made a member; on a public club it is, as before", async () => {
    const { joinClub } = await import("../lib/tenant-members.ts");
    const pia = await newPerson("Pia");
    await joinClub(admin, pia, "three-wolves", { onlyIfOpen: true });
    assert.equal((await admin.query(`SELECT 1 FROM club_members WHERE user_id = $1`, [pia])).rows.length, 0);
    await joinClub(admin, pia, "three-wolves");
    assert.equal((await admin.query(`SELECT 1 FROM club_members WHERE user_id = $1`, [pia])).rows.length, 1, "without the option (a merge, an invite): as before");
    await setLevel("public");
    guard.forgetPrivacy();
    const ray = await newPerson("Ray");
    await joinClub(admin, ray, "three-wolves", { onlyIfOpen: true });
    assert.equal((await admin.query(`SELECT 1 FROM club_members WHERE user_id = $1`, [ray])).rows.length, 1);
  });

  test("notices: the admins hear of a request (not the asker, not an admin who blocked them); the asker hears the answer", async () => {
    const { joinNotices, tellAboutJoin } = await import("../lib/club-join/notify.ts");
    await setLevel("request");
    const tom = await newPerson("Tom");
    assert.equal(said(await call("clubs.join", tom, { body: { message: "Keen for Wednesdays" } })), "200 pending");
    const reqId = Number((await admin.query(`SELECT id FROM club_join_requests WHERE player_id = $1`, [tom])).rows[0].id);
    const club = { clubId: 1, clubSlug: "three-wolves", clubName: "Three Wolves" };

    const asked = await joinNotices(admin, { type: "requested", requestId: reqId, actorId: tom, ...club });
    assert.deepEqual(asked.map((n) => n.to).sort(), [OLIVIA, ADAM]);
    assert.equal(asked[0].input.kind, "roster", "the roster kind: no new switch in Settings");
    assert.equal(asked[0].input.type, "join_request");
    assert.equal(asked[0].input.title, "Tom G. asked to join Three Wolves");
    assert.equal(asked[0].input.body, "Keen for Wednesdays");
    assert.equal(asked[0].input.path, "/settings");
    assert.ok(!JSON.stringify(asked).includes("@golden.test"), "never an email");

    // An admin who blocked the asker isn't told; the others still are.
    await admin.query(`INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [ADAM, tom]);
    assert.deepEqual((await joinNotices(admin, { type: "requested", requestId: reqId, actorId: tom, ...club })).map((n) => n.to), [OLIVIA]);
    await admin.query(`DELETE FROM user_blocks`);
    // An admin asking to join their own club tells nobody about themselves.
    assert.deepEqual(await joinNotices(admin, { type: "requested", requestId: reqId, actorId: ADAM, ...club }), [], "not the asker's request");

    // Sent once per admin, through the one helper.
    const sent: number[] = [];
    assert.equal(await tellAboutJoin(admin, { type: "requested", requestId: reqId, actorId: tom, ...club }, { notify: async (to) => void sent.push(to) }), 2);
    assert.deepEqual(sent.sort(), [OLIVIA, ADAM]);

    // The answer, to the asker only, and only as decided.
    assert.deepEqual(await joinNotices(admin, { type: "decided", requestId: reqId, actorId: ADAM, approved: true, ...club }), [], "not decided yet: nothing");
    assert.equal((await call("clubs.joinDecide", ADAM, { id: reqId, body: { decision: "approve" } })).status, 200);
    const yes = await joinNotices(admin, { type: "decided", requestId: reqId, actorId: ADAM, approved: true, ...club });
    assert.deepEqual(yes.map((n) => [n.to, n.input.type, n.input.path]), [[tom, "join_answer", "/c/three-wolves"]]);
    assert.ok(!("actor" in yes[0].input), "the answer is the club's: no admin named");
    assert.deepEqual(await joinNotices(admin, { type: "decided", requestId: reqId, actorId: ADAM, approved: false, ...club }), [], "not what was decided");
    assert.deepEqual(await joinNotices(admin, { type: "decided", requestId: reqId, actorId: OLIVIA, approved: true, ...club }), [], "only the one who decided");

    const una = await newPerson("Una");
    await call("clubs.join", una, { body: {} });
    const unaReq = Number((await admin.query(`SELECT id FROM club_join_requests WHERE player_id = $1`, [una])).rows[0].id);
    await call("clubs.joinDecide", OLIVIA, { id: unaReq, body: { decision: "decline" } });
    const no = await joinNotices(admin, { type: "decided", requestId: unaReq, actorId: OLIVIA, approved: false, ...club });
    assert.deepEqual(no.map((n) => [n.to, n.input.title]), [[una, "Three Wolves didn't take your request"]]);
    // A person suspended since hears nothing.
    await admin.query(`INSERT INTO player_suspensions (player_id, scope, reason_code) VALUES ($1, 'social', 'spam')`, [una]);
    assert.deepEqual(await joinNotices(admin, { type: "decided", requestId: unaReq, actorId: OLIVIA, approved: false, ...club }), []);
    await setLevel("public");
  });
});
