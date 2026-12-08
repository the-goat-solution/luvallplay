// The automatic cutover against a real Postgres: where members use their
// account (lib/surface-seen.ts, once a day per place), the 60% figure, who the
// two member emails go to (once each, never to someone who turned club emails
// off or already uses the app), and the daily run (lib/cutover-run.ts): one
// stage, an audit row, the platform admins told, a dry run that sends
// nothing, a failed send given back, one run at a time, and the stored stage
// read back by the rest of the website (lib/cutover-state.ts).
//
// Needs Postgres (DATA_GUARD_TEST_URL's server). CI sets
// DATA_GUARD_REQUIRE_DB=1, so it can't be skipped silently. The email
// wording and the place a call comes from are tested without a database at
// the end.
import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { migrate } from "../scripts/db/migrate.mjs";
import { surfaceForOrigin, dayIn } from "../lib/surface-seen.ts";
import { renderCutoverEmail, cutoverReplyTo, cutoverFrom, cutoverDay, resendSaysNotNow, classifyResendError, CutoverEmailRateLimited, CutoverEmailRecipientError } from "../lib/cutover-emails.ts";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `cutover_run_${process.pid}`;
const APP = "https://app.luvallplay.example";
const TZ = "Pacific/Auckland";
// 8:45 in Christchurch on Thu 17 Dec 2026 (NZDT, UTC+13).
const THU_17_DEC = new Date("2026-12-16T19:45:00Z");

