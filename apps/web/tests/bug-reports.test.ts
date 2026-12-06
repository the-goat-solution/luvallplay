// Report a problem from the app (migration 0060): the report is kept, platform staff are the ones told, and only they
// can list or close it. Words and what the app adds are bounded by the table's own checks.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { migrate } from "../scripts/db/migrate.mjs";
import { alertPlatformStaff, alertText, cleanScreen, fileBugReport, listBugReports, platformStaffEmails, setBugReportStatus } from "../lib/bug-reports.ts";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const NAME = `bug_reports_${process.pid}`;
const urlFor = (db: string) => {
  const u = new URL(BASE_URL!);
  u.pathname = `/${db}`;
  return u.toString();
};

test("the screen is kept as a path: no query string, no hash, never a non-path", () => {
  assert.equal(cleanScreen("/community/posts/12?x=secret#top"), "/community/posts/12");
  assert.equal(cleanScreen("https://evil.test/x"), null);
  assert.equal(cleanScreen(""), null);
  assert.equal(cleanScreen(null), null);
  assert.equal(cleanScreen(`/${"a".repeat(300)}`)!.length, 200);
});

test("the email names the report, the system, the build and the screen, and carries their words", () => {
  const t = alertText(7, { kind: "error", message: "  It says 500  ", screen: "/inbox?a=1", build: "abc123", platform: "ios" }, "Linh");
  assert.equal(t.subject, "Error report #7 (iPhone)");
  assert.match(t.lines[0], /Linh reported a problem on iPhone, build abc123, on \/inbox\./);
  assert.ok(!t.lines[0].includes("a=1"));
  assert.equal(t.lines[1], "It says 500");
});

describe("bug_reports", { skip: !BASE_URL ? "set DATA_GUARD_TEST_URL" : false }, () => {
  let c: pg.Client;
  const db = { query: (text: string, params?: unknown[]) => c.query(text, params as unknown[]) };
  before(async () => {
    const admin = new pg.Client({ connectionString: urlFor("postgres") });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${NAME}`);
    await admin.end();
    c = new pg.Client({ connectionString: urlFor(NAME) });
    await c.connect();
    await migrate(c, { log: () => {} });
    await c.query(
      `INSERT INTO players (id, email, first_name) VALUES (1, 'staff@x.test', 'Sam'), (2, 'gone@x.test', 'Gone'), (3, 'pat@x.test', 'Pat')`,
    );
    await c.query(`UPDATE players SET deleted_at = now() WHERE id = 2`);
    await c.query(`INSERT INTO platform_admins (player_id) VALUES (1), (2)`);
  });
  after(async () => {
    await c?.end();
    const admin = new pg.Client({ connectionString: urlFor("postgres") });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await admin.end();
  });

  test("a report is kept with what the app knew, and listed open for platform staff", async () => {
    const id = await fileBugReport(db, 3, { kind: "bug", message: "  The map is blank  ", screen: "/clubs/find?x=1", build: "b1", platform: "android" });
    const open = await listBugReports(db, "open");
    assert.equal(open.length, 1);
    assert.deepEqual(
      { id: open[0].id, kind: open[0].kind, message: open[0].message, screen: open[0].screen, build: open[0].build, platform: open[0].platform, status: open[0].status },
      { id, kind: "bug", message: "The map is blank", screen: "/clubs/find", build: "b1", platform: "android", status: "open" },
    );
    assert.deepEqual(open[0].reporter, { id: 3, name: "Pat", email: "pat@x.test" });
  });

  test("the table refuses words that are too short or too long, and an unknown kind or system", async () => {
    await assert.rejects(fileBugReport(db, 3, { kind: "bug", message: "no", platform: "ios" }), /bug_reports_message_check/);
    await assert.rejects(fileBugReport(db, 3, { kind: "bug", message: "x".repeat(2001), platform: "ios" }), /bug_reports_message_check/);
    await assert.rejects(fileBugReport(db, 3, { kind: "idea" as never, message: "something odd", platform: "ios" }), /bug_reports_kind_check/);
    await assert.rejects(fileBugReport(db, 3, { kind: "bug", message: "something odd", platform: "windows" as never }), /bug_reports_platform_check/);
  });

  test("only platform staff with an open account are told", async () => {
    assert.deepEqual(await platformStaffEmails(db), ["staff@x.test"]);
  });

  test("telling staff with no email set up sends nothing and does not fail", async () => {
    const before = { k: process.env.RESEND_API_KEY, f: process.env.EMAIL_FROM };
    delete process.env.RESEND_API_KEY;
    delete process.env.EMAIL_FROM;
    try {
      await alertPlatformStaff(db, 1, 3, { kind: "bug", message: "The map is blank", platform: "ios" });
    } finally {
      if (before.k) process.env.RESEND_API_KEY = before.k;
      if (before.f) process.env.EMAIL_FROM = before.f;
    }
  });

  test("closing a report moves it to the closed list and opening it again brings it back; an unknown number is refused", async () => {
    const [r] = await listBugReports(db, "open");
    assert.equal(await setBugReportStatus(db, r.id, "done", 1), true);
    assert.equal((await listBugReports(db, "open")).length, 0);
    const done = await listBugReports(db, "done");
    assert.equal(done[0].id, r.id);
    assert.ok(done[0].handledAt);
    assert.equal(await setBugReportStatus(db, r.id, "open", 1), true);
    assert.equal((await listBugReports(db, "open")).length, 1);
    assert.equal(await setBugReportStatus(db, 999999, "done", 1), false);
  });
});
