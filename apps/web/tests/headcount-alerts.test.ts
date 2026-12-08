// The headcount alert is recorded as sent only once it has been sent
// (pre-release review).
//
// The cron (app/api/cron/headcount-alerts) keeps one row per play day, the
// last state it alerted for, so the admins are told once per change. It used
// to save that row BEFORE sending the email: a send that then failed was
// never tried again, and the admins never heard about a play day that was
// short of players. This runs the route against a real Postgres, with a send
// that fails and then one that works.
//
// Needs Postgres (DATA_GUARD_TEST_URL's server). CI sets
// DATA_GUARD_REQUIRE_DB=1, so it can't be skipped silently.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { migrate } from "../scripts/db/migrate.mjs";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `headcount_alerts_${process.pid}`;

describe("the headcount alert", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  let c: pg.Client;
  let database: typeof import("../lib/database.ts");
  let effects: typeof import("../lib/side-effects.ts");
  let GET: (request: Request) => Promise<Response>;
  const KEYS = ["DATABASE_DRIVER", "POSTGRES_URL", "VERCEL_ENV", "EMAIL_FROM", "RESEND_API_KEY", "ALERT_ADMIN_EMAILS", "CRON_SECRET"] as const;
  const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  const originalError = console.error;
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const run = () => GET(new Request("http://localhost/api/cron/headcount-alerts", { headers: { authorization: "Bearer cron-test" } }));
  const states = async () => (await c.query(`SELECT state FROM session_alert_state`)).rows.map((r) => r.state as string);
  const alerts = () => effects.capturedOutbox().filter((m) => m.to.includes("admins@headcount.test")).map((m) => m.subject);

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
    delete process.env.VERCEL_ENV; // not production: email is captured, never sent
    process.env.EMAIL_FROM = "Club <club@headcount.test>";
    process.env.ALERT_ADMIN_EMAILS = "admins@headcount.test";
    process.env.CRON_SECRET = "cron-test";
    database = await import("../lib/database.ts");
    effects = await import("../lib/side-effects.ts");
    ({ GET } = await import("../app/api/cron/headcount-alerts/route.ts"));
    // One play day on the calendar in the next few days, with nobody signed up: "under".
    await c.query(`INSERT INTO sessions (date, max_spots, booked_spots, courts, google_event_id) VALUES (CURRENT_DATE + 2, 12, 0, 2, 'evt_headcount')`);
  });
  after(async () => {
    console.error = originalError;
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

  test("a send that fails leaves nothing recorded, so the next run sends it; then it is sent once", async () => {
    effects.clearCapturedOutbox();
    // The email can't be sent (no key for the email service).
    delete process.env.RESEND_API_KEY;
    console.error = () => {};
    try {
      assert.equal((await run()).status, 500, "the scheduler sees the failure");
    } finally {
      console.error = originalError;
    }
    assert.deepEqual(await states(), [], "not recorded as alerted");
    assert.deepEqual(alerts(), []);

    // The next run: it goes out, and only now is it recorded.
    process.env.RESEND_API_KEY = "re_captured_never_sent";
    assert.equal((await run()).status, 200);
    assert.equal(alerts().length, 1, `one alert, got: ${alerts().join(" | ")}`);
    assert.match(alerts()[0], /Low headcount/);
    const sent = effects.capturedOutbox().find((m) => m.to.includes("admins@headcount.test"));
    assert.equal(sent?.from, "Club <club@headcount.test>", "from EMAIL_FROM, like every other email");
    assert.deepEqual(await states(), ["under"]);

    // And not again while nothing changes.
    assert.equal((await run()).status, 200);
    assert.equal(alerts().length, 1);
  });
});

test("the alert comes from EMAIL_FROM: no sender of its own, never Resend's sandbox address", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../lib/notify.ts", import.meta.url), "utf8");
  assert.doesNotMatch(src, /ALERT_FROM_EMAIL|resend\.dev|threewolvesbadminton\.com/);
});

test("a Resend refusal is reported with its message, and no email address", async () => {
  const { resendErrorText } = await import("../lib/notify.ts");
  assert.equal(
    resendErrorText({ name: "validation_error", message: "You can only send testing emails to your own email address (someone@example.com)." }),
    "validation_error: You can only send testing emails to your own email address ([address]).",
  );
  assert.equal(resendErrorText(null), "error");
});

if (!BASE_URL && REQUIRE_DB) {
  test("the headcount alert tests are required in CI", () => assert.fail("DATA_GUARD_REQUIRE_DB=1 but DATA_GUARD_TEST_URL is not set"));
}