describe("the cutover job, against Postgres", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  let c: pg.Client;
  let seen: typeof import("../lib/surface-seen.ts");
  let run: typeof import("../lib/cutover-run.ts");
  let state: typeof import("../lib/cutover-state.ts");
  let database: typeof import("../lib/database.ts");
  let tenantId: number;
  let otherTenant: number;
  const KEYS = ["DATABASE_DRIVER", "POSTGRES_URL", "PLAYER_APP_URL", "PLAYER_APP_STAGE", "VERCEL_ENV", "TENANT_SLUG"] as const;
  const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  let n = 0;
  async function member(opts: { lang?: "en" | "vi"; tenant?: number; emailOff?: boolean; deleted?: boolean; status?: "active" | "disabled" } = {}): Promise<number> {
    const { rows } = await c.query(`INSERT INTO players (email, first_name, lang, deleted_at) VALUES ($1, $2, $3, $4) RETURNING id`, [
      `m${++n}@cutover.test`,
      `M${n}`,
      opts.lang ?? "en",
      opts.deleted ? new Date().toISOString() : null,
    ]);
    const id = Number(rows[0].id);
    await c.query(`INSERT INTO club_members (tenant_id, user_id, role, status) VALUES ($1, $2, 'member', $3)`, [opts.tenant ?? tenantId, id, opts.status ?? "active"]);
    if (opts.emailOff) await c.query(`INSERT INTO notify_channels (player_id, email, inapp) VALUES ($1, false, true)`, [id]);
    return id;
  }
  const seenIn = (id: number, detail: string, daysAgo = 1, from: Date = new Date()) =>
    c.query(`INSERT INTO player_events (player_id, event, detail, created_at) VALUES ($1, 'surface_seen', $2, $4::timestamptz - $3 * interval '1 day')`, [id, detail, daysAgo, from.toISOString()]);

  type Sent = { to: string; kind: string; date: string | null; key?: string };
  function deps(over: Partial<import("../lib/cutover-run.ts").RunDeps> = {}, sent: Sent[] = [], admin: string[] = []): import("../lib/cutover-run.ts").RunDeps {
    return {
      db: c,
      clubSlug: "three-wolves",
      now: THU_17_DEC,
      env: { PLAYER_APP_URL: APP, PLAYER_APP_CUTOVER_START: "2026-12-16", CUTOVER_EMAILS: "send" },
      timeZone: TZ,
      playWeekdays: [3, 5],
      storeLinks: true,
      batch: 40,
      sendMember: async (to, kind, date, opts) => {
        sent.push({ to: to.email, kind, date, key: opts.idempotencyKey });
      },
      notifyAdmins: async (subject) => {
        admin.push(subject);
      },
      log: () => {},
      pause: async () => {},
      ...over,
    };
  }

  before(async () => {
    assert.ok(BASE_URL, "DATA_GUARD_TEST_URL must be set (DATA_GUARD_REQUIRE_DB=1)");
    const a = new pg.Client({ connectionString: urlFor("postgres") });
    await a.connect();
    await a.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await a.query(`CREATE DATABASE ${NAME}`);
    await a.end();
    c = new pg.Client({ connectionString: urlFor(NAME) });
    await c.connect();
    await migrate(c, { log: () => {} });
    tenantId = Number((await c.query(`SELECT id FROM tenants WHERE slug = 'three-wolves'`)).rows[0].id);
    otherTenant = Number(
      (
        await c.query(`INSERT INTO tenants (slug, name, status, country, region, timezone, currency, languages, sports, payment_mode, incorporated, stripe_status, bank_details, theme, terms)
                       SELECT 'club-b', 'Club B', status, country, region, timezone, currency, languages, sports, payment_mode, incorporated, 'none', '{}'::jsonb, theme, terms FROM tenants ORDER BY id LIMIT 1 RETURNING id`)
      ).rows[0].id,
    );
    process.env.DATABASE_DRIVER = "postgres";
    process.env.POSTGRES_URL = urlFor(NAME);
    process.env.TENANT_SLUG = "three-wolves";
    delete process.env.VERCEL_ENV;
    delete process.env.PLAYER_APP_STAGE;
    process.env.PLAYER_APP_URL = APP;
    database = await import("../lib/database.ts");
    seen = await import("../lib/surface-seen.ts");
    run = await import("../lib/cutover-run.ts");
    state = await import("../lib/cutover-state.ts");
  });
  after(async () => {
    await database?.closeDatabase();
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
    await c?.end();
    const a = new pg.Client({ connectionString: urlFor("postgres") });
    await a.connect();
    await a.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await a.end();
  });
  beforeEach(async () => {
    await c.query(`DELETE FROM player_events`);
    await c.query(`DELETE FROM club_settings WHERE key = 'player_app_cutover'`);
    await c.query(`DELETE FROM admin_audit_log WHERE action LIKE 'cutover.%'`);
    seen.forgetSurfaceMemo();
    state.forgetStoredCutoverStage();
  });

  test("where a member was seen: one row per place per club day, nothing else", async () => {
    const id = await member();
    const morning = new Date("2026-12-16T19:00:00Z"); // Thu 17 Dec, 8:00 NZDT
    const evening = new Date("2026-12-17T09:00:00Z"); // Thu 17 Dec, 22:00 NZDT
    const nextDay = new Date("2026-12-17T12:00:00Z"); // Fri 18 Dec, 01:00 NZDT
    assert.equal(await seen.recordSurface(c, id, "app_ios", { timeZone: TZ, now: morning }), true);
    assert.equal(await seen.recordSurface(c, id, "app_ios", { timeZone: TZ, now: evening }), false, "remembered by this instance");
    seen.forgetSurfaceMemo();
    assert.equal(await seen.recordSurface(c, id, "app_ios", { timeZone: TZ, now: evening }), false, "already in the database for the day");
    assert.equal(await seen.recordSurface(c, id, "web_profile", { timeZone: TZ, now: evening }), true, "another place");
    assert.equal(await seen.recordSurface(c, id, "app_ios", { timeZone: TZ, now: nextDay }), true, "the next club day");
    const { rows } = await c.query(`SELECT event, detail FROM player_events WHERE player_id = $1 ORDER BY id`, [id]);
    assert.deepEqual(rows, [
      { event: "surface_seen", detail: "app_ios" },
      { event: "surface_seen", detail: "web_profile" },
      { event: "surface_seen", detail: "app_ios" },
    ]);
    assert.equal(dayIn(TZ, nextDay), "2026-12-18");
  });

  test("recording never throws, even when the database refuses", async () => {
    const broken = { query: async () => Promise.reject(new Error("down")) };
    assert.equal(await seen.recordSurface(broken, 1, "app_web", { timeZone: TZ }), false);
  });

  test("the 60% figure: the club's active members seen anywhere (or signed in) in 30 days, and those in the app", async () => {
    await c.query(`DELETE FROM club_members`);
    const inApp = [await member(), await member(), await member()];
    const webOnly = await member();
    const signedInOnly = await member();
    const stale = await member();
    const elsewhere = await member({ tenant: otherTenant });
    const disabled = await member({ status: "disabled" });
    for (const id of inApp) await seenIn(id, "app_android");
    await seenIn(inApp[0], "web_profile");
    await seenIn(webOnly, "web_profile");
    await c.query(`INSERT INTO player_sessions (player_id, token_hash, expires_at, last_seen_at) VALUES ($1, 'h-signed-in', now() + interval '1 day', now() - interval '2 days')`, [signedInOnly]);
    await seenIn(stale, "app_ios", 31);
    await seenIn(elsewhere, "app_ios");
    await seenIn(disabled, "app_ios");
    assert.deepEqual(await seen.cutoverUsage(c, "three-wolves", new Date()), { active: 5, inApp: 3 });
  });

  test("who is emailed: active members with an email, club emails on, not yet emailed, not already in the app", async () => {
    await c.query(`DELETE FROM club_members`);
    const a = await member({ lang: "vi" });
    const b = await member();
    await member({ emailOff: true });
    await member({ deleted: true });
    await member({ tenant: otherTenant });
    const appUser = await member();
    await seenIn(appUser, "app_web");
    const list = await run.listCutoverRecipients(c, "three-wolves", "invite", 10, new Date());
    assert.deepEqual(list.map((r) => r.id), [a, b]);
    assert.equal(list[0].lang, "vi");
    assert.equal(await run.countCutoverRecipients(c, "three-wolves", "invite", new Date()), 2);
  });

  test("a run on approval morning: stage 1, an audit row, the admins told, the invitation once to each member", async () => {
    await c.query(`DELETE FROM club_members`);
    const ids = [await member(), await member({ lang: "vi" }), await member()];
    const sent: Sent[] = [];
    const admin: string[] = [];
    const r = await run.runCutover(deps({ batch: 2 }, sent, admin));
    assert.ok(r.ran);
    assert.equal(r.advancedTo, 1);
    assert.equal(r.stage, 1);
    assert.deepEqual(r.emails.invite, { sent: 2, failed: 0, dryRun: 0, gaveUp: 0 });
    assert.deepEqual(sent.map((s) => s.key), [`cutover/three-wolves:invite/${ids[0]}`, `cutover/three-wolves:invite/${ids[1]}`], "one key per email per member, the same on every try");
    assert.deepEqual(sent.map((s) => s.kind), ["invite", "invite"]);
    assert.equal(admin.length, 1);
    assert.match(admin[0], /stage 1/);
    const audit = await c.query(`SELECT action, target, actor_kind, tenant_id FROM admin_audit_log WHERE action LIKE 'cutover.%'`);
    assert.deepEqual(audit.rows, [{ action: "cutover.stage", target: "stage 1", actor_kind: "system", tenant_id: tenantId }]);
    const stored = await state.readCutoverState(c, "three-wolves");
    assert.equal(stored.stage, 1);
    assert.deepEqual(stored.reached, { "1": "2026-12-17" });

    // The next morning: no second stage, the rest of the invitations, nobody twice.
    const sent2: Sent[] = [];
    const r2 = await run.runCutover(deps({ now: new Date("2026-12-17T19:45:00Z") }, sent2));
    assert.ok(r2.ran);
    assert.equal(r2.advancedTo, null);
    assert.equal(sent2.length, 1);
    const all = [...sent, ...sent2].map((s) => s.to).sort();
    assert.deepEqual(all, ids.map((_, i) => `m${n - 2 + i}@cutover.test`).sort());
    const again: Sent[] = [];
    await run.runCutover(deps({ now: new Date("2026-12-18T19:45:00Z") }, again));
    assert.equal(again.length, 0, "each member once");
  });

  test("a dry run moves to stage 1 but sends and records nothing", async () => {
    await c.query(`DELETE FROM club_members`);
    await member();
    const sent: Sent[] = [];
    const r = await run.runCutover(deps({ env: { PLAYER_APP_URL: APP, PLAYER_APP_CUTOVER_START: "2026-12-16" } }, sent));
    assert.ok(r.ran);
    assert.equal(r.advancedTo, 1);
    assert.deepEqual(r.emails.invite, { sent: 0, failed: 0, dryRun: 1, gaveUp: 0 });
    assert.equal(sent.length, 0);
    assert.equal((await c.query(`SELECT count(*)::int AS n FROM player_events WHERE event = 'cutover_email'`)).rows[0].n, 0);
  });

  test("a send that fails is given back and tried again the next run", async () => {
    await c.query(`DELETE FROM club_members`);
    await member();
    const r = await run.runCutover(deps({ sendMember: async () => Promise.reject(new Error("Resend refused")) }));
    assert.ok(r.ran && r.failed);
    assert.deepEqual(r.emails.invite, { sent: 0, failed: 0, dryRun: 0, gaveUp: 0 }, "a refusal that isn't about the address charges nobody a try");
    assert.equal((await c.query(`SELECT count(*)::int AS n FROM player_events WHERE event = 'cutover_email'`)).rows[0].n, 0);
    const sent: Sent[] = [];
    await run.runCutover(deps({ now: new Date("2026-12-17T19:45:00Z") }, sent));
    assert.equal(sent.length, 1);
  });

  test("after 3 failed tries a member is given up on (a 422 about their address), no longer counted as still to email, so one bad address can't hold stage 2 back", async () => {
    await c.query(`DELETE FROM club_members`);
    const bad = await member();
    const good = await member();
    const badEmail = `m${n - 1}@cutover.test`;
    const tries: string[] = [];
    const flaky = async (to: { email: string }) => {
      tries.push(to.email);
      if (to.email === badEmail) throw new CutoverEmailRecipientError("Resend refused the email: Invalid `to` field.");
    };
    let at = THU_17_DEC.getTime();
    const results = [];
    for (let i = 0; i < 4; i++) {
      results.push(await run.runCutover(deps({ now: new Date(at), sendMember: flaky })));
      at += 24 * 3600_000;
    }
    assert.deepEqual(tries.filter((e) => e === badEmail).length, 3, "three tries, then no more");
    assert.equal(tries.filter((e) => e !== badEmail).length, 1, "the good address once");
    assert.deepEqual(results.map((r) => (r.ran ? r.emails.invite.gaveUp : -1)), [0, 0, 1, 0]);
    assert.equal(await run.countCutoverRecipients(c, "three-wolves", "invite", new Date(at)), 0, "nobody left to email: the given-up member doesn't block");
    const failures = await c.query(`SELECT count(*)::int AS n FROM player_events WHERE player_id = $1 AND event = 'cutover_email_failed' AND detail = 'three-wolves:invite'`, [bad]);
    assert.equal(failures.rows[0].n, 3);
    assert.equal((await c.query(`SELECT count(*)::int AS n FROM player_events WHERE player_id = $1 AND event = 'cutover_email'`, [good])).rows[0].n, 1);
  });

  test("hold, the owner's hand, and no store links: nothing moves and nobody is emailed", async () => {
    await c.query(`DELETE FROM club_members`);
    await member();
    for (const env of [
      { PLAYER_APP_URL: APP, PLAYER_APP_CUTOVER_START: "2026-12-16", CUTOVER_EMAILS: "send", PLAYER_APP_CUTOVER: "hold" },
      { PLAYER_APP_URL: APP, PLAYER_APP_CUTOVER_START: "2026-12-16", CUTOVER_EMAILS: "send", PLAYER_APP_STAGE: "1" },
      { PLAYER_APP_CUTOVER_START: "2026-12-16", CUTOVER_EMAILS: "send" },
    ]) {
      const sent: Sent[] = [];
      const r = await run.runCutover(deps({ env }, sent));
      assert.ok(r.ran);
      assert.equal(r.advancedTo, null, JSON.stringify(env));
      assert.equal(sent.length, 0, JSON.stringify(env));
    }
    const r = await run.runCutover(deps({ storeLinks: false }));
    assert.ok(r.ran && r.advancedTo === null);
    assert.match(r.waiting.join(" "), /store links/);
    assert.equal((await state.readCutoverState(c, "three-wolves")).stage, 0);
  });

  // A run that dies after sending (a timeout): its last write never happens.
  const dyingAtTheEnd = () => ({
    query: (text: string, params?: unknown[]) =>
      /UPDATE club_settings SET value = \$3::jsonb, updated_at/.test(text) ? Promise.reject(new Error("timed out")) : c.query(text, params as unknown[]),
  });
  const LATER_SAME_DAY = new Date(THU_17_DEC.getTime() + 11 * 60_000);

  test("a run that dies after sending: the stage it moved is kept, and the next run moves nothing and emails nobody twice", async () => {
    await c.query(`DELETE FROM club_members`);
    for (let i = 0; i < 3; i++) await member();
    const sent: Sent[] = [];
    const admin: string[] = [];
    await assert.rejects(run.runCutover(deps({ db: dyingAtTheEnd() }, sent, admin)), /timed out/);
    assert.equal(sent.length, 3);
    assert.equal((await state.readCutoverState(c, "three-wolves")).stage, 1, "the decision was stored before acting on it");
    const again: Sent[] = [];
    const r = await run.runCutover(deps({ now: LATER_SAME_DAY }, again, admin));
    assert.ok(r.ran);
    assert.equal(r.advancedTo, null);
    assert.equal(again.length, 0);
    assert.equal(admin.length, 1, "the admins were told once");
    assert.equal((await c.query(`SELECT count(*)::int AS n FROM admin_audit_log WHERE action = 'cutover.stage'`)).rows[0].n, 1);
  });

  test("a run that dies after telling some members the day: the rest are told the same day, never a later one", async () => {
    await c.query(`DELETE FROM club_members`);
    // 10 of 13 recently active members use the app (77%); the 3 others are still to be told.
    const SAT_2_JAN = new Date("2027-01-01T19:45:00Z");
    for (let i = 0; i < 10; i++) await seenIn(await member(), "app_ios", 1, SAT_2_JAN);
    const web = [await member(), await member(), await member()];
    for (const id of web) {
      await seenIn(id, "web_profile", 1, SAT_2_JAN);
      await c.query(`INSERT INTO player_events (player_id, event, detail) VALUES ($1, 'cutover_email', 'three-wolves:invite')`, [id]);
    }
    await state.takeCutoverLease(c, "three-wolves", THU_17_DEC);
    await state.saveCutoverState(c, "three-wolves", { stage: 1, reached: { "1": "2026-12-17" }, pagesMove: null }, null);
    const sent: Sent[] = [];
    await assert.rejects(run.runCutover(deps({ db: dyingAtTheEnd(), now: SAT_2_JAN, batch: 2 }, sent)), /timed out/);
    assert.deepEqual(sent.map((s) => [s.kind, s.date]), [["pages_move", "2027-01-05"], ["pages_move", "2027-01-05"]]);
    // Two days later the day it would pick is Thu 7 Jan; the member still to be told gets Tue 5 Jan, as the others did.
    const MON_4_JAN = new Date("2027-01-03T19:45:00Z");
    const rest: Sent[] = [];
    const r = await run.runCutover(deps({ now: MON_4_JAN, batch: 2 }, rest));
    assert.ok(r.ran);
    assert.deepEqual(rest.map((s) => [s.kind, s.date]), [["pages_move", "2027-01-05"]]);
    assert.deepEqual((await state.readCutoverState(c, "three-wolves")).pagesMove, { date: "2027-01-05", announcedOn: "2027-01-02" });
  });

  test("a second run the same day (a cron delivered twice) sends only what is left of the day's batch", async () => {
    await c.query(`DELETE FROM club_members`);
    for (let i = 0; i < 5; i++) await member();
    const first: Sent[] = [];
    await run.runCutover(deps({ batch: 2 }, first));
    assert.equal(first.length, 2);
    const twice: Sent[] = [];
    const r = await run.runCutover(deps({ batch: 2, now: LATER_SAME_DAY }, twice));
    assert.ok(r.ran);
    assert.equal(twice.length, 0, "the day's 2 are spent");
    assert.equal(await run.cutoverEmailsSentToday(c, "three-wolves", TZ, LATER_SAME_DAY), 2);
    const bigger: Sent[] = [];
    await run.runCutover(deps({ batch: 3, now: new Date(LATER_SAME_DAY.getTime() + 11 * 60_000) }, bigger));
    assert.equal(bigger.length, 1, "a larger batch set later the same day tops up to it");
    const tomorrow: Sent[] = [];
    await run.runCutover(deps({ batch: 2, now: new Date("2026-12-17T19:45:00Z") }, tomorrow));
    assert.equal(tomorrow.length, 2);
  });

  test("member emails are paced, and the email service's 'not now' (429) stops today's sends without failing the run", async () => {
    await c.query(`DELETE FROM club_members`);
    for (let i = 0; i < 4; i++) await member();
    const gaps: number[] = [];
    const sent: Sent[] = [];
    let calls = 0;
    const limited = async (to: { email: string }) => {
      if (++calls === 3) throw Object.assign(new Error("Resend refused the email: Too many requests"), { rateLimited: true });
      sent.push({ to: to.email, kind: "invite", date: null });
    };
    const r = await run.runCutover(deps({ sendMember: limited, pause: async (ms) => void gaps.push(ms) }));
    assert.ok(r.ran);
    assert.equal(r.failed, undefined, "not a failed run");
    assert.equal(sent.length, 2);
    assert.equal(calls, 3, "nothing tried after the 429");
    assert.deepEqual(gaps, [run.SEND_GAP_MS, run.SEND_GAP_MS], "a gap before every email but the first");
    assert.equal(run.SEND_GAP_MS, 250);
    assert.equal((await c.query(`SELECT count(*)::int AS n FROM player_events WHERE event = 'cutover_email_failed'`)).rows[0].n, 0, "a 429 isn't a failed try");
    const tomorrow: Sent[] = [];
    await run.runCutover(deps({ now: new Date("2026-12-17T19:45:00Z") }, tomorrow));
    assert.equal(tomorrow.length, 2, "the two left go the next morning");
  });

  test("the member's own data export lists where the account was used and the move's emails", async () => {
    await c.query(`DELETE FROM club_members`);
    const id = await member();
    await seenIn(id, "app_android");
    await c.query(`INSERT INTO player_events (player_id, event, detail) VALUES ($1, 'cutover_email', 'three-wolves:invite'), ($1, 'cutover_email_failed', 'three-wolves:pages_move'), ($1, 'app_handover_made', NULL)`, [id]);
    const { getPlayerById } = await import("../lib/player-db.ts");
    const { collectPlayerData } = await import("../lib/player-export.ts");
    const data = (await collectPlayerData((await getPlayerById(id))!)) as { appMove: { record: string; detail: string }[] };
    assert.deepEqual(data.appMove.map((r) => [r.record, r.detail]), [
      ["used on", "app_android"],
      ["email sent", "three-wolves:invite"],
      ["email failed", "three-wolves:pages_move"],
    ]);
  });

  test("a missing key or an outage over many mornings: nobody is given up on, the admins are told once, and stage 2 doesn't happen", async () => {
    await c.query(`DELETE FROM club_members`);
    const web = [await member(), await member(), await member()];
    for (const id of web) await c.query(`INSERT INTO player_events (player_id, event, detail) VALUES ($1, 'cutover_email', 'three-wolves:invite')`, [id]);
    await state.takeCutoverLease(c, "three-wolves", THU_17_DEC);
    await state.saveCutoverState(c, "three-wolves", { stage: 1, reached: { "1": "2026-12-17" }, pagesMove: { date: "2027-01-05", announcedOn: "2027-01-02" } }, null);
    const admin: string[] = [];
    let tries = 0;
    const errors = [new Error("RESEND_API_KEY is not configured"), new Error("Resend refused the email: Something went wrong")];
    let at = new Date("2027-01-03T19:45:00Z").getTime(); // Mon 4 Jan, then Tue 5, Wed 6, Thu 7, Fri 8
    for (let i = 0; i < 5; i++) {
      const failing = async () => {
        tries++;
        throw errors[i < 3 ? 0 : 1];
      };
      const r = await run.runCutover(deps({ now: new Date(at), sendMember: failing }, [], admin));
      assert.ok(r.ran);
      assert.equal(r.advancedTo, null, `morning ${i + 1}`);
      assert.equal(r.failed, true);
      at += 24 * 3600_000;
    }
    assert.equal(tries, 5, "one try a morning, then the day stops");
    assert.equal((await c.query(`SELECT count(*)::int AS n FROM player_events WHERE event = 'cutover_email_failed'`)).rows[0].n, 0, "nobody charged a try");
    assert.equal(await run.countCutoverRecipients(c, "three-wolves", "pages_move", new Date(at)), 3, "all three still to tell");
    assert.deepEqual(admin, ["App move: member emails stopped", "App move: member emails stopped"], "told when it stopped, and again only when the reason changed");
    assert.equal((await state.readCutoverState(c, "three-wolves")).stage, 1);
    assert.match(run.emailsStoppedReason((await state.readCutoverState(c, "three-wolves")).lastRun) ?? "", /Something went wrong/);
    // Fixed: everyone told, and the note goes away.
    await run.runCutover(deps({ now: new Date(at) }, []));
    assert.equal(run.emailsStoppedReason((await state.readCutoverState(c, "three-wolves")).lastRun), null);
  });

  test("an address our own check refuses is a failed try for that member only, without asking the email service", async () => {
    await c.query(`DELETE FROM club_members`);
    const odd = await member();
    await c.query(`UPDATE players SET email = 'odd@nodot' WHERE id = $1`, [odd]);
    await member();
    const sent: Sent[] = [];
    const r = await run.runCutover(deps({}, sent));
    assert.ok(r.ran);
    assert.equal(sent.length, 1);
    assert.equal((await c.query(`SELECT count(*)::int AS n FROM player_events WHERE player_id = $1 AND event = 'cutover_email_failed'`, [odd])).rows[0].n, 1);
  });

  test("one run at a time: a second run while the first holds the lease does nothing", async () => {
    assert.equal(await state.takeCutoverLease(c, "three-wolves", THU_17_DEC), true);
    const r = await run.runCutover(deps());
    assert.equal(r.ran, false);
    // A lease left by a run that died ends by itself after 10 minutes.
    const r2 = await run.runCutover(deps({ now: new Date(THU_17_DEC.getTime() + 11 * 60_000) }));
    assert.equal(r2.ran, true);
  });

  test("the stored stage is what the website uses, unless the owner's PLAYER_APP_STAGE says otherwise", async () => {
    await state.takeCutoverLease(c, "three-wolves", THU_17_DEC);
    await state.saveCutoverState(c, "three-wolves", { stage: 3, reached: { "1": "2026-12-17", "2": "2027-01-05", "3": "2027-01-07" }, pagesMove: null }, null);
    state.forgetStoredCutoverStage();
    assert.equal(await state.currentCutoverStage(), 3);
    const { linksToApp } = await import("../lib/player-links.ts");
    assert.equal(await linksToApp(), true);
    assert.equal(await state.currentCutoverStage({ ...process.env, PLAYER_APP_STAGE: "2" }), 2);
    assert.equal(await state.currentCutoverStage({ ...process.env, PLAYER_APP_URL: "" }), 0);
    // The club is named: another club's stored stage is never this one's.
    await c.query(`UPDATE club_settings SET tenant_id = $1 WHERE key = 'player_app_cutover'`, [otherTenant]);
    state.forgetStoredCutoverStage();
    assert.equal(await state.currentCutoverStage(), 0);
  });
});

