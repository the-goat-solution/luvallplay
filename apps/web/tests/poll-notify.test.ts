// Notifications for polls and lineups (build sheet item 1.7; lib/polls/notify.ts):
// who is told, what the banner says, and the cases that tell nobody.
//
// Part 1 needs no database (a small fake). Part 2 runs the real routes and the
// real wrapper on a real Postgres (made-up people only, the golden seed) and
// counts the messages that landed in each person's Inbox "Notifications" thread:
// the proof that every trigger fires once, to the right people.
//
// Needs Postgres (DATA_GUARD_TEST_URL's server) for part 2. CI sets
// DATA_GUARD_REQUIRE_DB=1, so it can't be skipped silently.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import pg from "pg";
import { NOTICE_TYPES } from "@luvallplay/core/notices";
import { ENDPOINTS, type Endpoint } from "@luvallplay/api/contract";
import { migrate } from "../scripts/db/migrate.mjs";
import { pollNotices, tellAboutPolls, whenLine, type PollEvent } from "../lib/polls/notify.ts";
import type { NotifyInput } from "../lib/notify-player.ts";
import type { Db } from "../lib/polls/store.ts";

const opts = { clubName: () => "Three Wolves" };
const OPENED: PollEvent = { type: "opened", clubId: 1, pollId: 7, actorId: 2, title: "Thursday night", firstStartsAt: "2030-01-10T07:00:00.000Z", options: 2 };

/** Answers by the shape of the query: the people a query would return, and the actor's name. */
function fakeDb(o: { people?: Record<string, unknown>[]; actor?: string | null; entry?: Record<string, unknown> | null } = {}): Db & { queries: { text: string; params?: unknown[] }[] } {
  const queries: { text: string; params?: unknown[] }[] = [];
  return {
    queries,
    query: async (text, params) => {
      queries.push({ text, params });
      if (text.includes("AS name FROM players")) return { rows: o.actor === null ? [] : [{ name: o.actor ?? "Adam G." }] };
      if (text.includes("FROM poll_lineups l") && text.includes("e.player_id = $3")) return { rows: o.entry === null ? [] : [o.entry ?? { court: 2, starts_at: "2030-01-10T07:00:00.000Z", title: "Thursday night" }] };
      return { rows: o.people ?? [{ user_id: 3 }, { user_id: 4 }] };
    },
  };
}

test("the four types are 'roster' notices the banner knows", () => {
  for (const t of ["poll", "pollClosed", "lineup", "spotOpened"] as const) assert.equal(NOTICE_TYPES[t].kind, "roster", t);
});

test("times read in the club's time zone", () => {
  assert.equal(whenLine("2030-01-10T07:00:00.000Z"), "Thu 10 Jan, 8:00 pm");
});

test("poll opened: one notice per member, who asked, how many times, and where it opens; push stays on", async () => {
  const db = fakeDb();
  const notices = await pollNotices(db, OPENED, opts);
  assert.deepEqual(notices.map((n) => n.to), [3, 4]);
  assert.deepEqual(notices[0].input, {
    kind: "roster",
    type: "poll",
    clubName: "Three Wolves",
    title: "Adam G. asked when you can play",
    body: "Thursday night: 2 times, from Thu 10 Jan, 8:00 pm. Tell us which suit you.",
    preview: "Thursday night",
    actor: "Adam G.",
    path: "/polls/7",
    group: "poll:7",
  });
  assert.equal(notices[0].input.push, undefined, "it needs an answer: it is pushed");
  // Receivers are asked as the actor's: active, live, not blocked, not suspended, never the actor.
  const sql = db.queries.find((q) => q.text.includes("FROM club_members cm"))!;
  for (const part of ["cm.status = 'active'", "cm.user_id <> $2", "deleted_at IS NULL", "user_blocks", "player_suspensions"]) assert.ok(sql.text.includes(part), part);
  assert.deepEqual(sql.params, [1, 2]);
});

test("poll closed: Inbox only, with the best time; lineup published: Inbox only, with each person's own place", async () => {
  const closed = await pollNotices(fakeDb(), { type: "closed", clubId: 1, pollId: 7, actorId: 2, title: "Thursday night", bestStartsAt: "2030-01-10T07:00:00.000Z" }, opts);
  assert.equal(closed[0].input.type, "pollClosed");
  assert.equal(closed[0].input.push, false);
  assert.match(closed[0].input.body, /best time is Thu 10 Jan, 8:00 pm/);
  const none = await pollNotices(fakeDb(), { type: "closed", clubId: 1, pollId: 7, actorId: 2, title: "T", bestStartsAt: null }, opts);
  assert.doesNotMatch(none[0].input.body, /best time/);

  const people = [
    { player_id: 3, status: "playing", court: 1, wait_position: null, starts_at: new Date("2030-01-10T07:00:00.000Z") },
    { player_id: 4, status: "waiting", court: null, wait_position: 2, starts_at: new Date("2030-01-10T07:00:00.000Z") },
  ];
  const lineup = await pollNotices(fakeDb({ people }), { type: "lineup", clubId: 1, pollId: 7, actorId: 2, title: "Thursday night" }, opts);
  assert.deepEqual(lineup.map((n) => [n.to, n.input.type, n.input.push, n.input.title]), [
    [3, "lineup", false, "You're in the lineup"],
    [4, "lineup", false, "You're on the waiting list (#2)"],
  ]);
  assert.match(lineup[0].input.body, /court 1, Thu 10 Jan, 8:00 pm/);
  assert.match(lineup[1].input.body, /move up if someone drops out/);
  assert.equal(lineup[0].input.path, "/polls/7");
});

