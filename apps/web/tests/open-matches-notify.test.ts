// Notifications for open matches (build sheet item 1.6; lib/open-matches/notify.ts)
// over HTTP: who is told when a game is posted, joined, filled, left and
// cancelled, and the cases that tell nobody. The real routes and the real
// wrapper on a real Postgres (made-up people only, the golden seed); counts the
// messages that landed in each person's Inbox "Notifications" thread, the proof
// that every trigger fires once, to the right people. Its own file: the app's
// database module is one pool per process.
//
// Needs Postgres (DATA_GUARD_TEST_URL's server). CI sets
// DATA_GUARD_REQUIRE_DB=1, so it can't be skipped silently.
import { describe, before, after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import pg from "pg";
import { ENDPOINTS, type Endpoint } from "@luvallplay/api/contract";
import { migrate } from "../scripts/db/migrate.mjs";
import { whenLine } from "../lib/polls/notify.ts";

const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `open_matches_notify_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");
const APP_DIR = new URL("../app/api/v1/app", import.meta.url).pathname;
const routeFile = (e: Endpoint) => `${APP_DIR}${e.path.replace(/\{(\w+)\}/g, "[$1]")}/route.ts`;

describe("open matches: every trigger tells the right people, once", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const saved = { ...process.env };
  let admin: pg.Client;
  let database: typeof import("../lib/database.ts");
  const sha = (s: string) => createHash("sha256").update(s).digest("hex");
  const [OLIVIA, ADAM, MIA, PETE, P5, P6, TAMA, P9] = [1, 2, 3, 4, 5, 6, 7, 9];
  const tokens = new Map<number, string>();
  // Days from today (UTC midnight), so the games are always ahead of the clock and inside the 60-day limit.
  const TODAY = (() => {
    const d = new Date();
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  })();
  const day = (n: number, hour = 7) => new Date(TODAY + n * 86_400_000 + hour * 3_600_000).toISOString();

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
  async function inboxes(): Promise<Map<number, string[]>> {
    const read = async () =>
      (await admin.query(`SELECT t.player_id, m.body FROM messages m JOIN message_threads t ON t.id = m.thread_id WHERE t.subject IN ('Notifications', 'Thông báo') ORDER BY m.id`)).rows;
    let rows = await read();
    for (let stable = 0; stable < 3; ) {
      await new Promise((r) => setTimeout(r, 120));
      const next = await read();
      stable = next.length === rows.length ? stable + 1 : 0;
      rows = next;
    }
    const by = new Map<number, string[]>();
    for (const r of rows) by.set(Number(r.player_id), [...(by.get(Number(r.player_id)) ?? []), String(r.body)]);
    return by;
  }
  const counts = (m: Map<number, string[]>) => Object.fromEntries([...m].map(([id, b]) => [id, b.length]));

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
    for (const id of [OLIVIA, ADAM, MIA, PETE, P5, P6, TAMA, P9]) {
      const token = `open-matches-notify-${process.pid}-${id}`;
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

  let g = 0;
  test("published: every member but the poster, the blocked, the suspended and the one who left; opens the game's own page", async () => {
    await admin.query(`INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [PETE, ADAM]);
    await admin.query(`INSERT INTO player_suspensions (player_id, action, scope, reason_code, created_by) VALUES ($1, 'suspend', 'social', 'spam', $2)`, [P5, OLIVIA]);
    await admin.query(`UPDATE club_members SET status = 'disabled' WHERE user_id = $1`, [P6]);
    const made = await call("openMatches.create", ADAM, { body: { startsAt: day(10), slots: 3, place: "Court 3", level: "intermediate" } });
    assert.equal(made.status, 201, JSON.stringify(made.json));
    g = made.json.match.id;
    const inbox = await inboxes();
    const members = Array.from({ length: 24 }, (_, i) => i + 1).filter((id) => ![ADAM, PETE, P5, P6].includes(id));
    assert.deepEqual([...inbox.keys()].sort((a, b) => a - b), members);
    assert.ok([...inbox.values()].every((b) => b.length === 1), "once each");
    assert.match(inbox.get(MIA)![0], new RegExp(`^Adam G\\. needs 2 more players\\n${esc(whenLine(day(10)))}, Court 3\\. Level: intermediate\\. Tap to join\\.\\n/c/three-wolves/open-matches/\\d+$`));
    assert.ok(inbox.get(MIA)![0].endsWith(`/c/three-wolves/open-matches/${g}`), "the notice opens the game, and a GET of it joins nobody");
    assert.equal((await admin.query(`SELECT filled FROM open_matches WHERE id = $1`, [g])).rows[0].filled, 1);
  });

  test("someone joins: only the poster is told; the person who joined is not", async () => {
    assert.equal((await call("openMatches.join", MIA, { id: g })).status, 200);
    assert.equal((await call("openMatches.join", MIA, { id: g })).status, 409, "tapping again changes nothing");
    const inbox = await inboxes();
    assert.equal(inbox.get(ADAM)!.length, 1);
    assert.match(inbox.get(ADAM)![0], new RegExp(`^Mia\\b.* joined your match\\n${esc(whenLine(day(10)))}, Court 3\\. 1 slot left\\.`));
    assert.equal(inbox.get(MIA)!.length, 1, "Mia got the club notice and nothing for her own tap");
  });

  test("the match fills: everyone in it is told, except the one whose tap filled it; the poster is told once, not twice", async () => {
    assert.equal((await call("openMatches.join", P9, { id: g })).status, 200);
    const inbox = await inboxes();
    assert.equal(inbox.get(ADAM)!.length, 2, "one for Mia joining, one for it filling");
    assert.match(inbox.get(ADAM)![1], /^Your match is full\n/);
    assert.equal(inbox.get(MIA)!.length, 2);
    assert.match(inbox.get(MIA)![1], /^Your match is full\n/);
    assert.equal(inbox.get(P9)!.length, 1, "the person who filled it isn't told about their own tap");
    assert.equal(inbox.get(TAMA)!.length, 1, "someone not in it is told nothing more");
  });

  test("someone leaves: the others in it are told; a second leave, or an unknown person's, tells nobody", async () => {
    assert.equal((await call("openMatches.leave", MIA, { id: g })).status, 200);
    assert.equal((await call("openMatches.leave", MIA, { id: g })).status, 409);
    const inbox = await inboxes();
    assert.match(inbox.get(ADAM)![2], /^Mia\b.* left the match\n.*1 slot is open again/);
    assert.match(inbox.get(P9)![1], /^Mia\b.* left the match/);
    assert.equal(inbox.get(MIA)!.length, 2, "who left isn't told");
    assert.equal(inbox.get(ADAM)!.length, 3);
    assert.equal(inbox.get(P9)!.length, 2);
  });

  test("cancelled: those who joined are told once, even when the poster cancels again; the poster is never told", async () => {
    const before = counts(await inboxes());
    assert.equal((await call("openMatches.cancel", ADAM, { id: g })).status, 200);
    assert.equal((await call("openMatches.cancel", ADAM, { id: g })).status, 200, "again: nothing changes");
    const inbox = await inboxes();
    assert.match(inbox.get(P9)![2], new RegExp(`^Adam G\\. cancelled the match\\n${esc(whenLine(day(10)))}, Court 3 is off\\.`));
    assert.equal(inbox.get(P9)!.length, 3);
    assert.equal(inbox.get(ADAM)!.length, before[ADAM], "the poster isn't told of their own cancelling");
    assert.equal(inbox.get(MIA)!.length, before[MIA], "Mia had left before, so she isn't told");
    assert.equal(inbox.get(OLIVIA)!.length, before[OLIVIA]);
  });

  test("a slot freed in a FULL game: the club members not in it are told once; flapping, the poster's blocked and the leaver tell no more", async () => {
    const made = await call("openMatches.create", ADAM, { body: { startsAt: day(12), slots: 2, place: "Court 5" } });
    assert.equal(made.status, 201, JSON.stringify(made.json));
    const h = made.json.match.id;
    assert.equal((await call("openMatches.join", MIA, { id: h })).status, 200, "now full");
    const before = counts(await inboxes());
    // One member blocked the poster after the game was posted: they can't see it, so they aren't asked to join.
    await admin.query(`INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [TAMA, ADAM]);
    assert.equal((await call("openMatches.leave", MIA, { id: h })).status, 200);
    const after1 = await inboxes();
    const told = [...after1].filter(([id, b]) => b.length > (before[id] ?? 0)).map(([id]) => id);
    assert.ok(!told.includes(MIA), "the person who left is not told");
    assert.ok(!told.includes(TAMA), "blocked with the poster: not told");
    assert.ok(told.includes(OLIVIA) && told.includes(P9), "other members are");
    const slot = new RegExp(`^A spot opened in a game\\n${esc(whenLine(day(12)))}, Court 5\\. 1 slot is free\\. Tap to join\\.\\n/c/three-wolves/open-matches/${h}$`);
    assert.match(after1.get(OLIVIA)!.at(-1)!, slot);
    assert.match(after1.get(ADAM)!.at(-1)!, /^Mia\b.* left the match/, "the poster gets the plain 'left' notice, not the slot one");
    // Join and leave again (full, then free again) or leave twice: the claim is still warm, so nobody is told again.
    const mid = counts(after1);
    assert.equal((await call("openMatches.join", MIA, { id: h })).status, 200);
    assert.equal((await call("openMatches.leave", MIA, { id: h })).status, 200);
    assert.equal((await call("openMatches.leave", MIA, { id: h })).status, 409);
    const after2 = counts(await inboxes());
    for (const id of [OLIVIA, P9, PETE]) assert.equal(after2[id] ?? 0, mid[id] ?? 0, `player ${id} isn't told twice`);
    // A game that was not full tells the club nothing when someone leaves.
    const open = await call("openMatches.create", ADAM, { body: { startsAt: day(13), slots: 4 } });
    const o = open.json.match.id;
    assert.equal((await call("openMatches.join", MIA, { id: o })).status, 200);
    const pre = counts(await inboxes());
    assert.equal((await call("openMatches.leave", MIA, { id: o })).status, 200);
    const post = counts(await inboxes());
    assert.equal(post[OLIVIA] ?? 0, pre[OLIVIA] ?? 0, "not full before: no slot notice");
  });

  test("a refused tap tells nobody", async () => {
    const before = counts(await inboxes());
    assert.equal((await call("openMatches.join", OLIVIA, { id: g })).status, 409, "cancelled");
    assert.equal((await call("openMatches.leave", OLIVIA, { id: g })).status, 409);
    assert.deepEqual(counts(await inboxes()), before);
  });
});
