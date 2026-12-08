// Paying for a membership in cash (migration 0052, lib/membership-cash): the
// `membership.cash*` endpoints of the players' app API through their real
// route files and the real wrapper (lib/app-api.ts), on a real Postgres, plus
// the decision that makes the membership and the notices. Made-up people only
// (the golden seed): 1 Olivia (owner, platform admin), 2 Adam (admin), 3 Mia
// (member, a card subscription), 5 Quinn (a one-time Friday membership ending
// in 4 days), 9+ nobody's members.
//
// Stripe isn't reachable here: the confirm path is run with a stand-in for the
// payment record (the same function the endpoint calls), and over HTTP it is
// shown to fail safely (the ask goes back to pending, nothing is made).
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
const NAME = `membership_cash_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");
const APP_DIR = new URL("../app/api/v1/app", import.meta.url).pathname;
const routeFile = (e: Endpoint) => `${APP_DIR}${e.path.replace(/\{(\w+)\}/g, "[$1]")}/route.ts`;

const CASH_IDS = ["membership.cash", "membership.cashDecide", "membership.cashRequests", "membership.cashWithdraw"];

test("the cash endpoints are signed-in club endpoints of the memberships module, each with a route file", () => {
  const all = Object.entries(ENDPOINTS as Record<string, Endpoint>).filter(([id]) => id.startsWith("membership.cash"));
  assert.deepEqual(all.map(([id]) => id).sort(), CASH_IDS);
  for (const [id, e] of all) {
    assert.equal(e.auth, "session", id);
    assert.equal(e.scope, "club", id);
    assert.equal(e.module, "memberships", id);
    assert.ok(existsSync(routeFile(e)), `${id}: no route file at ${routeFile(e)}`);
  }
});

type Json = Record<string, unknown> & { error?: string; cashRequest?: { id: number; kind: string; plan: string; day: string; amountCents: number } | null; requests?: { id: number; name: string; kind: string }[] };

describe("paying in cash over HTTP", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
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
  const QUINN = 5;
  const tokens = new Map<number, string>();
  let nextId = 900;
  const club = { clubId: 1, clubName: "Three Wolves" };
  const money = (c: number) => `$${(c / 100).toFixed(0)}`;

  type Handler = (request: Request, args: { params: Promise<Record<string, string>> }) => Promise<Response>;
  async function call(id: string, playerId: number, o: { id?: number; body?: unknown } = {}) {
    const e = (ENDPOINTS as Record<string, Endpoint>)[id];
    const mod = (await import(routeFile(e))) as Record<string, Handler>;
    const params: Record<string, string> = { club: "three-wolves", ...(e.path.includes("{id}") ? { id: String(o.id ?? 1) } : {}) };
    const path = e.path.replace(/\{(\w+)\}/g, (_, k: string) => encodeURIComponent(params[k]));
    const hasBody = e.method !== "GET" && e.method !== "DELETE";
    await admin.query(`DELETE FROM rate_limits`);
    const r = await mod[e.method](
      new Request(`http://localhost/api/v1/app${path}`, {
        method: e.method,
        headers: { authorization: `Bearer ${tokens.get(playerId)}`, "content-type": "application/json" },
        ...(hasBody ? { body: JSON.stringify(o.body ?? {}) } : {}),
      }),
      { params: Promise.resolve(params) },
    );
    return { status: r.status, json: (await r.json()) as Json };
  }
  const said = (r: { status: number; json: Json }) => `${r.status}${r.json.error ? ` ${r.json.error}` : ""}`;
  // Members can no longer ask to pay cash from the app (the endpoint refuses, see the first test): they contact
  // the club and an admin adds them. Asks that were already open are what the admin still decides, so these are
  // made straight in the store, as the endpoint used to.
  async function openAsk(playerId: number, input: { kind: "join"; plan: "monthly" | "quarterly"; day: "friday" | "wednesday" } | { kind: "renew"; plan: "monthly" | "quarterly"; renewalOf: number }) {
    const { ask } = await import("../lib/membership-cash/store.ts");
    const amountCents = input.plan === "quarterly" ? 12000 : 4000;
    const r = await ask(admin, 1, playerId, input.kind === "join" ? { ...input, amountCents } : { ...input, day: "friday", amountCents });
    assert.ok(r.ok, "the ask is made");
    const v = r.value;
    return { status: 200, json: { cashRequest: { id: v.id, kind: v.kind, plan: v.plan, day: v.day, amountCents: v.amountCents } } as Json };
  }
  async function signIn(id: number) {
    const token = `membership-cash-${process.pid}-${id}`;
    tokens.set(id, token);
    await admin.query(`INSERT INTO player_sessions (player_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 day')`, [id, sha(token)]);
  }
  /** A new account, a member of the club with no membership. */
  async function newPerson(first: string): Promise<number> {
    const id = ++nextId;
    await admin.query(`INSERT INTO players (id, email, first_name, last_name, created_via) VALUES ($1, $2, $3, 'Golden', 'signup')`, [id, `cash${id}@golden.test`, first]);
    await admin.query(`INSERT INTO club_members (tenant_id, user_id, role, status) VALUES (1, $1, 'member', 'active') ON CONFLICT DO NOTHING`, [id]);
    await signIn(id);
    return id;
  }
  const pendingOf = async (playerId: number) => (await admin.query(`SELECT id, kind, plan, day, status, decided_by, membership_id, amount_cents FROM membership_cash_requests WHERE player_id = $1 ORDER BY id`, [playerId])).rows;
  const membershipsOf = async (email: string) => (await admin.query(`SELECT id, plan, day, status, recurring, renewal_of, stripe_payment_intent_id FROM memberships WHERE lower(email) = lower($1) ORDER BY id`, [email])).rows;
  // The payment record, as recordOfflinePayment answers once Stripe has it (no Stripe here).
  let invoice = 0;
  const deps = {
    record: async () => {
      const id = `in_test_${++invoice}`;
      return { invoiceId: id, paymentRef: `cash-invoice-${id}`, invoice: {} as never };
    },
    reconcile: async () => null,
    email: false,
  };
  const playerRow = async (id: number) => {
    const { getPlayerById } = await import("../lib/player-db.ts");
    return (await getPlayerById(id))!;
  };
  const clubConfig = async () => {
    const { getClubConfig } = await import("../lib/club-config.ts");
    return getClubConfig(database.sql);
  };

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
    // Room on every play day ahead (the seed's sessions have a few bookings each).
    await admin.query(`UPDATE sessions SET booked_spots = 0, registration_locked = false WHERE date >= current_date`);
    for (const id of [OLIVIA, ADAM, MIA, QUINN]) await signIn(id);
    process.env.POSTGRES_URL = urlFor(NAME);
    process.env.DATABASE_DRIVER = "postgres";
    process.env.RATE_LIMIT_STORE = "database";
    process.env.TENANT_SLUG = "three-wolves";
    process.env.MODULES_CACHE_MS = "0";
    for (const k of ["TENANT_SCOPE", "APP_DATABASE_URL", "VERCEL_ENV", "STRIPE_SECRET_KEY", "RESEND_API_KEY"]) delete process.env[k];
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

  test("asking to join in cash makes a pending ask: no membership, no access, shown on the membership screen; it can be withdrawn", async () => {
    const kai = await newPerson("Kai");
    const before = await call("membership.state", kai);
    assert.equal(before.status, 200, JSON.stringify(before.json));
    assert.equal(before.json.membership, null);
    assert.equal(before.json.cashRequest ?? null, null);

    const asked = await openAsk(kai, { kind: "join", plan: "monthly", day: "friday" });
    assert.equal(said(asked), "200");
    assert.equal(asked.json.cashRequest?.kind, "join");
    assert.equal(asked.json.cashRequest?.plan, "monthly");
    assert.ok((asked.json.cashRequest?.amountCents ?? 0) > 0, "the price to hand over");

    // Pending: nothing booked, no membership at all.
    assert.deepEqual(await membershipsOf(`cash${kai}@golden.test`), [], "no membership row, so no place and no access");
    const state = await call("membership.state", kai);
    assert.equal(state.json.membership, null);
    assert.equal(state.json.cashRequest?.id, asked.json.cashRequest?.id, "the pending ask is shown to the member");

    // One open ask at a time; a member can't also ask to join.
    const { ask } = await import("../lib/membership-cash/store.ts");
    assert.equal((await ask(admin, 1, kai, { kind: "join", plan: "quarterly", day: "friday", amountCents: 12000 })).ok, false, "one open ask at a time");

    // Asking from the app is closed: they contact the club, and an admin adds them. Nothing is made.
    assert.equal(said(await call("membership.cash", kai, { body: { kind: "join", plan: "quarterly", day: "friday" } })), "409 cash_unavailable");
    assert.equal(said(await call("membership.cash", MIA, { body: { kind: "renew", plan: "quarterly" } })), "409 cash_unavailable");
    assert.equal((await pendingOf(kai)).length, 1, "still the one ask made before");

    // Withdrawn: nothing kept, and they can ask again.
    assert.equal(said(await call("membership.cashWithdraw", kai)), "200");
    assert.equal(said(await call("membership.cashWithdraw", kai)), "404 no_request");
    assert.deepEqual(await pendingOf(kai), []);
    assert.equal((await call("membership.state", kai)).json.cashRequest ?? null, null);
  });

  test("an open renewal ask (made before cash asks were closed) is still there for an admin to decide", async () => {
    // Quinn: a one-time Friday membership, with an ask to renew made (before asks were closed) changing plan monthly → quarterly.
    const quinnMembership = (await membershipsOf("player5@golden.test"))[0];
    const asked = await openAsk(QUINN, { kind: "renew", plan: "quarterly", renewalOf: quinnMembership.id });
    assert.equal(said(asked), "200");
    assert.deepEqual([asked.json.cashRequest?.kind, asked.json.cashRequest?.plan, asked.json.cashRequest?.day], ["renew", "quarterly", "friday"]);
  });

  test("the club's owners and admins hear of an ask (not the member, not an admin who blocked them); nobody else sees the list", async () => {
    const { cashNotices, tellAboutCash } = await import("../lib/membership-cash/notify.ts");
    const tom = await newPerson("Tom");
    const asked = await openAsk(tom, { kind: "join", plan: "quarterly", day: "wednesday" });
    const requestId = asked.json.cashRequest!.id;

    const notices = await cashNotices(admin, { type: "asked", requestId, actorId: tom, money, ...club });
    assert.deepEqual(notices.map((n) => n.to).sort(), [OLIVIA, ADAM]);
    assert.equal(notices[0].input.kind, "payment", "the payment kind: no new switch in Settings");
    assert.equal(notices[0].input.type, "cashRequest");
    assert.equal(notices[0].input.title, "Tom G. will pay cash to join");
    assert.match(notices[0].input.body, /^Quarterly · Wednesdays · \$\d+\. Confirm once you have the cash\.$/);
    assert.equal(notices[0].input.path, "/membership");
    assert.ok(!JSON.stringify(notices).includes("@golden.test"), "never an email");

    await admin.query(`INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [ADAM, tom]);
    assert.deepEqual((await cashNotices(admin, { type: "asked", requestId, actorId: tom, money, ...club })).map((n) => n.to), [OLIVIA]);
    await admin.query(`DELETE FROM user_blocks`);
    assert.deepEqual(await cashNotices(admin, { type: "asked", requestId, actorId: ADAM, money, ...club }), [], "not Adam's ask");

    const sent: number[] = [];
    assert.equal(await tellAboutCash(admin, { type: "asked", requestId, actorId: tom, money, ...club }, { notify: async (to) => void sent.push(to) }), 2);
    assert.deepEqual(sent.sort(), [OLIVIA, ADAM]);

    // The list: owners and admins only, display names, never an email.
    assert.equal(said(await call("membership.cashRequests", MIA)), "403 forbidden");
    const list = await call("membership.cashRequests", ADAM);
    assert.equal(list.status, 200);
    const mine = list.json.requests!.find((r) => r.id === requestId);
    assert.equal(mine?.name, "Tom G.");
    assert.ok(!JSON.stringify(list.json).includes("@golden.test"));
  });

  test("a member who isn't an owner or admin can't confirm or reject; nothing changes", async () => {
    const una = await newPerson("Una");
    const id = (await openAsk(una, { kind: "join", plan: "monthly", day: "friday" })).json.cashRequest!.id;
    assert.equal(said(await call("membership.cashDecide", MIA, { id, body: { decision: "confirm" } })), "403 forbidden");
    assert.equal(said(await call("membership.cashDecide", una, { id, body: { decision: "confirm" } })), "403 forbidden", "not even their own");
    assert.deepEqual((await pendingOf(una)).map((r) => r.status), ["pending"]);
    assert.deepEqual(await membershipsOf(`cash${una}@golden.test`), []);
  });

  test("confirming without a payment record (Stripe unreachable) changes nothing: the ask waits again", async () => {
    const vic = await newPerson("Vic");
    const id = (await openAsk(vic, { kind: "join", plan: "monthly", day: "friday" })).json.cashRequest!.id;
    const r = await call("membership.cashDecide", ADAM, { id, body: { decision: "confirm" } });
    assert.equal(said(r), "409 payment_failed");
    const row = (await pendingOf(vic))[0];
    assert.deepEqual([row.status, row.decided_by, row.membership_id], ["pending", null, null]);
    assert.deepEqual((await membershipsOf(`cash${vic}@golden.test`)).filter((m) => m.status === "active"), [], "nothing active");
  });

  test("an admin confirms the cash: the membership is made and active, the ask is closed, the member is told", async () => {
    const { decideCashAsk } = await import("../lib/app-membership.ts");
    const { cashNotices } = await import("../lib/membership-cash/notify.ts");
    const zoe = await newPerson("Zoe");
    const id = (await openAsk(zoe, { kind: "join", plan: "monthly", day: "friday" })).json.cashRequest!.id;

    const done = await decideCashAsk(await playerRow(ADAM), await clubConfig(), id, { decision: "confirm" }, deps);
    assert.ok(!("ok" in done), JSON.stringify(done));
    assert.equal((done as { requests: { id: number }[] }).requests.some((r) => r.id === id), false, "off the list");

    const [m] = await membershipsOf(`cash${zoe}@golden.test`);
    assert.deepEqual([m.plan, m.day, m.status, m.recurring], ["monthly", "friday", "active", false]);
    assert.match(m.stripe_payment_intent_id, /^cash-invoice-in_test_/, "paid in cash: the membership says so");
    const row = (await pendingOf(zoe))[0];
    assert.deepEqual([row.status, row.decided_by, row.membership_id], ["confirmed", ADAM, m.id]);

    // The member now has it, and no ask.
    const state = await call("membership.state", zoe);
    assert.equal((state.json.membership as { method: string; status: string } | null)?.method, "cash");
    assert.equal(state.json.cashRequest ?? null, null);

    // Told: the member only, by the club (no admin named), and only as decided.
    const told = await cashNotices(admin, { type: "decided", requestId: id, actorId: ADAM, confirmed: true, periodStart: "2026-12-11", ...club });
    assert.deepEqual(told.map((n) => [n.to, n.input.type, n.input.path]), [[zoe, "cashConfirmed", "/membership"]]);
    assert.equal(told[0].input.title, "Three Wolves got your cash: you're a member");
    assert.ok(!("actor" in told[0].input));
    assert.deepEqual(await cashNotices(admin, { type: "decided", requestId: id, actorId: ADAM, confirmed: false, ...club }), [], "not what was decided");
    assert.deepEqual(await cashNotices(admin, { type: "decided", requestId: id, actorId: OLIVIA, confirmed: true, ...club }), [], "only the one who decided");

    // Decided once.
    assert.equal(said(await call("membership.cashDecide", OLIVIA, { id, body: { decision: "reject" } })), "409 decided");
    assert.equal(said(await call("membership.cashDecide", OLIVIA, { id: 999999, body: { decision: "reject" } })), "404 not_found");
  });

  test("a renewal in cash with another plan continues the one-time membership once confirmed", async () => {
    const { decideCashAsk } = await import("../lib/app-membership.ts");
    const id = (await pendingOf(QUINN)).find((r) => r.status === "pending")!.id;
    const done = await decideCashAsk(await playerRow(OLIVIA), await clubConfig(), id, { decision: "confirm" }, deps);
    assert.ok(!("ok" in done), JSON.stringify(done));
    const all = await membershipsOf("player5@golden.test");
    const renewal = all.find((m) => m.renewal_of !== null);
    assert.ok(renewal, "a follow-on membership");
    assert.deepEqual([renewal.plan, renewal.day, renewal.status], ["quarterly", "friday", "active"]);
    const state = await call("membership.state", QUINN);
    assert.equal((state.json.membership as { continuation: { plan: string } | null }).continuation?.plan, "quarterly");
    assert.equal(said(await call("membership.cash", QUINN, { body: { kind: "renew", plan: "monthly" } })), "409 cash_unavailable", "no new asks from the app");
  });

  test("an admin rejects: no membership, the ask is closed, the member is told", async () => {
    const { cashNotices } = await import("../lib/membership-cash/notify.ts");
    const ivy = await newPerson("Ivy");
    const id = (await openAsk(ivy, { kind: "join", plan: "monthly", day: "wednesday" })).json.cashRequest!.id;
    const r = await call("membership.cashDecide", ADAM, { id, body: { decision: "reject" } });
    assert.equal(said(r), "200");
    assert.deepEqual((await pendingOf(ivy)).map((x) => [x.status, x.decided_by]), [["rejected", ADAM]]);
    assert.deepEqual(await membershipsOf(`cash${ivy}@golden.test`), []);
    const told = await cashNotices(admin, { type: "decided", requestId: id, actorId: ADAM, confirmed: false, ...club });
    assert.deepEqual(told.map((n) => [n.to, n.input.type]), [[ivy, "cashRejected"]]);
    // They can ask again.
    assert.equal(said(await openAsk(ivy, { kind: "join", plan: "monthly", day: "wednesday" })), "200");
    // A member suspended since hears nothing.
    await admin.query(`INSERT INTO player_suspensions (player_id, scope, reason_code) VALUES ($1, 'social', 'spam')`, [ivy]);
    assert.deepEqual(await cashNotices(admin, { type: "decided", requestId: id, actorId: ADAM, confirmed: false, ...club }), []);
  });

  test("a member changing or cancelling tells the owners and admins (Inbox only), never the member themselves", async () => {
    const { cashNotices } = await import("../lib/membership-cash/notify.ts");
    const cancel = await cashNotices(admin, { type: "changed", change: "cancel", plan: "monthly", day: "friday", from: "2026-12-25", actorId: MIA, ...club });
    assert.deepEqual(cancel.map((n) => n.to).sort(), [OLIVIA, ADAM]);
    assert.equal(cancel[0].input.type, "membershipChange");
    assert.equal(cancel[0].input.push, false, "nothing to answer: the Inbox only");
    assert.equal(cancel[0].input.title, "Mia G. cancelled their membership");
    assert.equal(cancel[0].input.body, "Monthly · Fridays. It won't renew; last day Fri 25 Dec.");
    const change = await cashNotices(admin, { type: "changed", change: "change", plan: "quarterly", day: "wednesday", from: "2026-12-30", actorId: MIA, ...club });
    assert.equal(change[0].input.body, "Now Quarterly · Wednesdays from Wed 30 Dec.");
    // An admin changing their own membership isn't told about it.
    assert.deepEqual((await cashNotices(admin, { type: "changed", change: "cancel", plan: "monthly", day: "friday", from: null, actorId: ADAM, ...club })).map((n) => n.to), [OLIVIA]);
  });
});
