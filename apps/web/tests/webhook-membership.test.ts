// A membership's first payment through the Stripe webhook (pre-release review).
//
// What these pin, each through the webhook route itself with Stripe's own
// signed events, against a real Postgres:
//
//  - "subscription updated (active)" can arrive BEFORE "invoice paid". It
//    must not activate a membership that is still waiting for its payment:
//    the invoice does that, and only then are the account linked and the
//    confirmation sent (once).
//  - The invoice names its subscription in two places, by Stripe API version:
//    `invoice.subscription` (older) and
//    `invoice.parent.subscription_details.subscription` (2025 "basil", the
//    version the SDK is pinned to). Both are read (lib/stripe-invoice.ts).
//  - A membership paid after its checkout hold lapsed, onto a play day that
//    has since filled, is still activated (they paid) and the admins are told.
//  - A Wolf Vision pass that can't be marked paid fails the delivery, so
//    Stripe sends it again; the event isn't remembered as handled.
//
// Needs Postgres (DATA_GUARD_TEST_URL's server). CI sets
// DATA_GUARD_REQUIRE_DB=1, so it can't be skipped silently.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import Stripe from "stripe";
import { migrate } from "../scripts/db/migrate.mjs";
import { invoiceSubscriptionId, invoiceSubscriptionMetadata } from "../lib/stripe-invoice.ts";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `webhook_membership_${process.pid}`;
const WEBHOOK_SECRET = "whsec_webhook_membership_test";

test("an invoice's subscription is read from either shape Stripe sends", () => {
  const meta = { plan: "monthly", day: "friday" };
  // 2025 "basil": under parent.subscription_details, as an id or an expanded object.
  assert.equal(invoiceSubscriptionId({ parent: { subscription_details: { subscription: "sub_new", metadata: meta } } }), "sub_new");
  assert.equal(invoiceSubscriptionId({ parent: { subscription_details: { subscription: { id: "sub_obj" }, metadata: meta } } }), "sub_obj");
  assert.deepEqual(invoiceSubscriptionMetadata({ parent: { subscription_details: { subscription: "sub_new", metadata: meta } } }), meta);
  // Older API versions: on the invoice itself.
  assert.equal(invoiceSubscriptionId({ subscription: "sub_old" }), "sub_old");
  assert.equal(invoiceSubscriptionId({ subscription: { id: "sub_old_obj" } }), "sub_old_obj");
  assert.deepEqual(invoiceSubscriptionMetadata({ subscription: "sub_old", subscription_details: { metadata: meta } }), meta);
  // Not a subscription's invoice (a cash invoice, a one-off).
  assert.equal(invoiceSubscriptionId({}), null);
  assert.equal(invoiceSubscriptionId({ subscription: null, parent: { subscription_details: null } }), null);
  assert.equal(invoiceSubscriptionMetadata({ parent: null }), null);
});