describe("where a call comes from", () => {
  const allowed = ["https://app.luvallplay.com", "capacitor://localhost", "https://localhost", "https://luvallplay.com", "https://www.luvallplay.com", "https://preview.example"];
  test("the store apps by their web view's origin, the browser app by the allow-list; the public site and the unknown are not counted", () => {
    assert.equal(surfaceForOrigin("capacitor://localhost", allowed), "app_ios");
    assert.equal(surfaceForOrigin("https://localhost", allowed), "app_android");
    assert.equal(surfaceForOrigin("https://app.luvallplay.com", allowed), "app_web");
    assert.equal(surfaceForOrigin("https://preview.example", allowed), "app_web");
    assert.equal(surfaceForOrigin("https://www.luvallplay.com", allowed), null);
    assert.equal(surfaceForOrigin("https://evil.example", allowed), null);
    assert.equal(surfaceForOrigin(null, allowed), null);
  });
});

describe("the two member emails", () => {
  const KEYS = ["PLAYER_APP_URL", "EMAIL_FROM", "CUTOVER_REPLY_TO", "NEXT_PUBLIC_APP_STORE_URL", "NEXT_PUBLIC_PLAY_STORE_URL", "NEXT_PUBLIC_SITE_URL", "TENANT_SLUG"] as const;
  const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  before(() => {
    process.env.PLAYER_APP_URL = "https://app.luvallplay.com";
    process.env.EMAIL_FROM = "Three Wolves <noreply@mail.threewolvesbadminton.org>";
    delete process.env.CUTOVER_REPLY_TO;
    process.env.NEXT_PUBLIC_APP_STORE_URL = "https://apps.apple.com/nz/app/luvallplay/id1234567890";
    process.env.NEXT_PUBLIC_PLAY_STORE_URL = "https://play.google.com/store/apps/details?id=com.luvallplay.app";
    process.env.NEXT_PUBLIC_SITE_URL = "https://www.threewolvesbadminton.org";
    process.env.TENANT_SLUG = "three-wolves";
  });
  after(() => {
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });

  test("from the deployment's verified address under the club's name; replies to the club's Gmail (a setting)", () => {
    assert.equal(cutoverFrom(), "Three Wolves Badminton <noreply@mail.threewolvesbadminton.org>");
    assert.equal(cutoverFrom({ EMAIL_FROM: "noreply@mail.example" }), "Three Wolves Badminton <noreply@mail.example>");
    assert.equal(cutoverReplyTo({}), "threewolvesbadminton@gmail.com");
    assert.equal(cutoverReplyTo({ CUTOVER_REPLY_TO: "committee@example.org" }), "committee@example.org");
    assert.equal(cutoverReplyTo({ CUTOVER_REPLY_TO: "not an address" }), null);
  });

  test("Resend's 'not now' (429, a day's or month's quota) is told apart from a refusal of the email", () => {
    assert.equal(resendSaysNotNow({ statusCode: 429, name: "rate_limit_exceeded" }), true);
    assert.equal(resendSaysNotNow({ statusCode: 429 }), true);
    assert.equal(resendSaysNotNow({ name: "daily_quota_exceeded", statusCode: 429 }), true);
    assert.equal(resendSaysNotNow({ name: "monthly_quota_exceeded", statusCode: null }), true);
    assert.equal(resendSaysNotNow({ name: "validation_error", statusCode: 422 }), false);
    assert.equal(new CutoverEmailRateLimited("x").rateLimited, true, "the run reads it by this flag");
  });

  test("only a refusal of this member's address counts against them; anything else is the service's or ours", () => {
    assert.equal(classifyResendError({ statusCode: 422, name: "validation_error", message: "Invalid `to` field. The email address needs to follow the `email@example.com` format." }), "recipient");
    assert.equal(classifyResendError({ statusCode: 422, name: "validation_error", message: "Invalid `from` field." }), "service");
    assert.equal(classifyResendError({ statusCode: 401, name: "missing_api_key", message: "Missing API key" }), "service");
    assert.equal(classifyResendError({ statusCode: 403, name: "invalid_access", message: "You can only send to your own address" }), "service");
    assert.equal(classifyResendError({ statusCode: 500, name: "internal_server_error", message: "Something went wrong" }), "service");
    assert.equal(classifyResendError({ statusCode: 429, name: "rate_limit_exceeded", message: "Too many requests" }), "not_now");
    assert.equal(new CutoverEmailRecipientError("x").recipientProblem, true, "the run reads it by this flag");
  });

  test("the email service gets the idempotency key as its request option, and the cron passes the run's key on", async () => {
    const { readFileSync } = await import("node:fs");
    const emails = readFileSync(new URL("../lib/cutover-emails.ts", import.meta.url), "utf8");
    assert.match(emails, /opts\.idempotencyKey \? \{ idempotencyKey: opts\.idempotencyKey \} : undefined/);
    const cron = readFileSync(new URL("../app/api/cron/app-cutover/route.ts", import.meta.url), "utf8");
    assert.match(cron, /sendCutoverEmail\(renderCutoverEmail\([^)]*\), opts\)/);
  });

  test("the invitation, in English: the stores, the app's address, sign in with this email, Share My Email, no date promised", () => {
    const e = renderCutoverEmail({ kind: "invite", to: "hana@example.test", firstName: "Hana", lang: "en", pagesMoveDate: null });
    assert.equal(e.subject, "Three Wolves is moving into the Luvallplay app");
    assert.equal(e.replyTo, "threewolvesbadminton@gmail.com");
    assert.match(e.text, /^Hi Hana,/);
    for (const s of ["apps.apple.com/nz/app/luvallplay", "play.google.com/store/apps/details", "app.luvallplay.com", "this email address", "Share My Email", "Hide My Email", "Open in the app", "threewolvesbadminton.org", "reply to this email"]) {
      assert.ok(e.text.includes(s), s);
      assert.ok(e.html.includes(s), s);
    }
    assert.doesNotMatch(e.text, /\{|undefined|null/);
    assert.doesNotMatch(e.text, /isn't monitored/, "replies are read: no 'not monitored' footer");
  });

  test("the 'pages move' email, in Vietnamese, names the day", () => {
    const e = renderCutoverEmail({ kind: "pages_move", to: "an@example.test", firstName: "", lang: "vi", pagesMoveDate: "2027-01-05" });
    assert.equal(e.subject, "Từ thứ Ba, ngày 5 tháng 1, mục Hồ sơ của tôi sẽ mở ứng dụng Luvallplay");
    assert.match(e.text, /^Chào bạn,/);
    assert.match(e.text, /màn hình chính/);
    assert.equal(cutoverDay("2027-01-05", "en"), "Tuesday 5 January");
    const en = renderCutoverEmail({ kind: "pages_move", to: "an@example.test", firstName: "An <b>", lang: "en", pagesMoveDate: "2027-01-05" });
    assert.equal(en.subject, "From Tuesday 5 January, My profile opens in the Luvallplay app");
    assert.ok(en.html.includes("An &lt;b&gt;"), "names are escaped in the HTML");
  });
});

describe("the club as the job sees it", () => {
  test("Three Wolves plays on Wednesday and Friday; 40 member emails a run unless CUTOVER_EMAIL_BATCH says otherwise", async () => {
    const { clubCutoverDeps, DEFAULT_EMAIL_BATCH } = await import("../lib/cutover-run.ts");
    const { DEFAULT_CLUB_CONFIG } = await import("../lib/club-config.ts");
    const db = { query: async () => ({ rows: [] }) };
    const d = clubCutoverDeps({ db, clubSlug: "three-wolves", config: DEFAULT_CLUB_CONFIG, env: {} });
    assert.deepEqual([...d.playWeekdays].sort(), [3, 5]);
    assert.equal(d.timeZone, "Pacific/Auckland");
    assert.equal(DEFAULT_EMAIL_BATCH, 40);
    assert.equal(d.batch, 40);
    assert.equal(clubCutoverDeps({ db, clubSlug: "three-wolves", config: DEFAULT_CLUB_CONFIG, env: { CUTOVER_EMAIL_BATCH: "80" } }).batch, 80);
    for (const bad of ["", "-1", "lots", "9999"]) assert.equal(clubCutoverDeps({ db, clubSlug: "three-wolves", config: DEFAULT_CLUB_CONFIG, env: { CUTOVER_EMAIL_BATCH: bad } }).batch, 40, bad);
  });
});
