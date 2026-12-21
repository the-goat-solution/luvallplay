// Social plan, Task 7: the review queues (lib/moderation/queue.ts), what a
// moderator can do (`act`), the deadlines job (lib/moderation/deadlines.ts)
// and the moderators' own emails (lib/moderation/alerts.ts). Against a real
// Postgres, with two clubs, once as the database owner (TENANT_SCOPE=off) and
// once as the app's role for one club (TENANT_SCOPE=enforce). Made-up people
// only. No email leaves this process: outside production every email is
// captured (lib/side-effects.ts), and the job is also given a fake sender.
import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import pg from "pg";
import { COMMUNITY_RULES_VERSION, REPORT_REASONS, severityOf, type ReportReason } from "@luvallplay/core/social";
import { migrate } from "../scripts/db/migrate.mjs";
import { fileReport } from "../lib/moderation/reports.ts";
import { moderationSeal } from "../lib/moderation/seal.ts";
import { newPublicId } from "../lib/social/public-id.ts";
import { loadVisiblePost } from "../lib/social/posts.ts";
import "../lib/social/comments.ts";
import { feed } from "../lib/social/feed.ts";
import { forgetSocial } from "../lib/social/data-rights.ts";
import { act, clubQueue, moderationAuditRecord, platformQueue, tryAct, type QueueItem } from "../lib/moderation/queue.ts";
import { runModerationDeadlines, type DeadlineAlert } from "../lib/moderation/deadlines.ts";
import { nextModerationDue } from "../lib/moderation/next-due.ts";
import { moderatorRecipients, sendModerationAlert } from "../lib/moderation/alerts.ts";
import { capturedOutbox, clearCapturedOutbox } from "../lib/side-effects.ts";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `moderation_queue_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");
const WEB = new URL("..", import.meta.url).pathname;
const key = () => randomBytes(32).toString("base64");
const HOUR = 60 * 60 * 1000;
const NOT_FOUND = { ok: false, code: "not_found" } as const;
const FORBIDDEN = { ok: false, code: "forbidden" } as const;
const INVALID = { ok: false, code: "invalid" } as const;
const MODERATORS = "mods@platform.test, second.mod@platform.test";

/** Sets these settings for the length of `fn`, then puts back what was there. */
async function withEnv<T>(vars: Record<string, string | undefined>, fn: () => Promise<T>): Promise<T> {
  const before = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  for (const [k, v] of Object.entries(vars)) if (v === undefined) delete process.env[k];
  else process.env[k] = v;
  try {
    return await fn();
  } finally {
    for (const [k, v] of Object.entries(before)) if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
}

const MAIL = { RESEND_API_KEY: "re_test_captured", EMAIL_FROM: "Luvallplay <noreply@platform.test>", ALERT_ADMIN_EMAILS: "club.inbox@club.test", VERCEL_ENV: undefined };

describe("the moderators' emails", () => {
  test("only PLATFORM_MODERATOR_EMAILS: never the club's alert list, and nothing at all when it is empty", async () => {
    assert.deepEqual(moderatorRecipients({ PLATFORM_MODERATOR_EMAILS: ` ${MODERATORS} ,, not-an-address ` }), ["mods@platform.test", "second.mod@platform.test"]);
    assert.deepEqual(moderatorRecipients({ ALERT_ADMIN_EMAILS: "club.inbox@club.test", CLUB_ROSTER_EMAIL: "roster@club.test" }), []);
    await withEnv({ ...MAIL, PLATFORM_MODERATOR_EMAILS: undefined }, async () => {
      clearCapturedOutbox();
      const sent = await sendModerationAlert({ serious: [{ id: 7, reason: "hate", dueAt: new Date(Date.now() + 12 * HOUR).toISOString() }], nearing: [], escalated: [] });
      assert.equal(sent, false);
      assert.deepEqual(capturedOutbox(), [], "no fallback to the club's inbox");
    });
  });

  test("an alert names the report, its reason and deadline, and links to the platform queue: never words, names or the club's inbox", async () => {
    await withEnv({ ...MAIL, PLATFORM_MODERATOR_EMAILS: MODERATORS }, async () => {
      clearCapturedOutbox();
      const due = new Date(Date.now() + 3 * HOUR).toISOString();
      const sent = await sendModerationAlert({
        serious: [{ id: 41, reason: "child_safety", dueAt: due }],
        nearing: [{ id: 42, reason: "spam", dueAt: due }],
        escalated: [{ id: 43, reason: "harassment", dueAt: due }],
      });
      assert.equal(sent, true);
      const box = capturedOutbox();
      assert.equal(box.length, 1, "one email for the run");
      assert.deepEqual(box[0].to, ["mods@platform.test", "second.mod@platform.test"]);
      const all = `${box[0].subject}\n${box[0].text}\n${box[0].html}`;
      for (const word of ["#41", "#42", "#43", "child_safety", "spam", "harassment", "/admin/platform/moderation"]) assert.ok(all.includes(word), word);
      assert.ok(!all.includes("club.inbox@club.test"));
    });
  });

  test("an alert that can't be sent is logged as an error, with the missing settings' names and nothing personal", async (t) => {
    const logged = t.mock.method(console, "error", () => {});
    const alert = { serious: [{ id: 77, reason: "hate" as const, dueAt: new Date(Date.now() + 12 * HOUR).toISOString() }], nearing: [], escalated: [] };
    const said = () => logged.mock.calls.map((c) => c.arguments.map(String).join(" ")).join("\n");
    for (const [missing, env] of [
      ["PLATFORM_MODERATOR_EMAILS", { ...MAIL, PLATFORM_MODERATOR_EMAILS: undefined }],
      ["PLATFORM_MODERATOR_EMAILS", { ...MAIL, PLATFORM_MODERATOR_EMAILS: "not-an-address" }],
      ["RESEND_API_KEY", { ...MAIL, PLATFORM_MODERATOR_EMAILS: MODERATORS, RESEND_API_KEY: undefined }],
      ["EMAIL_FROM", { ...MAIL, PLATFORM_MODERATOR_EMAILS: MODERATORS, EMAIL_FROM: undefined }],
    ] as const) {
      logged.mock.resetCalls();
      await withEnv(env, async () => {
        clearCapturedOutbox();
        assert.equal(await sendModerationAlert(alert), false);
        assert.deepEqual(capturedOutbox(), []);
      });
      assert.equal(logged.mock.callCount(), 1, missing);
      assert.match(said(), /^\[moderation\] .*NOT sent/);
      assert.ok(said().includes(missing), `${missing}: ${said()}`);
      for (const leak of ["mods@platform.test", "#77", "hate", "re_test_captured", "noreply@platform.test"]) assert.ok(!said().includes(leak), `no ${leak} in the log`);
    }
    // Nothing to say isn't a failure: no log line.
    logged.mock.resetCalls();
    assert.equal(await sendModerationAlert({ serious: [], nearing: [], escalated: [] }, {}), false);
    assert.equal(logged.mock.callCount(), 0);
    // The same for the "photo files left behind" email.
    const { sendFilesLeftAlert } = await import("../lib/moderation/alerts.ts");
    assert.equal(await sendFilesLeftAlert({ area: "social", files: 2, reason: "no_store" }, { PLATFORM_MODERATOR_EMAILS: MODERATORS }), false);
    assert.equal(logged.mock.callCount(), 1);
    assert.ok(said().includes("RESEND_API_KEY, EMAIL_FROM"));
  });

  test("a report filed in a club with no queue of its own is emailed under its own heading", async () => {
    await withEnv({ ...MAIL, PLATFORM_MODERATOR_EMAILS: MODERATORS }, async () => {
      clearCapturedOutbox();
      const due = new Date(Date.now() + 24 * HOUR).toISOString();
      assert.equal(await sendModerationAlert({ serious: [], nearing: [], escalated: [], filed: [{ id: 51, reason: "spam", dueAt: due }] }), true);
      const [mail] = capturedOutbox();
      assert.match(mail.subject, /^New report to review: #51 spam$/);
      assert.ok(mail.text.includes("no review queue of its own") && mail.text.includes("/admin/platform/moderation"));
    });
  });

  test("the System check: red when Social or the Marketplace is on and a setting for these emails is missing", async () => {
    const { moderationAlertCheck } = await import("../lib/moderation/alerts.ts");
    const all = { PLATFORM_MODERATOR_EMAILS: MODERATORS, RESEND_API_KEY: "re_x", EMAIL_FROM: "noreply@platform.test" };
    assert.equal(moderationAlertCheck(true, all).status, "ok");
    assert.ok(!JSON.stringify(moderationAlertCheck(true, all)).includes("mods@platform.test"), "a count, never an address");
    for (const name of Object.keys(all)) {
      const row = moderationAlertCheck(true, { ...all, [name]: undefined });
      assert.deepEqual([row.area, row.name, row.status], ["Moderation", "Moderators' emails", "fail"], name);
      assert.ok(row.detail.includes(name) && row.fix?.includes(name), name);
      assert.equal(moderationAlertCheck(false, { ...all, [name]: undefined }).status, "warn", "a warning while Social and the Marketplace are hidden: Arena and photo reports still need it");
    }
    assert.equal(moderationAlertCheck(true, { ...all, PLATFORM_MODERATOR_EMAILS: " , not-an-address" }).status, "fail");
    // It is on the page's list, with the deployment's own switch.
    const checks = fs.readFileSync(path.join(WEB, "lib/setup-check.ts"), "utf8");
    assert.match(checks, /checks\.push\(moderationAlertCheck\(moderationAnywhere\(\)\)\)/);
  });

  test("no moderation code calls the club's alert email (sendAdminAlertEmail), or reads its list", () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      if (!fs.existsSync(dir)) return;
      for (const name of fs.readdirSync(dir)) {
        const full = path.join(dir, name);
        if (fs.statSync(full).isDirectory()) walk(full);
        else if (/\.tsx?$/.test(name)) files.push(full);
      }
    };
    for (const dir of ["lib/moderation", "lib/social", "app/admin/(console)/moderation", "app/admin/(console)/platform/moderation", "app/api/cron/moderation-deadlines", "app/api/v1/app/moderation"]) walk(path.join(WEB, dir));
    assert.ok(files.some((f) => f.endsWith("alerts.ts")) && files.some((f) => f.includes("platform/moderation")), "the files exist");
    // Code, not comments (a comment may say why the club's list is never used).
    const code = (f: string) => fs.readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    for (const f of files) assert.doesNotMatch(code(f), /sendAdminAlertEmail|adminAlertRecipients|ALERT_ADMIN_EMAILS|player-email/, f);
  });
});

test("the audit row of a moderator's action names the report and the action, nothing else", () => {
  assert.deepEqual(moderationAuditRecord(12, "hide", { ok: true, value: { status: "actioned" } }), {
    action: "moderation.hide",
    target: "report:12",
    outcome: "ok",
    meta: { id: 12, op: "hide" },
  });
  assert.deepEqual(moderationAuditRecord(13, "suspend", { ok: false, code: "forbidden" }), {
    action: "moderation.suspend",
    target: "report:13",
    outcome: "refused",
    reason: "forbidden",
    meta: { id: 13, op: "suspend" },
  });
});

test("an action that throws is answered `error` (never a 500), logged without its words, and audited as refused", async (t) => {
  const logged = t.mock.method(console, "error", () => {});
  const broken = {
    query: async () => ({ rows: [] }),
    connect: async () => {
      throw new Error("connection lost while reading 'Mia's private words'");
    },
  };
  const result = await tryAct(broken, { playerId: 2, tenantId: 1, platform: false }, 12, "hide");
  assert.deepEqual(result, { ok: false, code: "error" });
  assert.deepEqual(moderationAuditRecord(12, "hide", result), { action: "moderation.hide", target: "report:12", outcome: "refused", reason: "error", meta: { id: 12, op: "hide" } });
  assert.equal(logged.mock.callCount(), 1);
  const said = logged.mock.calls[0].arguments.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" ");
  assert.match(said, /report:12/);
  assert.ok(!said.includes("private words"), said);
});

test("the pages' server actions: an error is caught and audited; the platform's page and menu entry are never hidden by the pilot lists", () => {
  const code = (rel: string) => fs.readFileSync(path.join(WEB, rel), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const shared = code("app/admin/(console)/moderation/act.ts");
  assert.match(shared, /await tryAct\(/, "the form uses tryAct, which never throws");
  assert.doesNotMatch(shared, /await act\(/);
  assert.match(shared, /"error" \? "err_invalid"/, "an error is shown as the invalid-error message");
  const platform = code("app/admin/(console)/platform/moderation/page.tsx");
  // Reports about Arena notes, pair names, players' photos and Gallery photos reach the platform's queue from every
  // club, with Social and the Marketplace hidden too: the page must not answer 404 then (it once did).
  assert.doesNotMatch(platform, /moderationAnywhere|notFound/);
  assert.doesNotMatch(code("app/admin/(console)/layout.tsx"), /moderationAnywhere/, "nor is it left out of the menu");
});

describe("review queues, moderators' actions and the deadlines job", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const saved = { ...process.env };
  let admin: pg.Client;
  let database: typeof import("../lib/database.ts");
  let club2 = 0;
  // Seed accounts in Three Wolves (club 1): 1 Olivia (owner, platform admin), 2 Adam (admin), 3 Mia, 4 Pete, 5 Quinn, 7 Sione (also club 2), 8 Tama.
  const OLIVIA = 1;
  const ADAM = 2;
  const MIA = 3;
  const PETE = 4;
  const QUINN = 5;
  const SIONE = 7;
  const TAMA = 8;
  // Hanoi Smash (club 2): Linh, and Nam its admin.
  let LINH = 0;
  let NAM = 0;
  const KEYS = { MODERATION_KEKS: `m1:${key()}` };
  const seal = moderationSeal(KEYS);
  const rows = async (text: string, params: unknown[] = []) => (await admin.query(text, params)).rows;
  const publicIds = new Map<number, string>();
  const names = new Map<number, string>();
  let n = 0;
  const clubAdmin = (playerId = ADAM, tenantId = 1) => ({ playerId, tenantId, platform: false });
  const platformAdmin = (playerId = OLIVIA) => ({ playerId, tenantId: null, platform: true });

  async function join(playerId: number, displayName: string) {
    const publicId = newPublicId();
    await admin.query(`INSERT INTO social_profiles (player_id, public_id, display_name, bio, visibility, adult_confirmed_at, rules_version) VALUES ($1, $2, $3, $4, 'club', now(), $5)`, [
      playerId,
      publicId,
      displayName,
      `Bio of ${displayName}`,
      COMMUNITY_RULES_VERSION,
    ]);
    publicIds.set(playerId, publicId);
    names.set(playerId, displayName);
  }
  async function post(authorId: number, clubId = 1, body = `post ${++n}`) {
    return Number((await rows(`INSERT INTO social_posts (author_id, club_id, kind, body) VALUES ($1, $2, 'text', $3) RETURNING id`, [authorId, clubId, body]))[0].id);
  }
  const comment = async (postId: number, authorId: number, body = `comment ${++n}`) =>
    Number((await rows(`INSERT INTO social_comments (post_id, author_id, body) VALUES ($1, $2, $3) RETURNING id`, [postId, authorId, body]))[0].id);
  /** A report written straight to the table: where the routing put it, and when. */
  async function rawReport(o: { reporter: number; type?: string; target: number; club: number | null; reason?: ReportReason; queue?: "club" | "platform"; createdAgo?: number; dueIn?: number }) {
    const reason = o.reason ?? "spam";
    const severity = severityOf(reason);
    const created = new Date(Date.now() - (o.createdAgo ?? 60_000));
    const due = o.dueIn === undefined ? new Date(created.getTime() + (severity === "serious" ? 12 : 24) * HOUR) : new Date(Date.now() + o.dueIn);
    const r = await rows(
      `INSERT INTO content_reports (reporter_id, target_type, target_id, club_id, reason, severity, queue, due_at, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
      [o.reporter, o.type ?? "post", o.target, o.club, reason, severity, o.queue ?? (severity === "serious" || o.club === null ? "platform" : "club"), due, created],
    );
    return Number(r[0].id);
  }
  const report = async (id: number) => (await rows(`SELECT * FROM content_reports WHERE id = $1`, [id]))[0];
  const actions = () => rows(`SELECT actor_id, target_type, target_id::int, action, reason, report_id::int FROM moderation_actions ORDER BY id`);
  const ids = (items: QueueItem[]) => items.map((i) => i.reportId);
  const value = <T>(r: { ok: true; value: T } | { ok: false; code: string }): T => {
    assert.ok(r.ok, `expected ok, got ${JSON.stringify(r)}`);
    return (r as { ok: true; value: T }).value;
  };
  /** Nothing a moderator is shown may carry a real name, an email or a phone. */
  async function assertNoIdentity(payload: unknown) {
    const people = await rows(`SELECT email, last_name FROM players WHERE id = ANY($1::int[])`, [[OLIVIA, ADAM, MIA, PETE, QUINN, SIONE, TAMA, LINH, NAM]]);
    const text = JSON.stringify(payload);
    for (const p of people) for (const secret of [p.email, p.last_name]) assert.ok(!text.includes(String(secret)), `${secret} in ${text}`);
  }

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
    club2 = (
      await admin.query(
        `INSERT INTO tenants (slug, name, status, country, region, timezone, currency, languages, sports, payment_mode, incorporated, stripe_status, bank_details, theme, terms)
         SELECT 'hanoi-smash', 'Hanoi Smash', status, 'VN', 'han', 'Asia/Ho_Chi_Minh', 'VND', languages, sports, payment_mode, incorporated, 'none', '{}'::jsonb, theme, terms FROM tenants WHERE slug = 'three-wolves' RETURNING id`,
      )
    ).rows[0].id;
    [LINH, NAM] = (
      await admin.query(`INSERT INTO players (email, first_name, last_name) VALUES ('linh@hanoi.test', 'Linh', 'Nguyenova'), ('nam@hanoi.test', 'Nam', 'Tranova') RETURNING id`)
    ).rows.map((r) => Number(r.id));
    await admin.query(`INSERT INTO club_members (tenant_id, user_id, role, status) VALUES ($1, $2, 'member', 'active'), ($1, $3, 'admin', 'active'), ($1, $4, 'member', 'active')`, [club2, LINH, NAM, SIONE]);
    await admin.query(`INSERT INTO club_roles (tenant_id, player_id, role) VALUES ($1, $2, 'admin')`, [club2, NAM]);
    process.env.POSTGRES_URL = urlFor(NAME);
    process.env.DATABASE_DRIVER = "postgres";
    process.env.TENANT_SLUG = "three-wolves";
    delete process.env.TENANT_SCOPE;
    delete process.env.APP_DATABASE_URL;
    delete process.env.VERCEL_ENV;
    delete process.env.SOCIAL_PILOT_TENANTS;
    delete process.env.CONTACT_INDEX_KEYS;
    process.env.MODERATION_KEKS = KEYS.MODERATION_KEKS;
    process.env.SOCIAL_AVAILABILITY = "available";
    Object.assign(process.env, { RESEND_API_KEY: MAIL.RESEND_API_KEY, EMAIL_FROM: MAIL.EMAIL_FROM, ALERT_ADMIN_EMAILS: MAIL.ALERT_ADMIN_EMAILS, PLATFORM_MODERATOR_EMAILS: MODERATORS });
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

  test("migration 0026: the photo lookup runs as its owner with a fixed search path, only the app's role may call it; the app may write the two new columns and no more", async () => {
    assert.deepEqual(
      await rows(
        `SELECT p.proname, p.prosecdef, p.proconfig::text AS config, pg_get_function_result(p.oid) AS returns,
                has_function_privilege('luvallplay_app', p.oid, 'EXECUTE') AS app, has_function_privilege('public', p.oid, 'EXECUTE') AS anyone
         FROM pg_proc p WHERE p.proname = 'moderation_post_photo_url'`,
      ),
      [{ proname: "moderation_post_photo_url", prosecdef: true, config: `{"search_path=public, pg_temp"}`, returns: "text", app: true, anyone: false }],
    );
    const can = async (table: string, column: string, right: string) =>
      (await rows(`SELECT has_column_privilege('luvallplay_app', $1, $2, $3) AS ok`, [table, column, right]))[0].ok;
    assert.equal(await can("moderation_actions", "club_id", "INSERT"), true);
    assert.equal(await can("moderation_actions", "club_id", "UPDATE"), false, "the record stays insert only");
    assert.equal(await can("content_reports", "escalation_alerted_at", "UPDATE"), true);
    assert.equal(await can("content_reports", "club_id", "UPDATE"), false);
  });

  for (const mode of ["off", "enforce"] as const) {
    describe(`TENANT_SCOPE=${mode}`, () => {
      type TxClient = Awaited<ReturnType<typeof database.sql.connect>>;
      let db: { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>; connect: () => Promise<TxClient> };

      before(async () => {
        await database.closeDatabase();
        process.env.TENANT_SCOPE = mode;
        db = { query: (text, params) => database.sql.query(text, params), connect: () => database.sql.connect() };
      });
      beforeEach(async () => {
        await admin.query(`TRUNCATE social_post_photos, moderation_evidence, moderation_actions, content_reports, social_follows, user_blocks, social_tags, social_kudos, social_comments, social_posts, social_club_bans, social_profiles, player_suspensions`);
        await admin.query(`UPDATE players SET deleted_at = NULL WHERE id = ANY($1::int[])`, [[MIA, PETE, QUINN, SIONE, TAMA, LINH, NAM]]);
        await admin.query(`DELETE FROM club_roles WHERE tenant_id = 1 AND player_id = ANY($1::int[])`, [[MIA, PETE]]);
        await admin.query(`INSERT INTO tenant_modules (tenant_id, module_id, enabled) VALUES (1, 'social', true), ($1, 'social', true) ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = true`, [club2]);
        publicIds.clear();
        names.clear();
        for (const [id, name] of [[OLIVIA, "The Owner"], [ADAM, "Adam A"], [MIA, "Smash Queen"], [PETE, "Pete the Smash"], [QUINN, "Quinn Q"], [SIONE, "Sione S"], [TAMA, "Tama T"], [LINH, "Linh N"], [NAM, "Nam T"]] as const) await join(id, name);
        clearCapturedOutbox();
      });

      test("the club's queue: its open reports, soonest deadline first, the content in place, the reporter's words opened, and how many reports the target has", async () => {
        const miaPost = await post(MIA, 1, "Selling my old racket, DM me");
        const peteComment = await comment(miaPost, PETE, "You're useless at this");
        const spam = value(await fileReport(db, seal, { reporterId: PETE, targetType: "post", targetId: miaPost, reason: "spam", details: "Selling things in the club feed" })).id;
        const other = value(await fileReport(db, seal, { reporterId: QUINN, targetType: "post", targetId: miaPost, reason: "other" })).id;
        const rude = value(await fileReport(db, seal, { reporterId: TAMA, targetType: "comment", targetId: peteComment, reason: "harassment" })).id;
        const profile = value(await fileReport(db, seal, { reporterId: TAMA, targetType: "profile", targetId: publicIds.get(QUINN), reason: "spam" })).id;
        const hate = value(await fileReport(db, seal, { reporterId: SIONE, targetType: "post", targetId: miaPost, reason: "hate" })).id;
        const elsewhere = await rawReport({ reporter: NAM, target: await post(LINH, club2), club: club2 });
        await admin.query(`UPDATE content_reports SET due_at = due_at - interval '1 hour' WHERE id = $1`, [rude]);

        const queue = await clubQueue(db, { tenantId: 1, viewerId: ADAM });
        assert.deepEqual(ids(queue), [rude, spam, other, profile], "soonest deadline first; not the serious one, not the other club's");
        assert.ok(!ids(queue).includes(hate) && !ids(queue).includes(elsewhere));
        const first = queue.find((i) => i.reportId === spam)!;
        assert.deepEqual(
          { reason: first.reason, severity: first.severity, queue: first.queue, overdue: first.overdue, reports: first.reports, details: first.details, target: first.target },
          {
            reason: "spam",
            severity: "normal",
            queue: "club",
            overdue: false,
            reports: 3,
            details: "Selling things in the club feed",
            target: { type: "post", id: miaPost, state: "visible", preview: "Selling my old racket, DM me", photoUrl: null, author: { publicId: publicIds.get(MIA), displayName: "Smash Queen" }, link: null },
          },
        );
        assert.equal(Date.parse(first.dueAt) - Date.parse(first.createdAt), 24 * HOUR);
        assert.deepEqual(queue.find((i) => i.reportId === rude)!.target.preview, "You're useless at this");
        assert.deepEqual(queue.find((i) => i.reportId === profile)!.target, {
          type: "profile",
          id: QUINN,
          state: null,
          preview: "Quinn Q · Bio of Quinn Q",
          photoUrl: null,
          author: { publicId: publicIds.get(QUINN), displayName: "Quinn Q" },
          link: null,
        });
        assert.equal(queue.find((i) => i.reportId === other)!.details, null, "no words, nothing to open");
        await assertNoIdentity(queue);
        // The words open only with this deployment's key: another key shows nothing, and never throws.
        const wrongKey = await clubQueue(db, { tenantId: 1, viewerId: ADAM }, { seal: moderationSeal({ MODERATION_KEKS: `m1:${key()}` }) });
        assert.equal(wrongKey.find((i) => i.reportId === spam)!.details, null);
        // Nothing was changed by looking.
        assert.equal((await report(spam)).status, "open");
        assert.deepEqual(await actions(), []);
      });

      test("another club's reports: not listed, and acting on one answers not_found, as an id nobody has does", async () => {
        const linhPost = await post(LINH, club2, "Hanoi Smash only");
        const there = await rawReport({ reporter: NAM, target: linhPost, club: club2 });
        assert.deepEqual(ids(await clubQueue(db, { tenantId: 1, viewerId: ADAM })), []);
        for (const action of ["hide", "dismiss", "club_ban", "restore"] as const) {
          assert.deepEqual(await act(db, clubAdmin(), there, action), NOT_FOUND, action);
          assert.deepEqual(await act(db, clubAdmin(), 2_000_000_000, action), NOT_FOUND, action);
        }
        assert.deepEqual(await act(db, clubAdmin(), 0, "hide"), NOT_FOUND);
        assert.equal((await rows(`SELECT state FROM social_posts WHERE id = $1`, [linhPost]))[0].state, "visible");
        assert.equal((await report(there)).status, "open");
        assert.deepEqual(await actions(), []);
        // Its own admin, on a connection that can read its roles, sees it.
        if (mode === "off") assert.deepEqual(ids(await clubQueue(db, { tenantId: club2, viewerId: NAM })), [there]);
        else assert.deepEqual(ids(await clubQueue(db, { tenantId: club2, viewerId: NAM })), [], "another club's roles can't be read here, so nothing of it is shown");
      });

      test("a report about the person looking, or about an owner or admin of the club, is never the club's: reading or acting moves it to the platform", async () => {
        const adamPost = await post(ADAM, 1, "Admin's own post");
        const aboutAdam = await rawReport({ reporter: PETE, target: adamPost, club: 1, queue: "club" });
        const aboutAdamProfile = await rawReport({ reporter: QUINN, type: "profile", target: ADAM, club: 1, queue: "club" });
        const petePost = await post(PETE, 1, "Pete's post");
        const aboutPete = await rawReport({ reporter: QUINN, target: petePost, club: 1, queue: "club" });

        // Adam can't see, or act on, the reports about himself.
        assert.deepEqual(await act(db, clubAdmin(ADAM), aboutAdam, "dismiss"), NOT_FOUND);
        assert.equal((await report(aboutAdam)).queue, "platform", "acting on it sent it to the platform");
        assert.deepEqual(ids(await clubQueue(db, { tenantId: 1, viewerId: ADAM })), [aboutPete]);
        assert.equal((await report(aboutAdamProfile)).queue, "platform", "reading the queue sent the rest");
        assert.deepEqual(ids(await clubQueue(db, { tenantId: 1, viewerId: OLIVIA })), [aboutPete], "nor does the owner see reports about an admin");

        // Pete is made an admin after the report was filed: it leaves the club's queue too.
        await admin.query(`INSERT INTO club_roles (tenant_id, player_id, role) VALUES (1, $1, 'admin')`, [PETE]);
        assert.deepEqual(await act(db, clubAdmin(OLIVIA), aboutPete, "hide"), NOT_FOUND);
        assert.equal((await report(aboutPete)).queue, "platform");
        assert.equal((await rows(`SELECT state FROM social_posts WHERE id = $1`, [petePost]))[0].state, "visible");
        assert.deepEqual(ids(await clubQueue(db, { tenantId: 1, viewerId: OLIVIA })), []);
        assert.deepEqual(await actions(), []);

        // The platform has them; a platform moderator never sees a report about themselves.
        assert.deepEqual(ids(await platformQueue(db, { viewerId: OLIVIA, platform: true })).sort(), [aboutAdam, aboutAdamProfile, aboutPete].sort());
        const olivia = await rawReport({ reporter: PETE, type: "profile", target: OLIVIA, club: 1, queue: "platform" });
        assert.ok(!ids(await platformQueue(db, { viewerId: OLIVIA, platform: true })).includes(olivia));
        assert.deepEqual(await act(db, platformAdmin(OLIVIA), olivia, "dismiss"), NOT_FOUND);
      });

      test("serious reports are only ever the platform's: never in a club's queue, and the moderators are emailed when one is filed", async () => {
        const { moderationReport } = await import("../lib/social/app-social.ts");
        const miaPost = await post(MIA, 1, "Something awful");
        const serious = REPORT_REASONS.filter((r) => severityOf(r) === "serious");
        const reporters = [PETE, QUINN, SIONE, TAMA, ADAM];
        const filed: number[] = [];
        for (const [i, reason] of serious.entries()) filed.push(value(await fileReport(db, seal, { reporterId: reporters[i], targetType: "post", targetId: miaPost, reason })).id);
        assert.deepEqual(ids(await clubQueue(db, { tenantId: 1, viewerId: ADAM })), []);
        const platform = await platformQueue(db, { viewerId: OLIVIA, platform: true });
        assert.deepEqual(ids(platform).sort(), [...filed].sort());
        assert.ok(platform.every((i) => i.severity === "serious" && i.queue === "platform"));
        assert.ok(platform.every((i) => Date.parse(i.dueAt) - Date.parse(i.createdAt) === 12 * HOUR));
        // A club admin can't act on one either.
        assert.deepEqual(await act(db, clubAdmin(), filed[0], "hide"), NOT_FOUND);

        // Filed through the app's endpoint: one email to the platform's moderators, with no words in it.
        clearCapturedOutbox();
        const tamaPost = await post(TAMA, 1, "Tama's words that must not be emailed");
        assert.deepEqual(await moderationReport({ id: PETE } as never, { targetType: "post", targetId: tamaPost, reason: "violence", details: "Pete's words that must not be emailed" }), { ok: true });
        assert.deepEqual(await moderationReport({ id: QUINN } as never, { targetType: "post", targetId: tamaPost, reason: "spam" }), { ok: true });
        const box = capturedOutbox();
        assert.equal(box.length, 1, "the serious one only");
        assert.deepEqual(box[0].to, ["mods@platform.test", "second.mod@platform.test"]);
        const mail = `${box[0].subject} ${box[0].text} ${box[0].html}`;
        assert.ok(mail.includes("violence"));
        for (const secret of ["must not be emailed", "club.inbox@club.test", "Tama T", "Pete the Smash"]) assert.ok(!mail.includes(secret), secret);
      });

      test("overdue is read from due_at alone", async () => {
        const target = await post(MIA, 1);
        const longAgoNotDue = await rawReport({ reporter: PETE, target, club: 1, createdAgo: 30 * HOUR, dueIn: 60_000 });
        const justNowButDue = await rawReport({ reporter: QUINN, target, club: 1, createdAgo: 60_000, dueIn: -60_000 });
        const queue = await clubQueue(db, { tenantId: 1, viewerId: ADAM });
        assert.deepEqual(queue.map((i) => [i.reportId, i.overdue]), [
          [justNowButDue, true],
          [longAgoNotDue, false],
        ]);
        // Every overdue report is also the platform's to see, wherever it is; so is one past three
        // quarters of its time (the long-ago one, a minute before its deadline).
        const platform = await platformQueue(db, { viewerId: OLIVIA, platform: true });
        assert.deepEqual(platform.map((i) => [i.reportId, i.overdue, i.queue]), [
          [justNowButDue, true, "club"],
          [longAgoNotDue, false, "club"],
        ]);
      });

      test("a club's open report is in the platform's queue from three quarters of its time (18 of 24 hours), when the deadlines job alerts; still the club's to act on, and handled once", async () => {
        const target = await post(MIA, 1);
        const at80 = await rawReport({ reporter: PETE, target, club: 1, createdAgo: 19.2 * HOUR, dueIn: 4.8 * HOUR });
        const at50 = await rawReport({ reporter: QUINN, target, club: 1, createdAgo: 12 * HOUR, dueIn: 12 * HOUR });
        const platform = await platformQueue(db, { viewerId: OLIVIA, platform: true });
        assert.deepEqual(platform.map((i) => [i.reportId, i.overdue, i.queue]), [[at80, false, "club"]], "80% listed, 50% not");
        // Listing doesn't move it: the club still sees both, in its own queue.
        assert.deepEqual(ids(await clubQueue(db, { tenantId: 1, viewerId: ADAM })), [at80, at50]);
        // Both may act; the first closes it, and the second is answered as for a closed report, writing nothing.
        assert.deepEqual(value(await act(db, platformAdmin(), at80, "dismiss")), { status: "dismissed" });
        const before = (await actions()).length;
        assert.deepEqual(await act(db, clubAdmin(), at80, "dismiss"), NOT_FOUND);
        assert.deepEqual(await act(db, platformAdmin(), at80, "hide"), NOT_FOUND);
        assert.equal((await actions()).length, before);
      });

      test("Review Focus 5: a report about content deleted since stays, reads as removed, and can be closed; a child-safety report keeps its sealed copy and the author after the account is gone", async () => {
        const miaPost = await post(MIA, 1, "The words as they were");
        const spam = value(await fileReport(db, seal, { reporterId: PETE, targetType: "post", targetId: miaPost, reason: "spam" })).id;
        const child = value(await fileReport(db, seal, { reporterId: TAMA, targetType: "post", targetId: miaPost, reason: "child_safety", details: "Tama's account of it" })).id;
        const peteComment = await comment(await post(PETE, 1), MIA, "Mia's comment");
        const onComment = value(await fileReport(db, seal, { reporterId: QUINN, targetType: "comment", targetId: peteComment, reason: "harassment" })).id;

        // Mia deletes her account: her posts and comments go.
        await forgetSocial(db, MIA, { deleteFiles: async () => {} });
        await admin.query(`UPDATE players SET deleted_at = now() WHERE id = $1`, [MIA]);
        assert.equal(Number((await rows(`SELECT count(*) FROM social_posts WHERE author_id = $1`, [MIA]))[0].count), 0);

        const club = await clubQueue(db, { tenantId: 1, viewerId: ADAM });
        assert.deepEqual(ids(club), [spam, onComment]);
        for (const item of club) assert.deepEqual([item.target.preview, item.target.state, item.target.author], [null, null, null], "content removed");
        assert.deepEqual(value(await act(db, clubAdmin(), spam, "dismiss")), { status: "dismissed" });
        assert.deepEqual(await act(db, clubAdmin(), onComment, "hide"), INVALID, "nothing left to hide");
        assert.deepEqual(value(await act(db, clubAdmin(), onComment, "dismiss")), { status: "dismissed" });
        assert.deepEqual(ids(await clubQueue(db, { tenantId: 1, viewerId: ADAM })), []);

        const item = (await platformQueue(db, { viewerId: OLIVIA, platform: true })).find((i) => i.reportId === child)!;
        assert.equal(item.target.preview, null);
        assert.equal(item.details, "Tama's account of it");
        assert.ok(item.evidence?.includes("The words as they were"), "the sealed copy opens for the platform's moderator");
        const kept = (await rows(`SELECT author_player_id FROM moderation_evidence WHERE report_id = $1`, [child]))[0];
        assert.equal(kept.author_player_id, MIA, "the author's id is kept");
        // The person can still be suspended, by the id the evidence kept.
        assert.deepEqual(value(await act(db, platformAdmin(), child, "suspend", { days: null })), { status: "actioned" });
        assert.equal((await rows(`SELECT count(*)::int AS n FROM player_suspensions WHERE player_id = $1 AND until IS NULL`, [MIA]))[0].n, 1);
        assert.equal((await rows(`SELECT count(*)::int AS n FROM moderation_evidence`))[0].n, 1, "closing the report keeps the copy");
        // The club's admins never see the copy: a child-safety report is never theirs.
        assert.ok(club.every((i) => i.evidence === null));

        // An account deleted without its rows going (a merged duplicate): its content reads as removed too.
        const quinnPost = await post(QUINN, 1, "Quinn's words");
        const aboutQuinn = await rawReport({ reporter: PETE, target: quinnPost, club: 1 });
        await admin.query(`UPDATE players SET deleted_at = now() WHERE id = $1`, [QUINN]);
        const q = (await clubQueue(db, { tenantId: 1, viewerId: ADAM })).find((i) => i.reportId === aboutQuinn)!;
        assert.deepEqual([q.target.preview, q.target.state, q.target.author, q.authorKnown], [null, null, null, true]);
      });

      test("hide: the post leaves everyone's feed, the open reports about it close, one action row names the report; restore brings it back", async () => {
        const miaPost = await post(MIA, 1, "Hide me");
        const one = value(await fileReport(db, seal, { reporterId: PETE, targetType: "post", targetId: miaPost, reason: "spam", details: "Pete's words" })).id;
        const two = value(await fileReport(db, seal, { reporterId: QUINN, targetType: "post", targetId: miaPost, reason: "other" })).id;
        const seen = async (viewer: number) => (await feed(db, viewer)).posts.some((p) => p.id === miaPost);
        assert.ok(await seen(PETE));

        assert.deepEqual(value(await act(db, clubAdmin(), one, "hide", { reason: "Selling in the feed" })), { status: "actioned" });
        assert.equal((await rows(`SELECT state FROM social_posts WHERE id = $1`, [miaPost]))[0].state, "hidden");
        assert.ok(!(await seen(PETE)) && !(await seen(QUINN)), "gone from the feed");
        assert.equal(await loadVisiblePost(db, PETE, miaPost), null);
        for (const id of [one, two]) {
          const r = await report(id);
          assert.deepEqual([r.status, r.handled_by, r.handled_at !== null], ["actioned", ADAM, true], `report ${id}`);
        }
        assert.deepEqual(await actions(), [{ actor_id: ADAM, target_type: "post", target_id: miaPost, action: "hide", reason: "Selling in the feed", report_id: one }]);
        assert.deepEqual(ids(await clubQueue(db, { tenantId: 1, viewerId: ADAM })), []);
        // Acting twice on a closed report: there is nothing open to act on.
        assert.deepEqual(await act(db, clubAdmin(), one, "hide"), NOT_FOUND);

        // What was handled lately, for putting a mistake right.
        const handled = await clubQueue(db, { tenantId: 1, viewerId: ADAM }, { handled: true });
        assert.deepEqual(handled.map((i) => [i.reportId, i.status, i.target.state, i.details]), [
          [two, "actioned", "hidden", null],
          [one, "actioned", "hidden", null],
        ]);
        assert.deepEqual(value(await act(db, clubAdmin(), one, "restore")), { status: "actioned" });
        assert.equal((await rows(`SELECT state FROM social_posts WHERE id = $1`, [miaPost]))[0].state, "visible");
        assert.ok(await seen(PETE));
        assert.deepEqual(await act(db, clubAdmin(), one, "restore"), INVALID, "only a hidden thing can be restored");
        assert.deepEqual((await actions()).map((a) => [a.action, a.report_id]), [["hide", one], ["restore", one]]);

        // A comment is hidden the same way.
        const c = await comment(miaPost, PETE, "Rude words");
        const r3 = value(await fileReport(db, seal, { reporterId: MIA, targetType: "comment", targetId: c, reason: "harassment" })).id;
        assert.deepEqual(value(await act(db, clubAdmin(), r3, "hide")), { status: "actioned" });
        assert.equal((await rows(`SELECT state FROM social_comments WHERE id = $1`, [c]))[0].state, "hidden");
      });

      test("a club admin can't undo the platform: restore works only on what this club's own admins hid", async () => {
        const state = async (id: number) => (await rows(`SELECT state FROM social_posts WHERE id = $1`, [id]))[0].state;
        // The club dismisses a spam report; a serious report about the same post goes to the platform, which hides it.
        const miaPost = await post(MIA, 1, "Something serious");
        const spam = value(await fileReport(db, seal, { reporterId: PETE, targetType: "post", targetId: miaPost, reason: "spam" })).id;
        assert.deepEqual(value(await act(db, clubAdmin(), spam, "dismiss")), { status: "dismissed" });
        const hate = value(await fileReport(db, seal, { reporterId: QUINN, targetType: "post", targetId: miaPost, reason: "hate" })).id;
        assert.deepEqual(value(await act(db, platformAdmin(), hate, "hide")), { status: "actioned" });
        // The club admin still has the dismissed report in the handled list: restoring through it is refused.
        assert.deepEqual(await act(db, clubAdmin(), spam, "restore"), FORBIDDEN);
        assert.deepEqual(await act(db, clubAdmin(OLIVIA), spam, "restore"), FORBIDDEN, "the owner, as a club admin, neither");
        assert.equal(await state(miaPost), "hidden");

        // An overdue club report, shown on the platform's queue before the job moves it: the platform hides it.
        const petePost = await post(PETE, 1, "Overdue");
        const overdue = await rawReport({ reporter: QUINN, target: petePost, club: 1, createdAgo: 25 * HOUR, dueIn: -HOUR });
        assert.ok(ids(await platformQueue(db, { viewerId: OLIVIA, platform: true })).includes(overdue));
        assert.deepEqual(value(await act(db, platformAdmin(), overdue, "hide")), { status: "actioned" });
        assert.equal((await report(overdue)).queue, "club", "still in the club's queue, closed");
        assert.deepEqual(await act(db, clubAdmin(), overdue, "restore"), FORBIDDEN);
        assert.equal(await state(petePost), "hidden");
        assert.deepEqual(
          (await actions()).map((a) => [a.action, a.report_id]),
          [["dismiss", spam], ["hide", hate], ["hide", overdue]],
          "nothing written by the refusals",
        );
        // Each action row says whose it was: the club's (its id) or the platform's (null).
        assert.deepEqual((await rows(`SELECT club_id FROM moderation_actions ORDER BY id`)).map((r) => r.club_id), [1, null, null]);

        // The club hides, the platform removes for good: the latest decision is the platform's, so no restore.
        const quinnPost = await post(QUINN, 1, "Hidden by the club first");
        const r1 = value(await fileReport(db, seal, { reporterId: PETE, targetType: "post", targetId: quinnPost, reason: "spam" })).id;
        assert.deepEqual(value(await act(db, clubAdmin(), r1, "hide")), { status: "actioned" });
        // The platform can restore what the club hid, and the club can then hide and restore again.
        const r2 = await rawReport({ reporter: TAMA, target: quinnPost, club: 1, queue: "platform" });
        assert.deepEqual(value(await act(db, platformAdmin(), r2, "restore")), { status: "dismissed" });
        assert.equal(await state(quinnPost), "visible");
        const r3 = value(await fileReport(db, seal, { reporterId: SIONE, targetType: "post", targetId: quinnPost, reason: "spam" })).id;
        assert.deepEqual(value(await act(db, clubAdmin(), r3, "hide")), { status: "actioned" });
        assert.deepEqual(value(await act(db, clubAdmin(), r1, "restore")), { status: "actioned" }, "the latest hide is this club's");
        assert.equal(await state(quinnPost), "visible");
      });

      test("the platform's queue shows a reported photo post's picture from any club (a cross-club lookup, the photo's URL only)", async () => {
        const photo = async (tenantId: number, playerId: number, url: string) =>
          Number(
            (
              await rows(
                `INSERT INTO player_photos (tenant_id, player_id, purpose, status, original_url, display_url, thumb_url) VALUES ($1, $2, 'social', 'approved', $3, $3, $3) RETURNING id`,
                [tenantId, playerId, url],
              )
            )[0].id,
          );
        const photoPost = async (authorId: number, clubId: number, photoId: number) =>
          Number((await rows(`INSERT INTO social_posts (author_id, club_id, kind, body, photo_id) VALUES ($1, $2, 'photo', 'Net play', $3) RETURNING id`, [authorId, clubId, photoId]))[0].id);
        const hanoiUrl = `https://photos.test/hanoi-${n++}.jpg`;
        const wolvesUrl = `https://photos.test/wolves-${n++}.jpg`;
        const linhPost = await photoPost(LINH, club2, await photo(club2, LINH, hanoiUrl));
        const miaPost = await photoPost(MIA, 1, await photo(1, MIA, wolvesUrl));
        const unreported = await photoPost(LINH, club2, await photo(club2, LINH, `https://photos.test/hanoi-${n++}.jpg`));
        const there = await rawReport({ reporter: NAM, target: linhPost, club: club2, reason: "sexual" });
        const here = await rawReport({ reporter: PETE, target: miaPost, club: 1 });

        const platform = await platformQueue(db, { viewerId: OLIVIA, platform: true });
        assert.deepEqual(platform.map((i) => [i.reportId, i.target.photoUrl]), [[there, hanoiUrl]], "another club's photo, under TENANT_SCOPE=enforce too");
        assert.deepEqual((await clubQueue(db, { tenantId: 1, viewerId: ADAM })).map((i) => [i.reportId, i.target.photoUrl]), [[here, wolvesUrl]]);
        // The lookup answers for a photo on a reported post only, and only its URL.
        const lookup = async (postId: number) => (await db.query(`SELECT moderation_post_photo_url($1) AS url`, [postId])).rows[0].url;
        assert.equal(await lookup(linhPost), hanoiUrl);
        assert.equal(await lookup(unreported), null, "not reported: nothing");
        assert.equal(await lookup(2_000_000_000), null);
        // A deleted photo shows nothing.
        await admin.query(`UPDATE player_photos SET deleted_at = now() WHERE display_url = $1`, [hanoiUrl]);
        assert.equal(await lookup(linhPost), null);
      });

      test("the Moderation badge counts the club's queue as its admin sees it: never reports about the admin looking or the club's owners and admins", async () => {
        const { countOpenClubReports } = await import("../lib/moderation/attention.ts");
        await rawReport({ reporter: PETE, target: await post(ADAM, 1, "Adam's"), club: 1 });
        await rawReport({ reporter: QUINN, type: "profile", target: OLIVIA, club: 1 });
        await rawReport({ reporter: TAMA, target: await post(MIA, 1, "Mia's"), club: 1 });
        await rawReport({ reporter: PETE, target: await post(QUINN, 1, "Quinn's"), club: 1 });
        assert.equal(await countOpenClubReports(db, "three-wolves", ADAM), 2, "Mia's and Quinn's");
        assert.equal(await countOpenClubReports(db, "three-wolves", QUINN), 1, "a viewer never counts a report about themselves");
        assert.equal(await countOpenClubReports(db, "three-wolves", null), 2, "no viewer known: the club's staff are still left out");
        assert.equal(
          await countOpenClubReports(db, "three-wolves", ADAM),
          (await clubQueue(db, { tenantId: 1, viewerId: ADAM })).length,
          "the badge and the queue agree",
        );
      });

      test("a club admin dismisses and switches a person off in the club; removing and suspending are the platform's; a reason is short", async () => {
        const miaPost = await post(MIA, 1, "Mia again");
        const r = value(await fileReport(db, seal, { reporterId: PETE, targetType: "post", targetId: miaPost, reason: "spam" })).id;
        assert.deepEqual(await act(db, clubAdmin(), r, "suspend", { days: 7 }), FORBIDDEN);
        assert.deepEqual(await act(db, clubAdmin(), r, "remove"), FORBIDDEN);
        assert.deepEqual(await act(db, clubAdmin(), r, "hide", { reason: "x".repeat(201) }), INVALID);
        assert.deepEqual(await actions(), []);
        assert.equal((await report(r)).status, "open");

        assert.deepEqual(value(await act(db, clubAdmin(), r, "club_ban")), { status: "actioned" });
        assert.deepEqual(await rows(`SELECT club_id, player_id, created_by FROM social_club_bans`), [{ club_id: 1, player_id: MIA, created_by: ADAM }]);
        assert.deepEqual(await actions(), [{ actor_id: ADAM, target_type: "profile", target_id: MIA, action: "club_ban", reason: null, report_id: r }]);
        assert.ok(!(await feed(db, PETE)).posts.some((p) => p.id === miaPost), "her posts in this club are out of sight");

        const profile = value(await fileReport(db, seal, { reporterId: QUINN, targetType: "profile", targetId: publicIds.get(PETE), reason: "spam" })).id;
        assert.deepEqual(await act(db, clubAdmin(), profile, "hide"), INVALID, "a profile isn't hidden: its person is switched off");
        assert.deepEqual(value(await act(db, clubAdmin(), profile, "dismiss", { reason: "Nothing wrong" })), { status: "dismissed" });
        assert.equal((await report(profile)).status, "dismissed");
        assert.equal((await rows(`SELECT count(*)::int AS n FROM social_club_bans WHERE player_id = $1`, [PETE]))[0].n, 0);
      });

      test("suspending (the platform's) closes every club to the person: none of their posts shows in any club, for 7 days, 30 days or for good", async () => {
        const inOne = await post(SIONE, 1, "Sione in club 1");
        const inTwo = await post(SIONE, club2, "Sione in club 2");
        const r = value(await fileReport(db, seal, { reporterId: PETE, targetType: "post", targetId: inOne, reason: "scam" })).id;
        const seen = async (viewer: number) => (await feed(db, viewer)).posts.map((p) => p.id).filter((id) => id === inOne || id === inTwo);
        assert.deepEqual(await seen(PETE), [inOne]);
        assert.deepEqual(await seen(LINH), [inTwo]);

        assert.deepEqual(await act(db, { playerId: ADAM, tenantId: null, platform: false }, r, "suspend", { days: 7 }), FORBIDDEN, "not a platform moderator");
        assert.deepEqual(await act(db, platformAdmin(), r, "suspend", { days: 3 as never }), INVALID);
        const before = Date.now();
        assert.deepEqual(value(await act(db, platformAdmin(), r, "suspend", { days: 7 })), { status: "actioned" });
        const s = (await rows(`SELECT player_id, scope, until, reason_code, created_by FROM player_suspensions`))[0];
        assert.deepEqual([s.player_id, s.scope, s.reason_code, s.created_by], [SIONE, "all", "scam", OLIVIA]);
        assert.ok(Math.abs(new Date(s.until).getTime() - (before + 7 * 24 * HOUR)) < 60_000);
        assert.deepEqual(await seen(PETE), []);
        assert.deepEqual(await seen(LINH), [], "the other club's feed too");
        assert.deepEqual(await actions(), [{ actor_id: OLIVIA, target_type: "profile", target_id: SIONE, action: "suspend", reason: null, report_id: r }]);

        for (const days of [30, null] as const) {
          const again = await rawReport({ reporter: QUINN, target: inTwo, club: club2, queue: "platform" });
          assert.deepEqual(value(await act(db, platformAdmin(), again, "suspend", { days })), { status: "actioned" });
          await admin.query(`UPDATE content_reports SET reporter_id = NULL WHERE id = $1`, [again]);
        }
        assert.deepEqual((await rows(`SELECT until IS NULL AS forever FROM player_suspensions ORDER BY id`)).map((x) => x.forever), [false, false, true]);
        // Lifted (a closed report still serves to put it right): every club sees the posts again.
        assert.deepEqual(await act(db, clubAdmin(), r, "unsuspend"), FORBIDDEN, "the club sees the report, but lifting is the platform's");
        assert.deepEqual(value(await act(db, platformAdmin(), r, "unsuspend", { reason: "Mistaken report" })), { status: "actioned" });
        assert.deepEqual(await seen(PETE), [inOne]);
        assert.deepEqual(await seen(LINH), [inTwo]);
        assert.deepEqual((await actions()).at(-1), { actor_id: OLIVIA, target_type: "profile", target_id: SIONE, action: "unsuspend", reason: "Mistaken report", report_id: r });
      });

      test("the platform's queue: serious and overdue reports, the club named; remove is for good, and the file is kept", async () => {
        const linhPost = await post(LINH, club2, "Linh's words");
        const serious = await rawReport({ reporter: NAM, target: linhPost, club: club2, reason: "sexual" });
        const notYet = await rawReport({ reporter: SIONE, target: linhPost, club: club2, queue: "club" });
        const queue = await platformQueue(db, { viewerId: OLIVIA, platform: true });
        assert.deepEqual(ids(queue), [serious]);
        assert.deepEqual([queue[0].clubId, queue[0].clubName, queue[0].target.preview], [club2, "Hanoi Smash", "Linh's words"]);
        assert.deepEqual(await platformQueue(db, { viewerId: ADAM, platform: false }), [], "only for platform moderators");
        assert.deepEqual(await act(db, platformAdmin(), serious, "remove", { reason: "Breaks rule 4" }), { ok: true, value: { status: "actioned" } });
        assert.equal((await rows(`SELECT state FROM social_posts WHERE id = $1`, [linhPost]))[0].state, "removed");
        assert.equal((await report(notYet)).status, "actioned", "the platform closes every open report about it");
        assert.deepEqual(await act(db, platformAdmin(), serious, "restore"), INVALID, "removed is for good");
      });

      test("the deadlines job: at three quarters of a deadline the moderators are emailed once; an overdue club report moves to the platform", async () => {
        const target = await post(MIA, 1);
        const nearing = await rawReport({ reporter: PETE, target, club: 1, createdAgo: 19 * HOUR, dueIn: 5 * HOUR });
        const early = await rawReport({ reporter: QUINN, target, club: 1, createdAgo: HOUR, dueIn: 23 * HOUR });
        const late = await rawReport({ reporter: TAMA, target, club: 1, createdAgo: 25 * HOUR, dueIn: -HOUR });
        const seriousNear = await rawReport({ reporter: SIONE, target, club: 1, reason: "hate", createdAgo: 10 * HOUR, dueIn: 2 * HOUR });
        const closed = await rawReport({ reporter: ADAM, target, club: 1, createdAgo: 23 * HOUR, dueIn: HOUR });
        await admin.query(`UPDATE content_reports SET status = 'dismissed', handled_at = now() WHERE id = $1`, [closed]);

        const sent: DeadlineAlert[] = [];
        const fake = async (alert: DeadlineAlert) => (sent.push(alert), true);
        const result = await runModerationDeadlines(db, { send: fake });
        assert.deepEqual(result, { escalated: 1, alerted: 3, sent: true });
        assert.equal(sent.length, 1, "one email for the run");
        assert.deepEqual(sent[0].escalated.map((r) => r.id), [late]);
        assert.deepEqual(sent[0].nearing.map((r) => r.id).sort(), [nearing, late, seriousNear].sort());
        assert.deepEqual(sent[0].serious, []);
        assert.equal((await report(late)).queue, "platform");
        assert.equal((await report(nearing)).queue, "club", "not overdue: still the club's");
        for (const id of [nearing, late, seriousNear]) assert.ok((await report(id)).alerted_at, `${id} alerted`);
        for (const id of [early, closed]) assert.equal((await report(id)).alerted_at, null, `${id} not alerted`);
        assert.ok(ids(await platformQueue(db, { viewerId: OLIVIA, platform: true })).includes(late));
        assert.ok(!ids(await clubQueue(db, { tenantId: 1, viewerId: ADAM })).includes(late));

        // Again: nothing new.
        assert.deepEqual(await runModerationDeadlines(db, { send: fake }), { escalated: 0, alerted: 0, sent: false });
        assert.equal(sent.length, 1);
        assert.deepEqual(await actions(), [], "the job decides nothing about content");

        // An email that couldn't go is tried again next time.
        const again = await rawReport({ reporter: QUINN, target: await post(PETE, 1), club: 1, createdAgo: 20 * HOUR, dueIn: 4 * HOUR });
        assert.deepEqual(await runModerationDeadlines(db, { send: async () => false }), { escalated: 0, alerted: 0, sent: false });
        assert.equal((await report(again)).alerted_at, null);
        await assert.rejects(() => runModerationDeadlines(db, { send: async () => { throw new Error("mail down"); } }), /mail down/);
        assert.equal((await report(again)).alerted_at, null);
      });

      test("the deadlines job: a report past its deadline whose email failed is in the next run's email, once", async () => {
        const late = await rawReport({ reporter: PETE, target: await post(MIA, 1), club: 1, createdAgo: 25 * HOUR, dueIn: -HOUR });
        assert.deepEqual(await runModerationDeadlines(db, { send: async () => false }), { escalated: 1, alerted: 0, sent: false });
        assert.equal((await report(late)).queue, "platform", "the move stays");
        assert.equal((await report(late)).escalation_alerted_at, null);
        await assert.rejects(() => runModerationDeadlines(db, { send: async () => { throw new Error("mail down"); } }), /mail down/);
        assert.equal((await report(late)).escalation_alerted_at, null);

        const sent: DeadlineAlert[] = [];
        const fake = async (alert: DeadlineAlert) => (sent.push(alert), true);
        assert.deepEqual(await runModerationDeadlines(db, { send: fake }), { escalated: 0, alerted: 1, sent: true });
        assert.deepEqual(sent.map((a) => a.escalated.map((r) => r.id)), [[late]], "told now, though the move was an earlier run's");
        assert.ok((await report(late)).escalation_alerted_at);
        assert.deepEqual(await runModerationDeadlines(db, { send: fake }), { escalated: 0, alerted: 0, sent: false });
        assert.equal(sent.length, 1, "and only once");
        // A serious report past its deadline was never a club's: it isn't listed as moved.
        await rawReport({ reporter: QUINN, target: await post(PETE, 1), club: 1, reason: "hate", createdAgo: 13 * HOUR, dueIn: -HOUR });
        await runModerationDeadlines(db, { send: fake });
        assert.deepEqual(sent.at(-1)!.escalated, []);
      });

      test("the deadlines job's next moment (the compute diet): nothing open is never; else the earliest move or email, and a run moves it on", async () => {
        const env = { PLATFORM_MODERATOR_EMAILS: MODERATORS };
        assert.equal(await nextModerationDue(db, env), null, "no open report: nothing will be due until one is filed");
        const target = await post(MIA, 1);
        // A club report filed an hour ago, 24 hours: three quarters at 18 h, the move at 24 h.
        const fresh = await rawReport({ reporter: PETE, target, club: 1, createdAgo: HOUR, dueIn: 23 * HOUR });
        const created = new Date((await report(fresh)).created_at as Date).getTime();
        const due = new Date((await report(fresh)).due_at as Date).getTime();
        const at = await nextModerationDue(db, env);
        assert.ok(at && Math.abs(at.getTime() - (created + (due - created) * 0.75)) < 1000, "the email at three quarters");
        // Without a moderator address only the move counts (nothing is marked then, so the email can't be "due").
        assert.ok(Math.abs((await nextModerationDue(db, {}))!.getTime() - due) < 1000);
        // Due now: the job runs, marks it, and the next moment is the move.
        const nearing = await rawReport({ reporter: QUINN, target, club: 1, createdAgo: 20 * HOUR, dueIn: 4 * HOUR });
        assert.ok((await nextModerationDue(db, env))!.getTime() <= Date.now());
        await runModerationDeadlines(db, { send: async () => true, env });
        const next = (await nextModerationDue(db, env))!.getTime();
        assert.ok(next > Date.now(), "nothing due right after a run");
        assert.ok(Math.abs(next - new Date((await report(nearing)).due_at as Date).getTime()) < 1000, "the next is the nearing report's move");
        // A closed report counts no more.
        await admin.query(`UPDATE content_reports SET status = 'dismissed', handled_at = now() WHERE id = ANY($1::bigint[])`, [[fresh, nearing]]);
        assert.equal(await nextModerationDue(db, env), null);
      });

      test("the deadlines job with no moderator address: the moves are made, nothing is marked, and a warning gives the counts", async (t) => {
        const target = await post(MIA, 1, "Words that stay out of logs");
        const late = await rawReport({ reporter: PETE, target, club: 1, createdAgo: 25 * HOUR, dueIn: -HOUR });
        const nearing = await rawReport({ reporter: QUINN, target, club: 1, createdAgo: 20 * HOUR, dueIn: 4 * HOUR });
        const warn = t.mock.method(console, "warn", () => {});
        let called = 0;
        await withEnv({ PLATFORM_MODERATOR_EMAILS: undefined }, async () => {
          assert.deepEqual(await runModerationDeadlines(db, { send: async () => (called++, true) }), { escalated: 1, alerted: 0, sent: false });
        });
        assert.equal(called, 0, "no email is attempted");
        assert.equal((await report(late)).queue, "platform");
        for (const id of [late, nearing]) {
          const r = await report(id);
          assert.deepEqual([r.alerted_at, r.escalation_alerted_at], [null, null], `${id} not marked`);
        }
        assert.equal(warn.mock.callCount(), 1);
        const said = warn.mock.calls[0].arguments.map(String).join(" ");
        assert.match(said, /PLATFORM_MODERATOR_EMAILS/);
        assert.match(said, /1 moved/);
        assert.match(said, /2 near or past/);
        assert.ok(!said.includes("#") && !said.includes("Words"), "counts only: no report numbers, no content");
      });

      test("the deadlines job's real email: the platform's moderators, never the club's alert list", async () => {
        const target = await post(MIA, 1, "Words that stay out of email");
        await rawReport({ reporter: PETE, target, club: 1, createdAgo: 25 * HOUR, dueIn: -HOUR });
        clearCapturedOutbox();
        assert.deepEqual(await runModerationDeadlines(db), { escalated: 1, alerted: 1, sent: true });
        const box = capturedOutbox();
        assert.equal(box.length, 1);
        assert.deepEqual(box[0].to, ["mods@platform.test", "second.mod@platform.test"]);
        assert.ok(!`${box[0].text}${box[0].html}`.includes("Words that stay out of email"));
      });
    });
  }
});