describe("a membership's first payment, through the webhook", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  let c: pg.Client;
  let lib: typeof import("../lib/db.ts");
  let database: typeof import("../lib/database.ts");
  let effects: typeof import("../lib/side-effects.ts");
  let POST: (request: Request) => Promise<Response>;
  const KEYS = ["DATABASE_DRIVER", "POSTGRES_URL", "STRIPE_WEBHOOK_SECRET", "STRIPE_SECRET_KEY", "VERCEL_ENV", "EMAIL_FROM", "RESEND_API_KEY", "ALERT_ADMIN_EMAILS"] as const;
  const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  const ADMINS = "admins@hook.test";
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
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
    process.env.DATABASE_DRIVER = "postgres";
    process.env.POSTGRES_URL = urlFor(NAME);
    process.env.STRIPE_WEBHOOK_SECRET = WEBHOOK_SECRET;
    process.env.STRIPE_SECRET_KEY = "sk_test_webhook_membership";
    delete process.env.VERCEL_ENV; // not production: email is captured, never sent
    process.env.EMAIL_FROM = "Club <club@hook.test>";
    process.env.RESEND_API_KEY = "re_captured_never_sent";
    process.env.ALERT_ADMIN_EMAILS = ADMINS;
    database = await import("../lib/database.ts");
    lib = await import("../lib/db.ts");
    effects = await import("../lib/side-effects.ts");
    ({ POST } = await import("../app/api/stripe-webhook/route.ts"));
  });
  after(async () => {
    await database?.closeDatabase();
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
    await c?.end();
    const admin = new pg.Client({ connectionString: urlFor("postgres") });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await admin.end();
  });

  const stripe = new Stripe("sk_test_webhook_membership");
  const deliver = (event: object) => {
    const body = JSON.stringify(event);
    return POST(new Request("http://localhost/api/stripe-webhook", {
      method: "POST",
      body,
      headers: { "stripe-signature": stripe.webhooks.generateTestHeaderString({ payload: body, secret: WEBHOOK_SECRET }) },
    }));
  };
  let n = 0;
  const event = (type: string, object: object) => ({ id: `evt_wm_${++n}`, object: "event", type, data: { object } });
  const subUpdated = (sub: string, status: string, cancel = false) =>
    event("customer.subscription.updated", { id: sub, object: "subscription", status, cancel_at_period_end: cancel, metadata: {} });
  /** The invoice as the pinned API version sends it: the subscription under `parent`. */
  const invoicePaid = (sub: string, reason = "subscription_create", id = `in_${sub}`) =>
    event("invoice.payment_succeeded", { id, object: "invoice", customer: `cus_${sub}`, billing_reason: reason, metadata: {}, parent: { type: "subscription_details", subscription_details: { subscription: sub, metadata: { plan: "monthly", day: "friday" } } } });
  /** The same invoice as older API versions send it. */
  const invoicePaidOldShape = (sub: string) =>
    event("invoice.payment_succeeded", { id: `in_${sub}`, object: "invoice", customer: `cus_${sub}`, billing_reason: "subscription_create", metadata: {}, subscription: sub });

  const member = async (email: string, start: string, opts: { status?: string; sub?: string; pi?: string; age?: string; recurring?: boolean } = {}) =>
    (await c.query(
      `INSERT INTO memberships (email, plan, day, first_name, last_name, period_start, period_end, recurring, status, stripe_subscription_id, stripe_payment_intent_id, created_at)
       VALUES ($1, 'monthly', 'friday', 'Mia', 'Member', $2::date, $2::date + 27, $3, $4, $5, $6, NOW() - $7::interval) RETURNING id`,
      [email, start, opts.recurring ?? true, opts.status ?? "pending", opts.sub ?? null, opts.pi ?? null, opts.age ?? "0 minutes"],
    )).rows[0].id as number;
  const row = async (id: number) => (await c.query(`SELECT status, cancel_at_period_end, period_end::text AS period_end FROM memberships WHERE id = $1`, [id])).rows[0] as { status: string; cancel_at_period_end: boolean; period_end: string };
  const mailTo = (to: string) => effects.capturedOutbox().filter((m) => m.to.includes(to));
  const confirmations = (to: string) => mailTo(to).map((m) => m.subject);

  test("'subscription updated' before 'invoice paid': the membership waits for the invoice, then is confirmed once", async () => {
    const email = "early-update@hook.test";
    const id = await member(email, "2031-06-06", { sub: "sub_early" });
    effects.clearCapturedOutbox();

    assert.equal((await deliver(subUpdated("sub_early", "active"))).status, 200);
    assert.equal((await row(id)).status, "pending", "the update alone doesn't activate an unpaid membership");
    assert.deepEqual(confirmations(email), []);

    assert.equal((await deliver(invoicePaid("sub_early"))).status, 200);
    assert.equal((await row(id)).status, "active");
    assert.equal(confirmations(email).length, 1, `one confirmation email, got: ${confirmations(email).join(" | ")}`);
    const player = (await c.query(`SELECT stripe_customer_id FROM players WHERE lower(email) = $1`, [email])).rows[0];
    assert.equal(player?.stripe_customer_id, "cus_sub_early", "the account is linked to the Stripe customer");

    // Both again, as Stripe may: nothing more is sent.
    assert.equal((await deliver(subUpdated("sub_early", "active"))).status, 200);
    assert.equal((await deliver(invoicePaid("sub_early"))).status, 200);
    assert.equal((await row(id)).status, "active");
    assert.equal(confirmations(email).length, 1);
  });

  test("'subscription updated' still mirrors every other change", async () => {
    // A waiting membership: the cancel flag is mirrored, and a status other than active is too.
    const waiting = await member("waiting@hook.test", "2031-07-11", { sub: "sub_waiting" });
    assert.equal((await deliver(subUpdated("sub_waiting", "active", true))).status, 200);
    assert.deepEqual(await row(waiting).then((r) => [r.status, r.cancel_at_period_end]), ["pending", true]);
    assert.equal((await deliver(subUpdated("sub_waiting", "incomplete_expired"))).status, 200);
    assert.equal((await row(waiting)).status, "incomplete_expired");

    // A member whose card failed and then went through: back to active, as before.
    const overdue = await member("overdue@hook.test", "2031-08-15", { sub: "sub_overdue", status: "past_due" });
    assert.equal((await deliver(subUpdated("sub_overdue", "active"))).status, 200);
    assert.equal((await row(overdue)).status, "active");
    assert.equal((await deliver(subUpdated("sub_overdue", "past_due", true))).status, 200);
    assert.deepEqual(await row(overdue).then((r) => [r.status, r.cancel_at_period_end]), ["past_due", true]);
    // A free month from an admin (a trial) reads as active.
    assert.equal((await deliver(subUpdated("sub_overdue", "trialing"))).status, 200);
    assert.equal((await row(overdue)).status, "active");
  });

  test("the invoice in the older shape (invoice.subscription) activates and confirms too", async () => {
    const email = "old-shape@hook.test";
    const id = await member(email, "2031-09-19", { sub: "sub_oldshape" });
    effects.clearCapturedOutbox();
    assert.equal((await deliver(invoicePaidOldShape("sub_oldshape"))).status, 200);
    assert.equal((await row(id)).status, "active");
    assert.equal(confirmations(email).length, 1);
  });

  test("a renewal invoice in the pinned shape extends the membership by one cycle, once", async () => {
    const id = await member("renews@hook.test", "2031-10-24", { sub: "sub_renews", status: "active" });
    const before = (await row(id)).period_end;
    assert.equal((await deliver(invoicePaid("sub_renews", "subscription_cycle", "in_renewal_1"))).status, 200);
    assert.equal((await deliver(invoicePaid("sub_renews", "subscription_cycle", "in_renewal_1"))).status, 200);
    const after = (await row(id)).period_end;
    const days = (Date.parse(`${after}T00:00:00Z`) - Date.parse(`${before}T00:00:00Z`)) / 86_400_000;
    assert.ok(days >= 28 && days <= 31, `one cycle added, got ${days} days`);
  });

  test("paid after the hold lapsed, onto a day that has since filled: activated, and the admins are told", async () => {
    const date = "2032-01-02"; // a Friday
    await lib.ensureSession(date);
    const email = "late-payer@hook.test";
    const id = await member(email, date, { pi: "pi_late_member", recurring: false, age: "3 hours" });
    // The hold is over, so casual players take every place, including theirs.
    let casual = 0;
    while ((await lib.reserveBookingSlotOnce(date, { firstName: "Casey", lastName: "Casual", email: `c${casual}@hook.test`, paymentIntentId: `pi_fill_${casual}` })) === "reserved") casual++;
    assert.ok(casual > 2 && casual < 200, `the day holds ${casual}`);
    effects.clearCapturedOutbox();

    const paid = event("payment_intent.succeeded", { id: "pi_late_member", object: "payment_intent", amount: 5000, currency: "nzd", receipt_email: null, customer: null, metadata: { type: "membership" } });
    assert.equal((await deliver(paid)).status, 200);
    assert.equal((await row(id)).status, "active", "they paid: the membership is theirs");
    assert.equal(confirmations(email).length, 1);
    const alerts = mailTo(ADMINS);
    assert.equal(alerts.length, 1, `one alert to the admins, got: ${alerts.map((m) => m.subject).join(" | ")}`);
    assert.match(alerts[0].subject, /over capacity/i);
    assert.match(alerts[0].html, /late-payer@hook\.test/);
  });

  test("paid inside the hold: no alert", async () => {
    const date = "2032-02-06"; // a Friday
    await lib.ensureSession(date);
    const id = await member("on-time@hook.test", date, { pi: "pi_on_time", recurring: false });
    effects.clearCapturedOutbox();
    const paid = event("payment_intent.succeeded", { id: "pi_on_time", object: "payment_intent", amount: 5000, currency: "nzd", receipt_email: null, customer: null, metadata: { type: "membership" } });
    assert.equal((await deliver(paid)).status, 200);
    assert.equal((await row(id)).status, "active");
    assert.deepEqual(mailTo(ADMINS).map((m) => m.subject), []);
  });

  test("a Wolf Vision pass that can't be marked paid fails the delivery and isn't remembered, so Stripe's retry does the work", async () => {
    const player = (await c.query(`INSERT INTO players (email, first_name, last_name) VALUES ('vision@hook.test', 'Vi', 'Sion') RETURNING id`)).rows[0].id as number;
    const pass = (await c.query(`INSERT INTO wv_passes (player_id, kind, status, amount_cents, stripe_session) VALUES ($1, 'upload', 'pending', 200, 'cs_vision_1') RETURNING id`, [player])).rows[0].id as number;
    const done = event("checkout.session.completed", { id: "cs_vision_1", object: "checkout.session", payment_status: "paid", metadata: { type: "wolf_vision" } });
    const handled = async () => (await c.query(`SELECT count(*)::int AS n FROM stripe_events WHERE event_id = $1`, [done.id])).rows[0].n as number;

    // The database refuses (the table is away for a moment).
    await c.query(`ALTER TABLE wv_passes RENAME TO wv_passes_away`);
    try {
      const failed = await deliver(done).then((r) => r.status, () => 500);
      assert.equal(failed, 500, "Stripe is told the delivery failed");
    } finally {
      await c.query(`ALTER TABLE wv_passes_away RENAME TO wv_passes`);
    }
    assert.equal(await handled(), 0, "not remembered as handled");

    // Stripe's retry.
    assert.equal((await deliver(done)).status, 200);
    assert.equal((await c.query(`SELECT status FROM wv_passes WHERE id = $1`, [pass])).rows[0].status, "paid");
    assert.equal(await handled(), 1);
  });
});

if (!BASE_URL && REQUIRE_DB) {
  test("the membership webhook tests are required in CI", () => assert.fail("DATA_GUARD_REQUIRE_DB=1 but DATA_GUARD_TEST_URL is not set"));
}
