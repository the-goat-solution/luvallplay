// Build sheet item C7: moderation and privacy review of Community's tags and club covers. Reporting a tag (only the
// person tagged), reporting a club's cover (anyone who sees it; always the platform's), both in the EXISTING review
// queues; a moderator taking down someone else's post or comment from the app through those queues; the author told;
// an edit can't scrub what was reported. Against a real Postgres, with two clubs, once as the database owner
// (TENANT_SCOPE=off) and once as the app's role for one club (TENANT_SCOPE=enforce). Made-up people only.
import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { randomBytes } from "node:crypto";
import pg from "pg";
import { COMMUNITY_RULES_VERSION, TARGET_TYPES, isTakenDownInPlace, tagToken } from "@luvallplay/core/social";
import { NOTICE_TYPES } from "@luvallplay/core/notices";
import { ENDPOINTS } from "@luvallplay/api/contract";
import { reportRequest } from "@luvallplay/api/schemas";
import { migrate } from "../scripts/db/migrate.mjs";
import { fileReport } from "../lib/moderation/reports.ts";
import { moderationSeal } from "../lib/moderation/seal.ts";
import { act, clubQueue, platformQueue, type TakenDown } from "../lib/moderation/queue.ts";
import { moderatorScope, removeAsModerator } from "../lib/moderation/moderator-remove.ts";
import { takedownNotice, tellAboutTakedown } from "../lib/moderation/takedown-notice.ts";
import { parseTagRef } from "../lib/social/tag-reports.ts";
import "../lib/moderation/cover-reports.ts";
import { newPublicId } from "../lib/social/public-id.ts";
import { addComment, editComment } from "../lib/social/comments.ts";
import { createPost, editPost } from "../lib/social/posts.ts";
import { tellAboutMentions } from "../lib/social/mentions.ts";
import { tellAboutReply } from "../lib/social/replies.ts";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `moderation_community_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");
const NOT_FOUND = { ok: false, code: "not_found" } as const;
const key = () => randomBytes(32).toString("base64");
type TxClient = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; command?: string }>; release(destroy?: Error | boolean): void };

// ── No database ─────────────────────────────────────────────────────────────

test("the two new kinds of report target, and which are taken down in place", () => {
  // Community's two, and after them the Marketplace's trade rating (0069).
  assert.deepEqual(TARGET_TYPES.slice(-3), ["tag", "club_cover", "trade_rating"]);
  assert.equal(isTakenDownInPlace("club_cover"), true);
  assert.equal(isTakenDownInPlace("gallery_photo"), true);
  assert.equal(isTakenDownInPlace("tag"), false, "a tag is taken off in social_tags, not through the club functions");
  assert.equal(isTakenDownInPlace("post"), false);
  // The contract takes them, and the new endpoint is behind a write limit that fails closed.
  assert.equal(reportRequest.safeParse({ targetType: "tag", targetId: "post:12", reason: "harassment" }).success, true);
  assert.equal(reportRequest.safeParse({ targetType: "club_cover", targetId: "three-wolves", reason: "sexual" }).success, true);
  const remove = ENDPOINTS["moderation.remove"];
  assert.equal(remove.method, "POST");
  assert.equal(remove.auth, "session");
  assert.equal((remove.rateLimit as { failClosed?: boolean }).failClosed, true);
  // The notice type: social kind, an icon the app has.
  assert.deepEqual(NOTICE_TYPES.moderated, { kind: "social", icon: "close", tone: "accent" });
});

test("a tag is named by the post or the comment it is in, nothing else", () => {
  assert.deepEqual(parseTagRef("post:12"), { kind: "post", id: 12 });
  assert.deepEqual(parseTagRef("comment:7"), { kind: "comment", id: 7 });
  for (const bad of ["12", 12, "post:0", "post:-1", "post:01", "tag:3", "post:12 ", " post:12", "post:1;DROP", "post:99999999999999999", null, {}, ["post:1"]]) {
    assert.equal(parseTagRef(bad), null, String(bad));
  }
});

test("a failed notice logs what kind of failure it was, never the database's message (which can carry a row's values)", async (t) => {
  const logged: unknown[][] = [];
  t.mock.method(console, "error", (...args: unknown[]) => void logged.push(args));
  const failing = { query: async () => { throw Object.assign(new Error('duplicate key value violates unique constraint: Key (email)=(mia@example.test) already exists'), { code: "23505" }); } };
  const event = { postId: 1, commentId: 2, writerId: 3, clubId: 1 } as never;
  assert.equal(await tellAboutMentions(failing as never, event), false);
  assert.equal(await tellAboutReply(failing as never, event), false);
  assert.equal(await tellAboutTakedown(failing as never, { targetType: "post", targetId: 1, authorId: 3, action: "hide", postId: 1 }, 2), false);
  assert.equal(logged.length, 3);
  for (const line of logged) assert.doesNotMatch(line.map(String).join(" "), /mia@example|Key \(/);
  assert.deepEqual(logged.slice(0, 2).map((l) => l[1]), ["23505", "23505"]);
});

// ── Against a database ──────────────────────────────────────────────────────

describe("tags and covers in the review queues, and moderators taking content down", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const saved = { ...process.env };
  let admin: pg.Client;
  let database: typeof import("../lib/database.ts");
  let club2 = 0;
  // Seed accounts in Three Wolves (club 1): 1 its owner and a platform moderator, 2 an admin, 3 Mia, 4 Pete, 5 Quinn,
  // 7 Sione (also in club 2), 8 Tama.
  const OWNER = 1;
  const ADMIN = 2;
  const MIA = 3;
  const PETE = 4;
  const QUINN = 5;
  const SIONE = 7;
  const TAMA = 8;
  // Hanoi Smash (club 2) only.
  let LINH = 0;
  let NAM = 0;
  const KEYS = { MODERATION_KEKS: `m1:${key()}` };
  const seal = moderationSeal(KEYS);
  const rows = async (text: string, params: unknown[] = []) => (await admin.query(text, params)).rows;
  const publicIds = new Map<number, string>();
  const tag = (playerId: number) => tagToken(publicIds.get(playerId)!);

  async function join(playerId: number, displayName: string) {
    const publicId = newPublicId();
    await admin.query(`INSERT INTO social_profiles (player_id, public_id, display_name, visibility, adult_confirmed_at, rules_version) VALUES ($1, $2, $3, 'club', now(), $4)`, [playerId, publicId, displayName, COMMUNITY_RULES_VERSION]);
    publicIds.set(playerId, publicId);
  }
  async function everyone() {
    for (const [id, name] of [[OWNER, "Owner O"], [ADMIN, "Admin A"], [MIA, "Smash Queen"], [PETE, "Pete the Smash"], [QUINN, "Quinn Q"], [SIONE, "Sione S"], [TAMA, "Tama T"], [LINH, "Linh N"], [NAM, "Nam T"]] as const) await join(id, name);
  }
  /** A cover for a club, as lib/club-cover.ts leaves it: an approved row and the theme naming it. */
  async function cover(clubId: number, uploadedBy: number, url = `https://blob.test/clubs/${clubId}/cover-${randomBytes(4).toString("hex")}.webp`) {
    const id = Number(
      (
        await rows(
          `INSERT INTO club_covers (tenant_id, uploaded_by, status, file_url, alt, width, height, bytes, reason) VALUES ($1, $2, 'approved', $3, 'Courts at dusk', 1500, 500, 1000, 'checked') RETURNING id`,
          [clubId, uploadedBy, url],
        )
      )[0].id,
    );
    await admin.query(`UPDATE tenants SET theme = COALESCE(theme, '{}'::jsonb) || jsonb_build_object('coverUrl', $2::text, 'coverAlt', 'Courts at dusk') WHERE id = $1`, [clubId, url]);
    return { id, url };
  }
  const theme = async (id: number) => (await rows(`SELECT theme FROM tenants WHERE id = $1`, [id]))[0].theme as Record<string, unknown>;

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
         SELECT 'hanoi-smash', 'Hanoi Smash', 'active', 'VN', 'han', 'Asia/Ho_Chi_Minh', 'VND', languages, sports, payment_mode, incorporated, 'none', '{}'::jsonb, theme, terms FROM tenants WHERE slug = 'three-wolves' RETURNING id`,
      )
    ).rows[0].id;
    await admin.query(`UPDATE tenants SET status = 'active' WHERE id = 1`);
    [LINH, NAM] = (await admin.query(`INSERT INTO players (email, first_name, last_name) VALUES ('linh@hanoi.test', 'Linh', 'Nguyenova'), ('nam@hanoi.test', 'Nam', 'Tranova') RETURNING id`)).rows.map((r) => Number(r.id));
    await admin.query(`INSERT INTO club_members (tenant_id, user_id, role, status) VALUES ($1, $2, 'member', 'active'), ($1, $3, 'admin', 'active'), ($1, $4, 'member', 'active')`, [club2, LINH, NAM, SIONE]);
    await admin.query(`INSERT INTO club_roles (tenant_id, player_id, role) VALUES ($1, $2, 'admin')`, [club2, NAM]);
    process.env.POSTGRES_URL = urlFor(NAME);
    process.env.DATABASE_DRIVER = "postgres";
    process.env.TENANT_SLUG = "three-wolves";
    delete process.env.TENANT_SCOPE;
    delete process.env.APP_DATABASE_URL;
    delete process.env.VERCEL_ENV;
    delete process.env.SOCIAL_PILOT_TENANTS;
    delete process.env.MODERATION_KEKS;
    process.env.SOCIAL_AVAILABILITY = "available";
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

  test("migration 0055: both checks take the two kinds, the three functions are the app's alone, and a cover's take-down is exact", async () => {
    for (const type of ["tag", "club_cover"]) {
      const id = Number((await rows(`INSERT INTO content_reports (target_type, target_id, club_id, reason, severity, queue, due_at) VALUES ($1, 1, 1, 'spam', 'normal', 'platform', now()) RETURNING id`, [type]))[0].id);
      await admin.query(`INSERT INTO moderation_actions (actor_id, target_type, target_id, action, report_id) VALUES ($1, $2, 1, 'dismiss', $3)`, [ADMIN, type, id]);
    }
    await assert.rejects(admin.query(`INSERT INTO content_reports (target_type, target_id, reason, severity, queue, due_at) VALUES ('cover', 1, 'spam', 'normal', 'platform', now())`), /content_reports_target_type_check/);
    await admin.query(`TRUNCATE moderation_evidence, moderation_actions, content_reports`);

    const fns = await rows(
      `SELECT p.proname, p.prosecdef, p.proconfig::text AS config,
              has_function_privilege('luvallplay_app', p.oid, 'EXECUTE') AS app, has_function_privilege('public', p.oid, 'EXECUTE') AS anyone
       FROM pg_proc p WHERE p.proname IN ('moderation_club_target', 'moderation_take_down', 'moderation_club_cover') ORDER BY 1`,
    );
    for (const f of fns) assert.deepEqual({ ...f, proname: undefined }, { proname: undefined, prosecdef: true, config: `{"search_path=public, pg_temp"}`, app: true, anyone: false }, String(f.proname));
    assert.equal(fns.length, 3);

    const c = await cover(club2, NAM);
    // The cover lookup: only the approved cover that the active club's theme names now.
    assert.deepEqual(await rows(`SELECT id, uploaded_by, file_url, alt FROM moderation_club_cover($1)`, [club2]), [{ id: c.id, uploaded_by: NAM, file_url: c.url, alt: "Courts at dusk" }]);
    await admin.query(`UPDATE tenants SET status = 'suspended' WHERE id = $1`, [club2]);
    assert.deepEqual(await rows(`SELECT id FROM moderation_club_cover($1)`, [club2]), [], "a club that isn't active");
    await admin.query(`UPDATE tenants SET status = 'active' WHERE id = $1`, [club2]);
    await admin.query(`UPDATE tenants SET theme = theme || '{"coverUrl": "https://blob.test/other.webp"}'::jsonb WHERE id = $1`, [club2]);
    assert.deepEqual(await rows(`SELECT id FROM moderation_club_cover($1)`, [club2]), [], "a theme naming another picture");
    await admin.query(`UPDATE tenants SET theme = theme || jsonb_build_object('coverUrl', $2::text) WHERE id = $1`, [club2, c.url]);

    // The queue's read answers only once someone has reported it.
    assert.deepEqual(await rows(`SELECT * FROM moderation_club_target('club_cover', $1)`, [c.id]), []);
    const takeDown = async (reportId: number, id: number) => (await rows(`SELECT moderation_take_down($1, 'club_cover', $2) AS done`, [reportId, id]))[0].done;
    const reported = Number((await rows(`INSERT INTO content_reports (target_type, target_id, club_id, reason, severity, queue, due_at) VALUES ('club_cover', $1, $2, 'spam', 'normal', 'platform', now()) RETURNING id`, [c.id, club2]))[0].id);
    assert.deepEqual(await rows(`SELECT author_id, words, picture_url, state FROM moderation_club_target('club_cover', $1)`, [c.id]), [{ author_id: NAM, words: "Courts at dusk", picture_url: c.url, state: "visible" }]);
    assert.equal(await takeDown(reported, c.id + 1000), false, "another id");
    await admin.query(`UPDATE content_reports SET status = 'dismissed', handled_at = now() WHERE id = $1`, [reported]);
    assert.equal(await takeDown(reported, c.id), false, "a closed report");
    await admin.query(`UPDATE content_reports SET status = 'open', handled_at = NULL WHERE id = $1`, [reported]);
    // A newer cover replaced it meanwhile: the old one goes, the theme keeps the new one.
    const newer = `https://blob.test/clubs/${club2}/newer.webp`;
    await admin.query(`UPDATE tenants SET theme = theme || jsonb_build_object('coverUrl', $2::text) WHERE id = $1`, [club2, newer]);
    assert.equal(await takeDown(reported, c.id), true);
    assert.deepEqual((await rows(`SELECT status, file_url, removed_at IS NOT NULL AS gone FROM club_covers WHERE id = $1`, [c.id]))[0], { status: "removed", file_url: null, gone: true });
    assert.equal((await theme(club2)).coverUrl, newer, "a newer cover stays");
    assert.equal(await takeDown(reported, c.id), false, "twice changes nothing");
    assert.deepEqual(await rows(`SELECT state FROM moderation_club_target('club_cover', $1)`, [c.id]), [{ state: null }]);
    await admin.query(`TRUNCATE moderation_evidence, moderation_actions, content_reports`);
    await admin.query(`UPDATE tenants SET theme = theme - 'coverUrl' - 'coverAlt' WHERE id = $1`, [club2]);
  });

  for (const mode of ["off", "enforce"] as const) {
    describe(`TENANT_SCOPE=${mode}`, () => {
      let db: { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>; connect: () => Promise<TxClient> };
      before(async () => {
        await database.closeDatabase();
        process.env.TENANT_SCOPE = mode;
        db = { query: (text, params) => database.sql.query(text, params), connect: () => database.sql.connect() };
      });
      beforeEach(async () => {
        await admin.query(`TRUNCATE content_reports, moderation_evidence, moderation_actions CASCADE`);
        await admin.query(`TRUNCATE social_post_photos, social_follows, user_blocks, social_tags, social_kudos, social_comments, social_posts, social_club_bans, social_profiles, player_suspensions`);
        await admin.query(`TRUNCATE club_covers`);
        await admin.query(`UPDATE tenants SET theme = theme - 'coverUrl' - 'coverAlt', privacy = 'public'`);
        await admin.query(`INSERT INTO tenant_modules (tenant_id, module_id, enabled) VALUES (1, 'social', true), ($1, 'social', true) ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = true`, [club2]);
        publicIds.clear();
        await everyone();
      });
      const report = (reporterId: number, targetType: "tag" | "club_cover" | "post" | "comment", targetId: unknown, reason = "harassment") =>
        fileReport(db, seal, { reporterId, targetType, targetId, reason: reason as "harassment" });
      const reportRow = async (id: number) => (await rows(`SELECT target_type, target_id::int AS target_id, club_id, queue, severity, status FROM content_reports WHERE id = $1`, [id]))[0];

      test("reporting a tag: only the person tagged, by the post or comment it is in; routed by the reports' own rules", async () => {
        const made = await createPost(db, MIA, { clubId: 1, body: `look at ${tag(PETE)} ${tag(QUINN)}` });
        assert.ok(made.ok);
        const postId = made.ok ? made.value.id : 0;
        const tagId = Number((await rows(`SELECT id FROM social_tags WHERE post_id = $1 AND tagged_id = $2`, [postId, PETE]))[0].id);
        // Anyone but the tagged person, a made-up reference, the writer: all the same answer.
        assert.deepEqual(await report(TAMA, "tag", `post:${postId}`), NOT_FOUND, "someone not tagged");
        assert.deepEqual(await report(MIA, "tag", `post:${postId}`), NOT_FOUND, "the writer");
        assert.deepEqual(await report(PETE, "tag", `post:${postId + 99}`), NOT_FOUND);
        assert.deepEqual(await report(PETE, "tag", tagId), NOT_FOUND, "a tag id is never accepted");
        assert.deepEqual(await report(PETE, "tag", `comment:${postId}`), NOT_FOUND);
        const r = await report(PETE, "tag", `post:${postId}`);
        assert.ok(r.ok, JSON.stringify(r));
        assert.deepEqual(await reportRow(r.ok ? r.value.id : 0), { target_type: "tag", target_id: tagId, club_id: 1, queue: "club", severity: "normal", status: "open" });
        assert.deepEqual(await report(PETE, "tag", `post:${postId}`), { ok: false, code: "duplicate" });
        // A serious reason goes to the platform; a tag placed by one of the club's admins too.
        const q = await report(QUINN, "tag", `post:${postId}`, "hate");
        assert.equal((await reportRow(q.ok ? q.value.id : 0)).queue, "platform");
        const byAdmin = await createPost(db, ADMIN, { clubId: 1, body: `hi ${tag(PETE)}` });
        const a = await report(PETE, "tag", `post:${byAdmin.ok ? byAdmin.value.id : 0}`);
        assert.equal((await reportRow(a.ok ? a.value.id : 0)).queue, "platform", "about one of the club's admins");
        // A block made after the words doesn't stop the person tagged from reporting (the harasser can't block first).
        const later = await createPost(db, MIA, { clubId: 1, body: `again ${tag(TAMA)}` });
        await admin.query(`INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [MIA, TAMA]);
        assert.equal((await report(TAMA, "tag", `post:${later.ok ? later.value.id : 0}`)).ok, true);
        // A tag they took off can still be reported; one in a comment by the comment.
        const c = await addComment(db, QUINN, postId, `yes ${tag(SIONE)}`);
        const commentId = c.ok ? c.value.id : 0;
        await admin.query(`UPDATE social_tags SET removed_at = now() WHERE comment_id = $1`, [commentId]);
        const rc = await report(SIONE, "tag", `comment:${commentId}`);
        assert.ok(rc.ok);
        assert.equal((await reportRow(rc.ok ? rc.value.id : 0)).club_id, 1);
        // Hidden words can't be reported (nobody sees them).
        await admin.query(`UPDATE social_comments SET state = 'hidden' WHERE id = $1`, [commentId]);
        await admin.query(`TRUNCATE content_reports CASCADE`);
        assert.deepEqual(await report(SIONE, "tag", `comment:${commentId}`), NOT_FOUND);
      });

      test("a reported tag in the queue: shown with its words; Hide takes it off and tells the writer; nothing to restore", async () => {
        const made = await createPost(db, MIA, { clubId: 1, body: `look at ${tag(PETE)}` });
        const postId = made.ok ? made.value.id : 0;
        const r = await report(PETE, "tag", `post:${postId}`);
        const reportId = r.ok ? r.value.id : 0;
        const queue = await clubQueue(db, { tenantId: 1, viewerId: ADMIN }, { seal });
        if (mode === "enforce" || mode === "off") {
          const item = queue.find((i) => i.reportId === reportId);
          assert.ok(item, "in the club's queue");
          assert.equal(item.target.type, "tag");
          assert.equal(item.target.state, "visible");
          assert.equal(item.target.preview, `look at ${tag(PETE)}`);
          assert.equal(item.target.author?.displayName, "Smash Queen");
          assert.equal(item.authorKnown, true);
        }
        const told: TakenDown[] = [];
        assert.deepEqual(await act(db, { playerId: ADMIN, tenantId: 1, platform: false }, reportId, "restore"), { ok: false, code: "invalid" });
        const done = await act(db, { playerId: ADMIN, tenantId: 1, platform: false }, reportId, "hide", { onTakenDown: (w) => told.push(w) });
        assert.deepEqual(done, { ok: true, value: { status: "actioned" } });
        assert.equal((await rows(`SELECT removed_at IS NOT NULL AS off FROM social_tags WHERE post_id = $1`, [postId]))[0].off, true);
        assert.equal((await rows(`SELECT state FROM social_posts WHERE id = $1`, [postId]))[0].state, "visible", "the words stay");
        assert.deepEqual(told, [{ targetType: "tag", targetId: Number((await rows(`SELECT id FROM social_tags WHERE post_id = $1`, [postId]))[0].id), authorId: MIA, action: "hide", postId, clubId: 1 }]);
        const logged = await rows(`SELECT target_type, action, club_id FROM moderation_actions WHERE report_id = $1`, [reportId]);
        assert.deepEqual(logged, [{ target_type: "tag", action: "hide", club_id: 1 }]);
        // The club can still switch the writer off from a new report about another of their tags.
        const again = await createPost(db, MIA, { clubId: 1, body: `still ${tag(PETE)}` });
        const r2 = await report(PETE, "tag", `post:${again.ok ? again.value.id : 0}`);
        assert.deepEqual(await act(db, { playerId: ADMIN, tenantId: 1, platform: false }, r2.ok ? r2.value.id : 0, "club_ban"), { ok: true, value: { status: "actioned" } });
        assert.equal((await rows(`SELECT count(*)::int AS n FROM social_club_bans WHERE club_id = 1 AND player_id = $1`, [MIA]))[0].n, 1);
      });

      test("reporting a club's cover: anyone who sees it, always the platform's queue; a private club's only by its members", async () => {
        const c = await cover(club2, NAM);
        // Mia is in club 1 only; the cover is club 2's (row-level security hides club_covers across clubs under enforce).
        const r = await report(MIA, "club_cover", "hanoi-smash", "spam");
        assert.ok(r.ok, JSON.stringify(r));
        assert.deepEqual(await reportRow(r.ok ? r.value.id : 0), { target_type: "club_cover", target_id: c.id, club_id: club2, queue: "platform", severity: "normal", status: "open" });
        assert.deepEqual(await report(NAM, "club_cover", "hanoi-smash"), NOT_FOUND, "the admin who set it");
        assert.deepEqual(await report(MIA, "club_cover", "three-wolves"), NOT_FOUND, "a club with no cover");
        assert.deepEqual(await report(MIA, "club_cover", "no-such-club"), NOT_FOUND);
        assert.deepEqual(await report(MIA, "club_cover", "Hanoi Smash"), NOT_FOUND, "not a slug");
        assert.deepEqual(await report(MIA, "club_cover", c.id), NOT_FOUND, "a cover id is never accepted");
        // A private club: never shown to a non-member, so never reportable by one; its own members still can.
        await admin.query(`UPDATE tenants SET privacy = 'private' WHERE id = $1`, [club2]);
        assert.deepEqual(await report(TAMA, "club_cover", "hanoi-smash"), NOT_FOUND);
        if (mode === "off") assert.equal((await report(LINH, "club_cover", "hanoi-smash")).ok, true, "a member");
        // A cover only ever reaches the platform's queue: never a club's, whatever the reason.
        await admin.query(`UPDATE tenants SET privacy = 'public' WHERE id = $1`, [club2]);
        assert.deepEqual(
          (await clubQueue(db, { tenantId: club2, viewerId: NAM }, { seal })).filter((i) => i.target.type === "club_cover"),
          [],
        );
      });

      test("a reported cover in the platform's queue: the picture and alt shown; Hide takes it off the club's page and tells its uploader", async () => {
        const c = await cover(club2, NAM);
        const r = await report(MIA, "club_cover", "hanoi-smash", "sexual");
        const reportId = r.ok ? r.value.id : 0;
        const item = (await platformQueue(db, { viewerId: OWNER, platform: true }, { seal })).find((i) => i.reportId === reportId);
        assert.ok(item);
        assert.equal(item.target.type, "club_cover");
        assert.equal(item.target.state, "visible");
        assert.equal(item.target.preview, "Courts at dusk");
        assert.equal(item.target.photoUrl, c.url);
        assert.equal(item.queue, "platform");
        // A club's admin can't act on it (it isn't the club's), and a cover has no restore and no club switch-off.
        assert.deepEqual(await act(db, { playerId: ADMIN, tenantId: 1, platform: false }, reportId, "hide"), NOT_FOUND);
        const told: TakenDown[] = [];
        const done = await act(db, { playerId: OWNER, tenantId: null, platform: true }, reportId, "hide", { onTakenDown: (w) => told.push(w) });
        assert.deepEqual(done, { ok: true, value: { status: "actioned" } });
        assert.deepEqual((await rows(`SELECT status, file_url FROM club_covers WHERE id = $1`, [c.id]))[0], { status: "removed", file_url: null });
        assert.equal((await theme(club2)).coverUrl, undefined);
        assert.equal((await theme(club2)).coverAlt, undefined);
        assert.deepEqual(told, [{ targetType: "club_cover", targetId: c.id, authorId: NAM, action: "hide", clubId: club2, coverUrl: c.url }]);
        // Afterwards: nothing to restore.
        assert.deepEqual(await act(db, { playerId: OWNER, tenantId: null, platform: true }, reportId, "restore"), { ok: false, code: "invalid" });
        const handled = (await platformQueue(db, { viewerId: OWNER, platform: true }, { seal, handled: true })).find((i) => i.reportId === reportId);
        assert.equal(handled?.target.preview, null, "the taken-down cover is gone");
      });

      test("an edit can't scrub what was reported: an open report on the words, or on a tag in them, holds them until a moderator looks", async () => {
        const made = await createPost(db, MIA, { clubId: 1, body: `hi ${tag(PETE)}` });
        const postId = made.ok ? made.value.id : 0;
        assert.equal((await editPost(db, MIA, postId, "hi there")).ok, true, "the control");
        const again = await editPost(db, MIA, postId, `hi ${tag(PETE)}`);
        assert.equal(again.ok, true);
        const r = await report(PETE, "tag", `post:${postId}`);
        assert.ok(r.ok);
        assert.deepEqual(await editPost(db, MIA, postId, "nothing to see"), { ok: false, code: "under_review" });
        assert.equal((await rows(`SELECT removed_at FROM social_tags WHERE post_id = $1 AND tagged_id = $2`, [postId, PETE]))[0].removed_at, null, "the reported tag stays in the words");
        await act(db, { playerId: ADMIN, tenantId: 1, platform: false }, r.ok ? r.value.id : 0, "dismiss");
        assert.equal((await editPost(db, MIA, postId, "nothing to see")).ok, true, "looked at: editable again");
        // A comment reported as itself.
        const c = await addComment(db, MIA, postId, "rude words");
        const commentId = c.ok ? c.value.id : 0;
        const rc = await report(PETE, "comment", commentId);
        assert.ok(rc.ok);
        assert.deepEqual(await editComment(db, MIA, commentId, "kind words"), { ok: false, code: "under_review" });
        assert.equal((await rows(`SELECT body FROM social_comments WHERE id = $1`, [commentId]))[0].body, "rude words");
      });

      test("a club's admin takes down a member's post from the app: through a report of theirs and the queue's own hide", async () => {
        const ctx = { deploymentClubId: 1, clubQueueOpen: true };
        const made = await createPost(db, MIA, { clubId: 1, body: "spam spam" });
        const postId = made.ok ? made.value.id : 0;
        assert.deepEqual(await moderatorScope(db, ADMIN, ctx), { everywhere: false, clubIds: [1] });
        assert.deepEqual(await moderatorScope(db, PETE, ctx), { everywhere: false, clubIds: [] });
        assert.deepEqual(await moderatorScope(db, ADMIN, { ...ctx, clubQueueOpen: false }), { everywhere: false, clubIds: [] });
        // Not a moderator, or the club's review queue closed, or another deployment's club: forbidden.
        assert.deepEqual(await removeAsModerator(db, seal, PETE, { targetType: "post", targetId: postId, reason: "spam" }, ctx), { ok: false, code: "forbidden" });
        assert.deepEqual(await removeAsModerator(db, seal, ADMIN, { targetType: "post", targetId: postId, reason: "spam" }, { ...ctx, clubQueueOpen: false }), { ok: false, code: "forbidden" });
        assert.deepEqual(await removeAsModerator(db, seal, ADMIN, { targetType: "post", targetId: postId, reason: "spam" }, { ...ctx, deploymentClubId: club2 }), { ok: false, code: "forbidden" });
        assert.deepEqual(await removeAsModerator(db, seal, ADMIN, { targetType: "post", targetId: postId, reason: "nonsense" }, ctx), { ok: false, code: "invalid_reason" });
        assert.deepEqual(await removeAsModerator(db, seal, ADMIN, { targetType: "post", targetId: postId + 99, reason: "spam" }, ctx), NOT_FOUND);
        assert.equal((await rows(`SELECT count(*)::int AS n FROM content_reports`))[0].n, 0, "nothing filed by a refusal");
        const told: TakenDown[] = [];
        const r = await removeAsModerator(db, seal, ADMIN, { targetType: "post", targetId: postId, reason: "spam" }, ctx, { onTakenDown: (w) => told.push(w) });
        assert.ok(r.ok, JSON.stringify(r));
        assert.equal(r.ok && r.value.status, "hidden");
        assert.equal((await rows(`SELECT state FROM social_posts WHERE id = $1`, [postId]))[0].state, "hidden");
        const rep = await reportRow(r.ok ? r.value.reportId : 0);
        assert.deepEqual(rep, { target_type: "post", target_id: postId, club_id: 1, queue: "club", severity: "normal", status: "actioned" });
        assert.deepEqual(await rows(`SELECT actor_id, action, club_id FROM moderation_actions`), [{ actor_id: ADMIN, action: "hide", club_id: 1 }]);
        assert.deepEqual(told, [{ targetType: "post", targetId: postId, authorId: MIA, action: "hide", postId, clubId: 1 }]);
        // In the club's handled list, where it can be put right.
        const handled = await clubQueue(db, { tenantId: 1, viewerId: ADMIN }, { seal, handled: true });
        assert.equal(handled.some((i) => i.reportId === (r.ok ? r.value.reportId : 0)), true);
        assert.deepEqual(await act(db, { playerId: ADMIN, tenantId: 1, platform: false }, r.ok ? r.value.reportId : 0, "restore"), { ok: true, value: { status: "actioned" } });
        assert.equal((await rows(`SELECT state FROM social_posts WHERE id = $1`, [postId]))[0].state, "visible");
        // Their own post is theirs to delete, not to moderate; content by one of the club's staff is the platform's.
        const own = await createPost(db, ADMIN, { clubId: 1, body: "mine" });
        assert.deepEqual(await removeAsModerator(db, seal, ADMIN, { targetType: "post", targetId: own.ok ? own.value.id : 0, reason: "spam" }, ctx), NOT_FOUND);
        const staff = await createPost(db, OWNER, { clubId: 1, body: "owner's" });
        assert.deepEqual(await removeAsModerator(db, seal, ADMIN, { targetType: "post", targetId: staff.ok ? staff.value.id : 0, reason: "spam" }, ctx), { ok: false, code: "forbidden" });
        // Content the moderator can't see: not found (a block hides it from them).
        const hidden = await createPost(db, QUINN, { clubId: 1, body: "q" });
        await admin.query(`INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [QUINN, ADMIN]);
        assert.deepEqual(await removeAsModerator(db, seal, ADMIN, { targetType: "post", targetId: hidden.ok ? hidden.value.id : 0, reason: "spam" }, ctx), NOT_FOUND);
      });

      test("a serious reason: a club's admin takes it out of sight at once; the report stays open for Luvallplay's moderators", async () => {
        const ctx = { deploymentClubId: 1, clubQueueOpen: true };
        const made = await createPost(db, PETE, { clubId: 1, body: "words" });
        const postId = made.ok ? made.value.id : 0;
        const c = await addComment(db, MIA, postId, "awful words");
        const commentId = c.ok ? c.value.id : 0;
        const told: TakenDown[] = [];
        const r = await removeAsModerator(db, seal, ADMIN, { targetType: "comment", targetId: commentId, reason: "hate" }, ctx, { onTakenDown: (w) => told.push(w) });
        assert.ok(r.ok, JSON.stringify(r));
        assert.deepEqual(r.ok && { status: r.value.status, serious: r.value.serious }, { status: "hidden_for_review", serious: true });
        assert.equal((await rows(`SELECT state FROM social_comments WHERE id = $1`, [commentId]))[0].state, "hidden");
        assert.deepEqual(await reportRow(r.ok ? r.value.reportId : 0), { target_type: "comment", target_id: commentId, club_id: 1, queue: "platform", severity: "serious", status: "open" });
        assert.deepEqual(await rows(`SELECT actor_id, action, club_id FROM moderation_actions`), [{ actor_id: ADMIN, action: "hide", club_id: 1 }]);
        assert.deepEqual(told, [{ targetType: "comment", targetId: commentId, authorId: MIA, action: "hide", postId, commentId, clubId: 1 }]);
        const platform = (await platformQueue(db, { viewerId: OWNER, platform: true }, { seal })).find((i) => i.reportId === (r.ok ? r.value.reportId : 0));
        assert.equal(platform?.target.state, "hidden");
        // A Luvallplay moderator may take down anything they can see, in any club, and it is closed at once.
        const other = await createPost(db, SIONE, { clubId: club2, body: "elsewhere", visibility: "everyone" });
        const p = await removeAsModerator(db, seal, OWNER, { targetType: "post", targetId: other.ok ? other.value.id : 0, reason: "spam" }, { deploymentClubId: 1, clubQueueOpen: false });
        assert.ok(p.ok, JSON.stringify(p));
        assert.equal((await rows(`SELECT state FROM social_posts WHERE id = $1`, [other.ok ? other.value.id : 0]))[0].state, "hidden");
      });

      test("the author is told once, in the Inbox only, with nothing of the content; nobody for a deleted account or the moderator", async () => {
        const what: TakenDown = { targetType: "post", targetId: 41, authorId: MIA, action: "hide", postId: 41, clubId: 1 };
        const n = await takedownNotice(db, what, ADMIN, { clubName: () => "Wolves" });
        assert.deepEqual(n, {
          to: MIA,
          input: {
            kind: "social",
            type: "moderated",
            clubName: "Wolves",
            title: "A moderator took down your post",
            body: "It went against the community rules. You can ask for a second look within 14 days.",
            path: "/community/posts/41",
            group: "moderated:post:41",
            push: false,
          },
        });
        assert.equal(await takedownNotice(db, { ...what, authorId: ADMIN }, ADMIN), null, "the moderator themselves");
        assert.equal(await takedownNotice(db, { ...what, authorId: null }, ADMIN), null);
        await admin.query(`UPDATE players SET deleted_at = now() WHERE id = $1`, [TAMA]);
        assert.equal(await takedownNotice(db, { ...what, authorId: TAMA }, ADMIN), null, "a deleted account");
        await admin.query(`UPDATE players SET deleted_at = NULL WHERE id = $1`, [TAMA]);
        const cov = await takedownNotice(db, { targetType: "club_cover", targetId: 9, authorId: NAM, action: "hide", clubId: club2, coverUrl: "https://blob.test/x" }, OWNER);
        assert.equal(cov?.input.title, "A moderator took down your club's cover picture");
        assert.equal(cov?.input.clubName, "Hanoi Smash");
        assert.equal(cov?.input.path, "/c/hanoi-smash");
        const sent: unknown[] = [];
        assert.equal(await tellAboutTakedown(db, what, ADMIN, { notify: async (to, input) => void sent.push([to, input.type]) }), true);
        assert.deepEqual(sent, [[MIA, "moderated"]]);
        // A failure to notify never throws.
        assert.equal(await tellAboutTakedown(db, what, ADMIN, { notify: async () => { throw new Error("down"); } }), false);
      });
    });
  }
});