test("a spot opened: the person who moved up, pushed, naming nobody; nobody when they are no longer playing", async () => {
  const spot: PollEvent = { type: "spot", clubId: 1, pollId: 7, actorId: 3, playerId: 5 };
  const [n] = await pollNotices(fakeDb(), spot, opts);
  assert.equal(n.to, 5);
  assert.equal(n.input.type, "spotOpened");
  assert.equal(n.input.push, undefined);
  assert.equal(n.input.actor, undefined, "who left isn't named");
  assert.match(n.input.body, /court 2/);
  assert.deepEqual(await pollNotices(fakeDb({ entry: null }), spot, opts), []);
});

test("sending: polls off tells nobody; one failing person doesn't stop the rest; it never throws", async () => {
  const sent: [number, NotifyInput][] = [];
  const db = fakeDb({ people: [{ user_id: 3 }, { user_id: 4 }, { user_id: 6 }] });
  assert.equal(await tellAboutPolls(db, OPENED, { ...opts, moduleOn: async () => false, notify: async (to, i) => void sent.push([to, i]) }), 0);
  assert.equal(db.queries.length, 0, "not even read");
  assert.equal(sent.length, 0);
  const told = await tellAboutPolls(db, OPENED, {
    ...opts,
    moduleOn: async () => true,
    notify: async (to, i) => {
      if (to === 4) throw new Error("boom");
      sent.push([to, i]);
    },
  });
  assert.equal(told, 2);
  assert.deepEqual(sent.map(([to]) => to), [3, 6]);
  const broken: Db = {
    query: async () => {
      throw new Error("db down");
    },
  };
  assert.equal(await tellAboutPolls(broken, OPENED, opts), 0);
});

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `poll_notify_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");
const APP_DIR = new URL("../app/api/v1/app", import.meta.url).pathname;
const routeFile = (e: Endpoint) => `${APP_DIR}${e.path.replace(/\{(\w+)\}/g, "[$1]")}/route.ts`;

describe("every trigger fires once, to the right people, over HTTP", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const saved = { ...process.env };
  let admin: pg.Client;
  let database: typeof import("../lib/database.ts");
  const sha = (s: string) => createHash("sha256").update(s).digest("hex");
  const [OLIVIA, ADAM, MIA, PETE, P5, P6, HIDDEN, P9, P10] = [1, 2, 3, 4, 5, 6, 7, 9, 10];
  const tokens = new Map<number, string>();
  const day = (n: number, hour = 7) => new Date(Date.UTC(2030, 0, n, hour)).toISOString();
  let pollId = 0;
  let option = 0;

  type Handler = (request: Request, args: { params: Promise<Record<string, string>> }) => Promise<Response>;
  async function call(id: string, playerId: number, o: { id?: number; body?: unknown } = {}) {
    const e = (ENDPOINTS as Record<string, Endpoint>)[id];
    const mod = (await import(routeFile(e))) as Record<string, Handler>;
    const params: Record<string, string> = { club: "three-wolves", ...(e.path.includes("{id}") ? { id: String(o.id ?? pollId) } : {}) };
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

  /** Each person's Inbox "Notifications" messages, oldest first, once the notices have stopped arriving (they are sent after the answer). */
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
    for (const id of [OLIVIA, ADAM, MIA, PETE, P5, P6, HIDDEN, P9, P10]) {
      const token = `poll-notify-${process.pid}-${id}`;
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

  test("poll opened: every member but the admin who made it, the blocked, the suspended and the one who left", async () => {
    await admin.query(`INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [PETE, ADAM]);
    await admin.query(`INSERT INTO player_suspensions (player_id, action, scope, reason_code, created_by) VALUES ($1, 'suspend', 'social', 'spam', $2)`, [P5, OLIVIA]);
    await admin.query(`UPDATE club_members SET status = 'disabled' WHERE user_id = $1`, [P6]);
    const made = await call("polls.create", ADAM, { body: { title: "Thursday night", options: [{ startsAt: day(10), endsAt: day(10, 9) }, { startsAt: day(11) }] } });
    assert.equal(made.status, 201, JSON.stringify(made.json));
    pollId = made.json.poll.id;
    option = made.json.poll.options[0].id;
    const inbox = await inboxes();
    const told = [...inbox.keys()].sort((a, b) => a - b);
    const members = Array.from({ length: 24 }, (_, i) => i + 1).filter((id) => ![ADAM, PETE, P5, P6].includes(id));
    assert.deepEqual(told, members);
    assert.ok([...inbox.values()].every((b) => b.length === 1), "once each");
    assert.match(inbox.get(MIA)![0], /asked when you can play/);
    assert.match(inbox.get(MIA)![0], /Thursday night: 2 times/);
  });

  test("poll closed: those who answered, once, even when an admin closes it again", async () => {
    // Order of answers is the order they join the lineup: Mia, 9, 10, the hidden one, Pete, 5 (yes); Adam says no.
    for (const [who, answer] of [[MIA, "yes"], [P9, "yes"], [P10, "yes"], [HIDDEN, "yes"], [PETE, "yes"], [P5, "yes"], [ADAM, "no"]] as const) {
      const r = await call("polls.vote", who, { body: { votes: [{ optionId: option, answer }] } });
      assert.equal(r.status, 200, JSON.stringify(r.json));
    }
    assert.equal((await call("polls.close", ADAM)).status, 200);
    assert.equal((await call("polls.close", ADAM)).status, 200, "closing again changes nothing");
    assert.equal((await call("polls.close", OLIVIA)).status, 200, "nor does another admin");
    const inbox = await inboxes();
    for (const who of [MIA, P9, P10, HIDDEN]) {
      assert.equal(inbox.get(who)!.length, 2, `person ${who}`);
      assert.match(inbox.get(who)![1], /Answers closed: Thursday night\nThe best time is Thu 10 Jan, 8:00 pm/);
    }
    for (const who of [ADAM, PETE, P5, P6]) assert.equal(inbox.get(who)?.length ?? 0, 0, `person ${who} is told nothing`);
    assert.equal(inbox.get(11)!.length, 1, "someone who didn't answer isn't told it closed");
  });

  test("lineup published: the people on it, with their own place, once", async () => {
    assert.equal((await call("polls.lineupBuild", ADAM, { body: { optionId: option, courts: 1, perCourt: 2 } })).status, 200);
    assert.equal(counts(await inboxes())[MIA], 2, "a draft tells nobody");
    assert.equal((await call("polls.lineupPublish", ADAM)).status, 200);
    assert.equal((await call("polls.lineupPublish", ADAM)).status, 200, "publishing again changes nothing");
    assert.equal((await call("polls.lineupPublish", OLIVIA)).status, 200);
    const inbox = await inboxes();
    assert.match(inbox.get(MIA)![2], /^You're in the lineup\nThursday night: court 1, Thu 10 Jan, 8:00 pm/);
    assert.match(inbox.get(P9)![2], /^You're in the lineup/);
    assert.match(inbox.get(P10)![2], /^You're on the waiting list \(#1\)/);
    assert.match(inbox.get(HIDDEN)![2], /^You're on the waiting list \(#2\)/);
    for (const who of [MIA, P9, P10, HIDDEN]) assert.equal(inbox.get(who)!.length, 3, `person ${who}`);
    // Pete (blocked) and 5 (suspended) are on the waiting list but are told nothing; the admin is never told.
    for (const who of [ADAM, PETE, P5]) assert.equal(inbox.get(who)?.length ?? 0, 0, `person ${who}`);
  });

  test("a spot freed: the person who moves up is told once; leaving twice, an admin removing someone, or joining late tells nobody", async () => {
    const left = await call("polls.lineupWithdraw", P9, { body: { playerId: P9 } });
    assert.equal(left.status, 200, JSON.stringify(left.json));
    assert.equal(left.json.promoted, P10);
    assert.equal((await call("polls.lineupWithdraw", P9, { body: { playerId: P9 } })).status, 409);
    let inbox = await inboxes();
    assert.equal(inbox.get(P10)!.length, 4);
    assert.match(inbox.get(P10)![3], /^A spot opened up: you're in\nThursday night: court 1, Thu 10 Jan, 8:00 pm/);
    assert.equal(inbox.get(P9)!.length, 3, "who left isn't told");
    assert.equal(inbox.get(MIA)!.length, 3);
    // An admin takes someone waiting off: nobody moves onto a court, nobody is told.
    assert.equal((await call("polls.lineupWithdraw", ADAM, { body: { playerId: HIDDEN } })).status, 200);
    inbox = await inboxes();
    assert.equal(inbox.get(HIDDEN)!.length, 3);
    assert.equal(inbox.get(PETE)?.length ?? 0, 0);
    // Joining late is the person's own doing.
    const before = counts(inbox);
    assert.equal((await call("polls.lineupJoin", P9)).status, 200);
    assert.deepEqual(counts(await inboxes()), before);
  });
});
