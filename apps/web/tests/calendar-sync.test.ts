// "Sync calendar now" on Play days and the nightly cron share
// syncCalendarForClub (lib/calendar-sync.ts): a play day per calendar event,
// and a count of the ones that are new.
//
// Needs Postgres (DATA_GUARD_TEST_URL's server). CI sets
// DATA_GUARD_REQUIRE_DB=1, so it can't be skipped silently.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { migrate } from "../scripts/db/migrate.mjs";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `calendar_sync_${process.pid}`;

describe("calendar sync", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  let c: pg.Client;
  let sync: typeof import("../lib/calendar-sync.ts");
  let database: typeof import("../lib/database.ts");
  const KEYS = ["DATABASE_DRIVER", "POSTGRES_URL", "VERCEL_ENV"] as const;
  const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const event = (id: string, date: string, summary = "Play night") => ({
    id,
    summary,
    start: `${date}T19:30:00+13:00`,
    end: `${date}T21:30:00+13:00`,
    location: "Pioneer Stadium",
  });
  const sessionRow = async (date: string) => (await c.query(`SELECT * FROM sessions WHERE date = $1`, [date])).rows[0];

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
    delete process.env.VERCEL_ENV;
    database = await import("../lib/database.ts");
    sync = await import("../lib/calendar-sync.ts");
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

  test("a new calendar event becomes a play day, and is counted as added", async () => {
    const result = await sync.syncCalendarForClub(async () => [event("ev-a", "2031-06-04"), event("ev-b", "2031-06-06")]);
    assert.deepEqual(result, { eventsFound: 2, added: 2 });
    assert.equal((await sessionRow("2031-06-04"))?.google_event_id, "ev-a");
    assert.equal((await sessionRow("2031-06-06"))?.calendar_summary, "Play night");
  });

  test("syncing again adds nothing, and keeps an admin's court change", async () => {
    await c.query(`UPDATE sessions SET courts = 3 WHERE date = '2031-06-04'`);
    const result = await sync.syncCalendarForClub(async () => [event("ev-a", "2031-06-04", "Renamed"), event("ev-b", "2031-06-06")]);
    assert.deepEqual(result, { eventsFound: 2, added: 0 });
    const row = await sessionRow("2031-06-04");
    assert.equal(row.courts, 3, "a resync never clobbers the admin's courts");
    assert.equal(row.calendar_summary, "Renamed", "but the calendar's own details are refreshed");
  });

  test("only the day that is new counts as added", async () => {
    const result = await sync.syncCalendarForClub(async () => [event("ev-a", "2031-06-04"), event("ev-c", "2031-06-11")]);
    assert.deepEqual(result, { eventsFound: 2, added: 1 });
  });

  test("an empty calendar finds nothing and adds nothing", async () => {
    assert.deepEqual(await sync.syncCalendarForClub(async () => []), { eventsFound: 0, added: 0 });
  });

  test("a failing calendar read throws, and leaves the play days alone", async () => {
    await assert.rejects(
      sync.syncCalendarForClub(async () => {
        throw new Error("Google Calendar API error: 403");
      }),
      /403/,
    );
    assert.ok(await sessionRow("2031-06-04"));
  });
});
