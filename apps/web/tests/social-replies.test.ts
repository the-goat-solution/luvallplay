// Reply threads, and editing and deleting your own posts and comments (build
// sheet item C6): one level of replies (lib/social/comments.ts), editing the
// words with the same screen, hold and tag rules as new ones, the tag rows
// following the words without ever telling anyone twice (lib/social/tags.ts
// syncTags), and the reply notices (lib/social/replies.ts). Against a real
// Postgres, with two clubs, once as the database owner (TENANT_SCOPE=off) and
// once as the app's role for one club (TENANT_SCOPE=enforce). Made-up people only.
import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { randomBytes } from "node:crypto";
import pg from "pg";
import { COMMUNITY_RULES_VERSION, tagToken } from "@luvallplay/core/social";
import { NOTICE_TYPES } from "@luvallplay/core/notices";
import { ENDPOINTS } from "@luvallplay/api/contract";
import * as S from "@luvallplay/api/schemas";
import { migrate } from "../scripts/db/migrate.mjs";
import { createNotifier } from "../lib/notify-player.ts";
import { registerDevice, setPrefs } from "../lib/push/devices.ts";
import { pushSeal } from "../lib/push/seal.ts";
import { newPublicId } from "../lib/social/public-id.ts";
import { addComment, deleteComment, editComment, listComments } from "../lib/social/comments.ts";
import { feed, onePost } from "../lib/social/feed.ts";
import { tellAboutMentions } from "../lib/social/mentions.ts";
import { tellAboutSocial, type SocialEvent } from "../lib/social/notify.ts";
import { createPost, editPost } from "../lib/social/posts.ts";
import { replyNotices, tellAboutReply } from "../lib/social/replies.ts";
import { removeOwnTag } from "../lib/social/tags.ts";
import { exportSocial, forgetSocial } from "../lib/social/data-rights.ts";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `social_replies_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");
const TAG_INVALID = { ok: false, code: "tag_invalid" } as const;
type TxClient = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; command?: string }>; release(destroy?: Error | boolean): void };

// ── The contract: no database ──────────────────────────────────────────────

test("the contract: edits take only the words, a comment takes only the words and a parent, and every write has a rate limit", () => {
  const body = S.socialEditCommentRequest;
  assert.equal(body.safeParse({ body: "hi" }).success, true);
  for (const extra of [{ body: "hi", authorId: 1 }, { body: "hi", state: "visible" }, { body: "hi", parentId: 3 }, { body: "hi", edited_at: "x" }, { body: "hi", tags: [] }, {}]) assert.equal(body.safeParse(extra).success, false, JSON.stringify(extra));
  assert.equal(S.socialEditPostRequest.safeParse({ body: "hi", kind: "text" }).success, false);
  assert.equal(S.socialEditPostRequest.safeParse({ body: "hi", clubId: 2 }).success, false);
  assert.equal(S.socialEditPostRequest.safeParse({ body: "" }).success, true, "a photo post's words may be emptied (the server decides)");
  assert.equal(S.socialCommentRequest.safeParse({ body: "hi", parentId: 5 }).success, true);
  for (const bad of [{ body: "hi", parentId: 0 }, { body: "hi", parentId: -1 }, { body: "hi", parentId: 1.5 }, { body: "hi", parentId: "5" }, { body: "hi", parentId: null }, { body: "hi", postId: 4 }, { body: "hi", state: "visible" }, { body: "hi", authorId: 2 }]) assert.equal(S.socialCommentRequest.safeParse(bad).success, false, JSON.stringify(bad));
  for (const name of ["social.editPost", "social.editComment"] as const) {
    const e = ENDPOINTS[name];
    assert.equal(e.method, "PATCH");
    assert.equal(e.auth, "session");
    assert.deepEqual([typeof e.rateLimit?.limit, e.rateLimit?.failClosed], ["number", true], `${name}: limited, and refuses when the shared count can't be read`);
  }
  assert.deepEqual(NOTICE_TYPES.reply, { kind: "social", icon: "comment", tone: "primary" });
});

// ── The rules, against a database ──────────────────────────────────────────

describe("reply threads, editing and deleting your own words, and the reply notices", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const saved = { ...process.env };
  let admin: pg.Client;
  let database: typeof import("../lib/database.ts");
  let club2 = 0;
  // Seed accounts in Three Wolves (club 1): 3 Mia, 4 Pete, 5 Quinn, 7 Sione (also in club 2), 8 Tama.
  const MIA = 3;
  const PETE = 4;
  const QUINN = 5;
  const SIONE = 7;
  const TAMA = 8;
  // Hanoi Smash (club 2) only.
  let LINH = 0;
  let NAM = 0;
  // In club 1 but never opted in to Social: no profile, so nothing to tag.
  let NOPROFILE = 0;
  const rows = async (text: string, params: unknown[] = []) => (await admin.query(text, params)).rows;
  const publicIds = new Map<number, string>();
  const pid = (playerId: number) => publicIds.get(playerId)!;
  const tag = (playerId: number) => tagToken(pid(playerId));
  let n = 0;
  let counter = 0;

  async function join(playerId: number, displayName: string, visibility: "club" | "everyone" = "club") {
    const publicId = newPublicId();
    await admin.query(`INSERT INTO social_profiles (player_id, public_id, display_name, visibility, adult_confirmed_at, rules_version) VALUES ($1, $2, $3, $4, now(), $5)`, [playerId, publicId, displayName, visibility, COMMUNITY_RULES_VERSION]);
    publicIds.set(playerId, publicId);
  }
  async function everyone() {
    await join(MIA, "Smash Queen");
    await join(PETE, "Pete the Smash");
    await join(QUINN, "Quinn Q");
    await join(SIONE, "Sione S");
    await join(TAMA, "Tama T");
    await join(LINH, "Linh N");
    await join(NAM, "Nam T");
  }
  async function rawPost(authorId: number, clubId: number, o: { state?: string; body?: string; visibility?: "club" | "everyone" } = {}) {
    const r = await rows(`INSERT INTO social_posts (author_id, club_id, kind, body, state, visibility) VALUES ($1, $2, 'text', $3, $4, $5) RETURNING id`, [authorId, clubId, o.body ?? `post ${++n}`, o.state ?? "visible", o.visibility ?? "club"]);
    return Number(r[0].id);
  }
  const blockRow = (a: number, b: number) => admin.query(`INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [a, b]);
  const suspendRow = (playerId: number) => admin.query(`INSERT INTO player_suspensions (player_id, scope, reason_code) VALUES ($1, 'social', 'spam')`, [playerId]);
  const banRow = (clubId: number, playerId: number) => admin.query(`INSERT INTO social_club_bans (club_id, player_id) VALUES ($1, $2)`, [clubId, playerId]);
  const tagRows = (where = "TRUE") => rows(`SELECT id, post_id, comment_id, tagged_id, removed_at, notified_at FROM social_tags WHERE ${where} ORDER BY id`);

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
    [LINH, NAM, NOPROFILE] = (
      await admin.query(`INSERT INTO players (email, first_name, last_name) VALUES ('linh@hanoi.test', 'Linh', 'Nguyenova'), ('nam@hanoi.test', 'Nam', 'Tranova'), ('noprofile@wolves.test', 'Nora', 'Nosocial') RETURNING id`)
    ).rows.map((r) => Number(r.id));
    await admin.query(`INSERT INTO club_members (tenant_id, user_id, role, status) VALUES ($1, $2, 'member', 'active'), ($1, $3, 'member', 'active'), ($1, $4, 'member', 'active'), (1, $5, 'member', 'active')`, [club2, LINH, NAM, SIONE, NOPROFILE]);
    process.env.POSTGRES_URL = urlFor(NAME);
    process.env.DATABASE_DRIVER = "postgres";
    process.env.TENANT_SLUG = "three-wolves";
    delete process.env.TENANT_SCOPE;
    delete process.env.APP_DATABASE_URL;
    delete process.env.VERCEL_ENV;
    delete process.env.SOCIAL_PILOT_TENANTS;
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
        await admin.query(`TRUNCATE social_post_photos, social_follows, user_blocks, social_tags, social_kudos, social_comments, social_posts, social_club_bans, social_profiles, player_suspensions, push_devices, push_prefs`);
        await admin.query(`UPDATE players SET deleted_at = NULL WHERE id IN ($1, $2, $3, $4, $5, $6, $7, $8)`, [MIA, PETE, QUINN, SIONE, TAMA, LINH, NAM, NOPROFILE]);
        await admin.query(`UPDATE club_members SET status = 'active' WHERE user_id IN ($1, $2, $3, $4, $5, $6, $7, $8)`, [MIA, PETE, QUINN, SIONE, TAMA, LINH, NAM, NOPROFILE]);
        await admin.query(`INSERT INTO tenant_modules (tenant_id, module_id, enabled) VALUES (1, 'social', true), ($1, 'social', true) ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = true`, [club2]);
        publicIds.clear();
      });

      const NO_CLUB = { clubName: () => "Three Wolves" };
      type Sent = { to: number; input: Record<string, unknown> };
      const collector = () => {
        const sent: Sent[] = [];
        const deps = { notify: async (to: number, input: unknown) => void sent.push({ to, input: input as Record<string, unknown> }), ...NO_CLUB };
        return { sent, deps };
      };
      const commentRows = (where = "TRUE") => rows(`SELECT id, post_id, author_id, body, state, parent_id, reply_to_id, edited_at, reply_notified_at FROM social_comments WHERE ${where} ORDER BY id`);
      const ok = <T>(r: { ok: boolean; value?: T; code?: string }): T => {
        assert.equal(r.ok, true, JSON.stringify(r));
        return (r as { value: T }).value;
      };
      const NOT_FOUND = { ok: false, code: "not_found" } as const;
      const tagFull = () => rows(`SELECT tagged_id, removed_at, dropped_by_edit FROM social_tags ORDER BY id`);

      test("migration 0050: the new columns are there, empty for every old row, and a comment can't be its own parent", async () => {
        const cols = (table: string) => rows(`SELECT column_name FROM information_schema.columns WHERE table_name = $1 ORDER BY ordinal_position`, [table]).then((r) => r.map((x) => x.column_name));
        assert.deepEqual((await cols("social_comments")).slice(-4), ["parent_id", "reply_to_id", "edited_at", "reply_notified_at"]);
        assert.ok((await cols("social_posts")).includes("edited_at")); // later migrations add after it (0064 link_preview)
        assert.equal((await cols("social_tags")).at(-1), "dropped_by_edit");
        await everyone();
        const post = await rawPost(MIA, 1);
        const c = Number((await rows(`INSERT INTO social_comments (post_id, author_id, body) VALUES ($1, $2, 'old style') RETURNING id`, [post, PETE]))[0].id);
        assert.deepEqual((await commentRows(`id = ${c}`)).map((r) => [r.parent_id, r.reply_to_id, r.edited_at, r.reply_notified_at]), [[null, null, null, null]]);
        await assert.rejects(admin.query(`UPDATE social_comments SET parent_id = id WHERE id = $1`, [c]), /social_comments_parent_not_self_check/);
      });

      test("C6: a reply nests under its comment; a reply to a reply hangs under the same top-level one, so the depth stays one", async () => {
        await everyone();
        const post = await rawPost(MIA, 1);
        const top = ok(await addComment(db, PETE, post, "first"));
        const reply = ok(await addComment(db, QUINN, post, "second", { parentId: top.id }));
        assert.deepEqual([reply.parentId, reply.replyToId], [top.id, top.id]);
        // Answering the reply: still under the top-level comment; the one answered is the reply.
        const deep = ok(await addComment(db, TAMA, post, "third", { parentId: reply.id }));
        assert.deepEqual([deep.parentId, deep.replyToId], [top.id, reply.id]);
        assert.equal((await commentRows()).every((r) => r.parent_id === null || Number(r.parent_id) === top.id), true, "no row hangs under a reply");
        // Reading: the same shape; a comment with no parent has neither key.
        const listed = ok(await listComments(db, MIA, post));
        assert.deepEqual(listed.map((c) => [c.id, c.parentId, c.replyToId]), [[top.id, undefined, undefined], [reply.id, top.id, top.id], [deep.id, top.id, reply.id]]);
        assert.equal("parentId" in listed[0], false);
        // The post's comment count counts replies.
        assert.equal(((await feed(db, MIA)).posts.find((p) => p.id === post) ?? { comments: -1 }).comments, 3);
        // The words still obey the comment rules; a reply is a comment (the daily cap counts it).
        assert.deepEqual(await addComment(db, QUINN, post, "   ", { parentId: top.id }), { ok: false, code: "required" });
      });

      test("a reply can only answer a comment on the SAME post that the writer can read; every other id is one answer", async () => {
        await everyone();
        const post = await rawPost(MIA, 1);
        const other = await rawPost(MIA, 1);
        const onOther = ok(await addComment(db, PETE, other, "elsewhere"));
        const top = ok(await addComment(db, PETE, post, "here"));
        // Another post's comment, an id nobody has, ids that aren't ids: not found; nothing is written.
        for (const bad of [onOther.id, 987654, 0, -1, 1.5, "1", null as unknown, Number.NaN, 2 ** 60]) {
          const r = await addComment(db, QUINN, post, "x", { parentId: bad as number });
          if (bad === null) assert.equal(r.ok, true, "null is no parent: a plain comment");
          else assert.deepEqual(r, NOT_FOUND, String(bad));
        }
        assert.equal((await commentRows(`post_id = ${post} AND parent_id IS NOT NULL`)).length, 0);
        // A comment the writer can't read: held, hidden, removed, by someone they blocked, by someone banned or suspended.
        const states: [string, () => Promise<unknown>, () => Promise<unknown>][] = [
          ["held", () => admin.query(`UPDATE social_comments SET state = 'held' WHERE id = $1`, [top.id]), () => admin.query(`UPDATE social_comments SET state = 'visible' WHERE id = $1`, [top.id])],
          ["hidden", () => admin.query(`UPDATE social_comments SET state = 'hidden' WHERE id = $1`, [top.id]), () => admin.query(`UPDATE social_comments SET state = 'visible' WHERE id = $1`, [top.id])],
          ["removed", () => admin.query(`UPDATE social_comments SET state = 'removed' WHERE id = $1`, [top.id]), () => admin.query(`UPDATE social_comments SET state = 'visible' WHERE id = $1`, [top.id])],
          ["blocked by the writer", () => blockRow(QUINN, PETE), () => admin.query(`TRUNCATE user_blocks`)],
          ["the author blocked the writer", () => blockRow(PETE, QUINN), () => admin.query(`TRUNCATE user_blocks`)],
          ["its author suspended", () => suspendRow(PETE), () => admin.query(`TRUNCATE player_suspensions`)],
          ["its author banned from the club", () => banRow(1, PETE), () => admin.query(`TRUNCATE social_club_bans`)],
        ];
        assert.equal((await addComment(db, QUINN, post, "control", { parentId: top.id })).ok, true);
        for (const [what, doIt, undo] of states) {
          await doIt();
          assert.deepEqual(await addComment(db, QUINN, post, "x", { parentId: top.id }), NOT_FOUND, what);
          await undo();
        }
        // The writer's own held comment is not something to answer either.
        const mineHeld = ok(await addComment(db, QUINN, post, "whore"));
        assert.equal(mineHeld.state, "held");
        assert.deepEqual(await addComment(db, QUINN, post, "x", { parentId: mineHeld.id }), NOT_FOUND);
        // Another club's post: a person there can't see the post at all, so can't answer on it.
        assert.deepEqual(await addComment(db, LINH, post, "x", { parentId: top.id }), NOT_FOUND);
        // A held post can't be answered on, nor can a post the writer is banned from.
        await banRow(1, QUINN);
        assert.deepEqual(await addComment(db, QUINN, post, "x", { parentId: top.id }), NOT_FOUND);
      });

      test("a deleted parent keeps its thread: the replies stay, the parent's words go; only the author deletes", async () => {
        await everyone();
        const post = await rawPost(MIA, 1);
        const top = ok(await addComment(db, PETE, post, "going away"));
        const r1 = ok(await addComment(db, QUINN, post, "stays", { parentId: top.id }));
        // Not the post's author, not a club admin, not a stranger: only Pete.
        await admin.query(`INSERT INTO club_roles (tenant_id, player_id, role) VALUES (1, $1, 'admin') ON CONFLICT DO NOTHING`, [SIONE]);
        for (const who of [MIA, QUINN, SIONE, LINH]) assert.deepEqual(await deleteComment(db, who, top.id), NOT_FOUND, `player ${who}`);
        assert.equal((await commentRows(`id = ${top.id}`))[0].state, "visible");
        assert.deepEqual(await deleteComment(db, PETE, top.id), { ok: true, value: null });
        assert.deepEqual(await deleteComment(db, PETE, top.id), NOT_FOUND, "twice");
        const listed = ok(await listComments(db, MIA, post));
        assert.deepEqual(listed.map((c) => [c.id, c.parentId, c.body]), [[r1.id, top.id, "stays"]], "the reply is still there, pointing at a parent that is not listed");
        assert.equal(JSON.stringify(listed).includes("going away"), false, "the deleted words are not sent");
        assert.equal(((await feed(db, MIA)).posts.find((p) => p.id === post) ?? { comments: -1 }).comments, 1);
        // Nobody can answer the deleted comment, but the reply under it can still be answered (under the same parent).
        assert.deepEqual(await addComment(db, TAMA, post, "x", { parentId: top.id }), NOT_FOUND);
        const again = ok(await addComment(db, TAMA, post, "still a thread", { parentId: r1.id }));
        assert.deepEqual([again.parentId, again.replyToId], [top.id, r1.id]);
        // The reply's author can delete their reply; the others stay.
        assert.deepEqual(await deleteComment(db, QUINN, r1.id), { ok: true, value: null });
        assert.deepEqual(ok(await listComments(db, MIA, post)).map((c) => c.id), [again.id]);
      });

      test("C6: only the author edits a comment; it says edited; the same words change nothing; the others get one answer", async () => {
        await everyone();
        const post = await rawPost(MIA, 1);
        const c = ok(await addComment(db, PETE, post, "tyop"));
        for (const who of [MIA, QUINN, SIONE, LINH]) assert.deepEqual(await editComment(db, who, c.id, "hacked"), NOT_FOUND, `player ${who}`);
        for (const bad of [0, -1, 1.5, "1", null, Number.NaN, 2 ** 60, 987654]) assert.deepEqual(await editComment(db, PETE, bad, "x"), NOT_FOUND, String(bad));
        assert.equal((await commentRows(`id = ${c.id}`))[0].body, "tyop");
        assert.equal("edited" in ok(await listComments(db, MIA, post))[0], false);
        // The same words: nothing changes, no "edited".
        const same = ok(await editComment(db, PETE, c.id, " tyop "));
        assert.equal(same.edited, undefined);
        const done = ok(await editComment(db, PETE, c.id, "typo"));
        assert.deepEqual([done.body, done.edited, done.mine, done.state], ["typo", true, true, "visible"]);
        assert.equal(ok(await listComments(db, MIA, post))[0].edited, true);
        assert.equal(ok(await listComments(db, MIA, post))[0].body, "typo");
        // The words rules: empty, too long, a reject word; nothing is saved by a refusal.
        assert.deepEqual(await editComment(db, PETE, c.id, "  "), { ok: false, code: "required" });
        assert.deepEqual(await editComment(db, PETE, c.id, "x".repeat(301)), { ok: false, code: "too_long" });
        assert.deepEqual(await editComment(db, PETE, c.id, "you nigger"), { ok: false, code: "not_allowed" });
        assert.equal((await commentRows(`id = ${c.id}`))[0].body, "typo");
        // A hold word puts it back to held (only its author sees it); a held one stays held after a clean edit.
        const held = ok(await editComment(db, PETE, c.id, "whore"));
        assert.equal(held.state, "held");
        assert.deepEqual(ok(await listComments(db, MIA, post)), []);
        assert.equal(ok(await editComment(db, PETE, c.id, "clean again")).state, "held", "an edit never releases a held comment");
        assert.deepEqual(ok(await listComments(db, PETE, post)).map((x) => x.state), ["held"]);
        // A reply keeps its place when edited.
        const top = ok(await addComment(db, TAMA, post, "a visible one"));
        const reply = ok(await addComment(db, QUINN, post, "re", { parentId: top.id }));
        const edited = ok(await editComment(db, QUINN, reply.id, "re!"));
        assert.deepEqual([edited.parentId, edited.replyToId, edited.body], [top.id, top.id, "re!"]);
      });

      test("an edit needs what writing needs: not removed or hidden, not banned, not suspended, not blocked from the post, rules current", async () => {
        await everyone();
        const post = await rawPost(MIA, 1);
        const c = ok(await addComment(db, PETE, post, "hello"));
        const edit = () => editComment(db, PETE, c.id, "changed");
        const reasons: [string, () => Promise<unknown>, () => Promise<unknown>][] = [
          ["removed by its author", () => admin.query(`UPDATE social_comments SET state = 'removed' WHERE id = $1`, [c.id]), () => admin.query(`UPDATE social_comments SET state = 'visible' WHERE id = $1`, [c.id])],
          ["hidden by a moderator", () => admin.query(`UPDATE social_comments SET state = 'hidden' WHERE id = $1`, [c.id]), () => admin.query(`UPDATE social_comments SET state = 'visible' WHERE id = $1`, [c.id])],
          ["banned from the club", () => banRow(1, PETE), () => admin.query(`TRUNCATE social_club_bans`)],
          ["suspended", () => suspendRow(PETE), () => admin.query(`TRUNCATE player_suspensions`)],
          ["blocked by the post's author", () => blockRow(MIA, PETE), () => admin.query(`TRUNCATE user_blocks`)],
          ["blocking the post's author", () => blockRow(PETE, MIA), () => admin.query(`TRUNCATE user_blocks`)],
          ["the post was taken down", () => admin.query(`UPDATE social_posts SET state = 'hidden' WHERE id = $1`, [post]), () => admin.query(`UPDATE social_posts SET state = 'visible' WHERE id = $1`, [post])],
          ["left the club", () => admin.query(`UPDATE club_members SET status = 'disabled' WHERE user_id = $1`, [PETE]), () => admin.query(`UPDATE club_members SET status = 'active' WHERE user_id = $1`, [PETE])],
        ];
        for (const [what, doIt, undo] of reasons) {
          await doIt();
          assert.deepEqual(await edit(), NOT_FOUND, what);
          assert.equal((await commentRows(`id = ${c.id}`))[0].edited_at, null, `${what}: nothing written`);
          await undo();
        }
        assert.equal((await edit()).ok, true, "the control");
        await admin.query(`UPDATE social_profiles SET rules_version = 'old' WHERE player_id = $1`, [PETE]);
        assert.deepEqual(await editComment(db, PETE, c.id, "again"), { ok: false, code: "rules_outdated" });
      });

      test("an edit re-validates tags; only a newly tagged person is told, once; the ones already told never again", async () => {
        await everyone();
        const post = await rawPost(MIA, 1);
        const { sent, deps } = collector();
        const events: SocialEvent[] = [];
        const onEvent = (e: SocialEvent) => events.push(e);
        const c = ok(await addComment(db, TAMA, post, `hi ${tag(PETE)}`, { onEvent }));
        for (const e of events) await tellAboutSocial(db, e, deps);
        assert.deepEqual(sent.map((s) => [s.to, s.input.type]), [[PETE, "mention"], [MIA, "comment"]]);
        sent.length = 0;
        events.length = 0;
        // A refused tag refuses the whole edit: nothing is saved.
        await blockRow(TAMA, QUINN);
        assert.deepEqual(await editComment(db, TAMA, c.id, `hi ${tag(PETE)} ${tag(QUINN)}`, { onEvent }), TAG_INVALID);
        assert.deepEqual(await editComment(db, TAMA, c.id, `hi ${tag(LINH)}`, { onEvent }), TAG_INVALID, "someone who can't see the post");
        assert.deepEqual(await editComment(db, TAMA, c.id, `hi ${tag(TAMA)}`, { onEvent }), TAG_INVALID, "oneself");
        assert.equal((await commentRows(`id = ${c.id}`))[0].body, `hi ${tag(PETE)}`);
        await admin.query(`TRUNCATE user_blocks`);
        // Keep Pete, add Sione: Pete is not told again, Sione is, once.
        const edited = ok(await editComment(db, TAMA, c.id, `hi ${tag(PETE)} and ${tag(SIONE)}`, { onEvent }));
        assert.deepEqual(edited.tags?.map((t) => t.publicId), [pid(PETE), pid(SIONE)]);
        assert.deepEqual(events, [{ type: "mention", postId: post, commentId: c.id }]);
        for (const e of events) await tellAboutSocial(db, e, deps);
        assert.deepEqual(sent.map((s) => [s.to, s.input.type]), [[SIONE, "mention"]]);
        // Editing again with the same tags tells nobody and fires no event.
        events.length = 0;
        ok(await editComment(db, TAMA, c.id, `hello ${tag(PETE)} and ${tag(SIONE)}`, { onEvent }));
        assert.deepEqual(events, []);
        assert.equal(await tellAboutMentions(db, { type: "mention", postId: post, commentId: c.id }, deps), false);
        assert.equal(sent.length, 1);
        // Too many tags.
        const many: number[] = [];
        for (let i = 0; i < 10; i++) {
          const p = Number((await rows(`INSERT INTO players (email, first_name, last_name) VALUES ($1, 'X', 'Y') RETURNING id`, [`edit${++counter}-${i}@wolves.test`]))[0].id);
          await admin.query(`INSERT INTO club_members (tenant_id, user_id, role, status) VALUES (1, $1, 'member', 'active')`, [p]);
          await join(p, `Edit ${i}`);
          many.push(p);
        }
        assert.deepEqual(await editComment(db, TAMA, c.id, `${many.map(tag).join(" ")} ${tag(PETE)}`), { ok: false, code: "too_many_tags" });
      });

      test("taking a tag out of the words removes it; a tag already told stays remembered, so putting the person back never tells twice", async () => {
        await everyone();
        const post = await rawPost(MIA, 1);
        const { sent, deps } = collector();
        const c = ok(await addComment(db, TAMA, post, `${tag(PETE)} ${tag(QUINN)}`));
        // Pete was told; Quinn's notice never went out.
        await tellAboutMentions(db, { type: "mention", postId: post, commentId: c.id }, { ...deps, notify: async (to: number, input: unknown) => (to === PETE ? void sent.push({ to, input: input as Record<string, unknown> }) : undefined) });
        await admin.query(`UPDATE social_tags SET notified_at = NULL WHERE tagged_id = $1`, [QUINN]);
        assert.equal((await tagRows(`tagged_id = ${PETE}`))[0].notified_at !== null, true);
        // Both taken out of the words.
        const bare = ok(await editComment(db, TAMA, c.id, "no tags now"));
        assert.equal("tags" in bare, false);
        assert.deepEqual((await tagFull()).map((r) => [Number(r.tagged_id), r.removed_at !== null, r.dropped_by_edit]), [[PETE, true, true]], "Quinn's never-told row is gone; Pete's is kept, off, as dropped by the edit");
        assert.equal(await tellAboutMentions(db, { type: "mention", postId: post, commentId: c.id }, deps), false);
        // Pete put back: the tag stands again, with its old claim: no second notice. Quinn is new: told once.
        sent.length = 0;
        const events: SocialEvent[] = [];
        const back = ok(await editComment(db, TAMA, c.id, `${tag(PETE)} ${tag(QUINN)} again`, { onEvent: (e) => events.push(e) }));
        assert.deepEqual(back.tags?.map((t) => t.publicId).sort(), [pid(PETE), pid(QUINN)].sort());
        assert.equal(events.length, 1);
        await tellAboutSocial(db, events[0], deps);
        assert.deepEqual(sent.map((s) => s.to), [QUINN]);
        assert.deepEqual((await tagFull()).map((r) => [Number(r.tagged_id), r.removed_at, r.dropped_by_edit]), [[PETE, null, false], [QUINN, null, false]]);
        // A person who took their OWN tag off is not put back by the words, and not told.
        assert.deepEqual(await removeOwnTag(db, QUINN, { commentId: c.id }), { ok: true, value: null });
        sent.length = 0;
        ok(await editComment(db, TAMA, c.id, `${tag(PETE)} ${tag(QUINN)} and again`, { onEvent: (e) => events.push(e) }));
        assert.equal((await tagRows(`tagged_id = ${QUINN}`))[0].removed_at !== null, true);
        assert.equal(await tellAboutMentions(db, { type: "mention", postId: post, commentId: c.id }, deps), false);
        assert.deepEqual(sent, []);
      });

      test("an edit that puts a tag into a held comment tells nobody until it is shown", async () => {
        await everyone();
        const post = await rawPost(MIA, 1);
        const { sent, deps } = collector();
        const events: SocialEvent[] = [];
        const c = ok(await addComment(db, TAMA, post, "plain"));
        // Edited into a hold word: held, tag stored, nothing sent.
        const held = ok(await editComment(db, TAMA, c.id, `whore ${tag(PETE)}`, { onEvent: (e) => events.push(e) }));
        assert.equal(held.state, "held");
        assert.deepEqual(events, []);
        assert.equal(await tellAboutMentions(db, { type: "mention", postId: post, commentId: c.id }, deps), false);
        await admin.query(`UPDATE social_comments SET state = 'visible' WHERE id = $1`, [c.id]);
        assert.equal(await tellAboutMentions(db, { type: "mention", postId: post, commentId: c.id }, deps), true);
        assert.deepEqual(sent.map((s) => s.to), [PETE]);
      });

      test("C6: editing a post: only the author, only text and photo posts, the same words rules and tags; it says edited", async () => {
        await everyone();
        const made = ok(await createPost(db, MIA, { clubId: 1, body: `old ${tag(PETE)}` }));
        const post = made.id;
        for (const who of [PETE, QUINN, SIONE, LINH]) assert.deepEqual(await editPost(db, who, post, "hacked"), NOT_FOUND, `player ${who}`);
        for (const bad of [0, -1, 1.5, "1", null, Number.NaN, 2 ** 60, 987654]) assert.deepEqual(await editPost(db, MIA, bad, "x"), NOT_FOUND, String(bad));
        assert.equal((await rows(`SELECT body FROM social_posts WHERE id = $1`, [post]))[0].body, `old ${tag(PETE)}`);
        assert.equal(ok(await editPost(db, MIA, post, ` old ${tag(PETE)} `)).state, "visible");
        assert.equal((await onePost(db, TAMA, post).then(ok)).edited, undefined, "the same words: not edited");
        const { sent, deps } = collector();
        const events: SocialEvent[] = [];
        assert.equal(ok(await editPost(db, MIA, post, `new ${tag(PETE)} ${tag(QUINN)}`, { onEvent: (e) => events.push(e) })).state, "visible");
        const seen = ok(await onePost(db, TAMA, post));
        assert.deepEqual([seen.body, seen.edited, seen.tags?.length], [`new ${tag(PETE)} ${tag(QUINN)}`, true, 2]);
        assert.equal((await feed(db, TAMA)).posts[0].edited, true);
        assert.deepEqual(events, [{ type: "mention", postId: post }]);
        await tellAboutSocial(db, events[0], deps);
        assert.deepEqual(sent.map((s) => s.to).sort(), [PETE, QUINN].sort(), "nobody was told at creation (no event was asked for), so both are told now, once");
      });

      test("editing a post: bad words and tags refuse everything; hold words hold it; hidden, automatic, banned and someone else's are not found", async () => {
        await everyone();
        const post = ok(await createPost(db, MIA, { clubId: 1, body: "hello" })).id;
        assert.deepEqual(await editPost(db, MIA, post, ""), { ok: false, code: "required" }, "a text post needs words");
        assert.deepEqual(await editPost(db, MIA, post, "x".repeat(501)), { ok: false, code: "too_long" });
        assert.deepEqual(await editPost(db, MIA, post, "you nigger"), { ok: false, code: "not_allowed" });
        assert.deepEqual(await editPost(db, MIA, post, `hi ${tag(LINH)}`), TAG_INVALID);
        assert.equal((await rows(`SELECT body, edited_at FROM social_posts WHERE id = $1`, [post]))[0].body, "hello");
        assert.equal(ok(await editPost(db, MIA, post, "whore")).state, "held");
        assert.equal((await feed(db, TAMA)).posts.length, 0, "held: only its author sees it");
        assert.equal(ok(await editPost(db, MIA, post, "clean")).state, "held", "an edit never releases a held post");
        await admin.query(`UPDATE social_posts SET state = 'visible' WHERE id = $1`, [post]);
        // Not editable: taken down, removed, automatic, banned, suspended, outdated rules.
        const reasons: [string, () => Promise<unknown>, () => Promise<unknown>][] = [
          ["hidden", () => admin.query(`UPDATE social_posts SET state = 'hidden' WHERE id = $1`, [post]), () => admin.query(`UPDATE social_posts SET state = 'visible' WHERE id = $1`, [post])],
          ["removed", () => admin.query(`UPDATE social_posts SET state = 'removed' WHERE id = $1`, [post]), () => admin.query(`UPDATE social_posts SET state = 'visible' WHERE id = $1`, [post])],
          ["an automatic post", () => admin.query(`UPDATE social_posts SET kind = 'rank_up', ref_key = 'rank:3' WHERE id = $1`, [post]), () => admin.query(`UPDATE social_posts SET kind = 'text', ref_key = NULL WHERE id = $1`, [post])],
          ["banned", () => banRow(1, MIA), () => admin.query(`TRUNCATE social_club_bans`)],
          ["suspended", () => suspendRow(MIA), () => admin.query(`TRUNCATE player_suspensions`)],
        ];
        for (const [what, doIt, undo] of reasons) {
          await doIt();
          assert.deepEqual(await editPost(db, MIA, post, "changed"), NOT_FOUND, what);
          await undo();
        }
        assert.equal((await rows(`SELECT body FROM social_posts WHERE id = $1`, [post]))[0].body, "clean");
        await admin.query(`UPDATE social_profiles SET rules_version = 'old' WHERE player_id = $1`, [MIA]);
        assert.deepEqual(await editPost(db, MIA, post, "again"), { ok: false, code: "rules_outdated" });
      });

      test("a photo post's words may be emptied; a held post is not released, and an edit puts back none of what a moderator took down", async () => {
        await everyone();
        const url = `https://x.test/${randomBytes(6).toString("hex")}.jpg`;
        const photo = Number((await rows(`INSERT INTO player_photos (tenant_id, player_id, purpose, status, original_url, display_url, thumb_url, width, height, bytes) VALUES (1, $1, 'social', 'approved', $2, $2, $2, 1200, 800, 1000) RETURNING id`, [MIA, url]))[0].id);
        const post = Number((await rows(`INSERT INTO social_posts (author_id, club_id, kind, body, photo_id) VALUES ($1, 1, 'photo', 'caption', $2) RETURNING id`, [MIA, photo]))[0].id);
        assert.equal(ok(await editPost(db, MIA, post, "")).state, "visible");
        assert.equal((await rows(`SELECT body FROM social_posts WHERE id = $1`, [post]))[0].body, null);
        assert.equal(ok(await editPost(db, MIA, post, "new caption")).state, "visible");
        // A photo post waiting for its photo stays held.
        await admin.query(`UPDATE social_posts SET state = 'held' WHERE id = $1`, [post]);
        assert.equal(ok(await editPost(db, MIA, post, "still waiting")).state, "held");
        assert.equal((await rows(`SELECT state FROM social_posts WHERE id = $1`, [post]))[0].state, "held");
      });

      test("reply notices: the comment's author and the post's author are each told once; never the writer; one notice for one person", async () => {
        await everyone();
        const post = await rawPost(MIA, 1);
        const { sent, deps } = collector();
        const events: SocialEvent[] = [];
        const onEvent = (e: SocialEvent) => events.push(e);
        const top = ok(await addComment(db, PETE, post, "question?"));
        events.length = 0;
        const reply = ok(await addComment(db, QUINN, post, "answer!", { parentId: top.id, onEvent }));
        // A reply sends the reply event INSTEAD of the plain comment one.
        assert.deepEqual(events.map((e) => e.type), ["reply"]);
        assert.equal(await tellAboutSocial(db, events[0], deps), true);
        assert.deepEqual(
          sent.map((s) => [s.to, s.input.type, s.input.title]).sort(),
          [[MIA, "reply", "Quinn Q replied to a comment on your post"], [PETE, "reply", "Quinn Q replied to your comment"]].sort(),
        );
        const toPete = sent.find((s) => s.to === PETE)!.input;
        assert.deepEqual(toPete, { kind: "social", type: "reply", clubName: "Three Wolves", title: "Quinn Q replied to your comment", body: "answer!", preview: "answer!", actor: "Quinn Q", path: `/community/posts/${post}`, group: `reply:comment:${reply.id}` });
        // Once: looking again, a retry, two at the same moment.
        assert.equal(await tellAboutSocial(db, events[0], deps), false);
        const second = ok(await addComment(db, TAMA, post, "me too", { parentId: top.id }));
        const both = await Promise.all([1, 2].map(() => tellAboutReply(db, { type: "reply", commentId: second.id, postId: post }, deps)));
        assert.deepEqual(both.sort(), [false, true]);
        assert.equal(sent.filter((s) => (s.input.group as string) === `reply:comment:${second.id}`).length, 2);
        // The post's author answering their own thread: the comment's author only; the writer is never told about their own reply.
        sent.length = 0;
        const mine = ok(await addComment(db, MIA, post, "thanks both", { parentId: top.id }));
        assert.equal(await tellAboutReply(db, { type: "reply", commentId: mine.id, postId: post }, deps), true);
        assert.deepEqual(sent.map((s) => s.to), [PETE]);
        // When the comment answered is the post author's own, one notice ("your comment"), not two.
        sent.length = 0;
        const own = ok(await addComment(db, MIA, post, "my own comment"));
        const re = ok(await addComment(db, PETE, post, "re mia", { parentId: own.id }));
        assert.equal(await tellAboutReply(db, { type: "reply", commentId: re.id, postId: post }, deps), true);
        assert.deepEqual(sent.map((s) => [s.to, s.input.title]), [[MIA, "Pete the Smash replied to your comment"]]);
        // A reply to a reply: the one answered is told (and the post's author).
        sent.length = 0;
        const deep = ok(await addComment(db, SIONE, post, "to the reply", { parentId: reply.id }));
        assert.equal(await tellAboutReply(db, { type: "reply", commentId: deep.id, postId: post }, deps), true);
        assert.deepEqual(sent.map((s) => s.to).sort(), [MIA, QUINN].sort());
        // A comment that is not a reply is not this file's business.
        assert.equal(await tellAboutReply(db, { type: "reply", commentId: top.id, postId: post }, deps), false);
      });

      test("a reply that tags someone sends the tag's notice to that person only; a tagged parent author is not told twice", async () => {
        await everyone();
        const post = await rawPost(MIA, 1);
        const { sent, deps } = collector();
        const top = ok(await addComment(db, PETE, post, "q"));
        const events: SocialEvent[] = [];
        const reply = ok(await addComment(db, QUINN, post, `@ you ${tag(PETE)} and ${tag(TAMA)}`, { parentId: top.id, onEvent: (e) => events.push(e) }));
        assert.deepEqual(events.map((e) => e.type), ["mention", "reply"]);
        for (const e of events) await tellAboutSocial(db, e, deps);
        assert.deepEqual(sent.map((s) => [s.to, s.input.type]).sort(), [[MIA, "reply"], [PETE, "mention"], [TAMA, "mention"]].sort());
        assert.equal(sent.filter((s) => s.to === PETE).length, 1, "tagged and the parent's author: one notice");
        assert.ok(reply.id > 0);
      });

      test("blocked, suspended, banned, gone and out-of-sight people get no reply notice; once the reason is gone it is still told, once", async () => {
        await everyone();
        const post = await rawPost(MIA, 1);
        const { sent, deps } = collector();
        const cases: [string, () => Promise<unknown>, () => Promise<unknown>][] = [
          ["the parent's author blocked the writer", () => blockRow(PETE, QUINN), () => admin.query(`TRUNCATE user_blocks`)],
          ["the writer blocked the parent's author", () => blockRow(QUINN, PETE), () => admin.query(`TRUNCATE user_blocks`)],
          ["the parent's author is suspended", () => suspendRow(PETE), () => admin.query(`TRUNCATE player_suspensions`)],
          ["the writer is suspended", () => suspendRow(QUINN), () => admin.query(`TRUNCATE player_suspensions`)],
          ["the club banned the parent's author", () => banRow(1, PETE), () => admin.query(`TRUNCATE social_club_bans`)],
          ["the parent's author's account was deleted", () => admin.query(`UPDATE players SET deleted_at = now() WHERE id = $1`, [PETE]), () => admin.query(`UPDATE players SET deleted_at = NULL WHERE id = $1`, [PETE])],
          ["the parent's author left the club", () => admin.query(`UPDATE club_members SET status = 'disabled' WHERE user_id = $1`, [PETE]), () => admin.query(`UPDATE club_members SET status = 'active' WHERE user_id = $1`, [PETE])],
        ];
        for (const [what, doIt, undo] of cases) {
          const top = Number((await rows(`INSERT INTO social_comments (post_id, author_id, body) VALUES ($1, $2, 'q') RETURNING id`, [post, PETE]))[0].id);
          const reply = Number((await rows(`INSERT INTO social_comments (post_id, author_id, body, parent_id, reply_to_id) VALUES ($1, $2, 'a', $3, $3) RETURNING id`, [post, QUINN, top]))[0].id);
          await doIt();
          sent.length = 0;
          const notices = await replyNotices(db, { type: "reply", commentId: reply, postId: post });
          assert.equal(notices.some((n) => n.to === PETE), false, what);
          await undo();
          sent.length = 0;
          assert.equal(await tellAboutReply(db, { type: "reply", commentId: reply, postId: post }, deps), true, `${what}: undone`);
          assert.equal(sent.some((s) => s.to === PETE), true, `${what}: undone, told`);
        }
        // The post's author blocked the writer: the post is gone for the writer, so is the notice.
        const top = Number((await rows(`INSERT INTO social_comments (post_id, author_id, body) VALUES ($1, $2, 'q') RETURNING id`, [post, PETE]))[0].id);
        const reply = Number((await rows(`INSERT INTO social_comments (post_id, author_id, body, parent_id, reply_to_id) VALUES ($1, $2, 'a', $3, $3) RETURNING id`, [post, QUINN, top]))[0].id);
        await blockRow(MIA, QUINN);
        assert.deepEqual(await replyNotices(db, { type: "reply", commentId: reply, postId: post }), []);
        // Nobody can be told about a comment in another club, or a reply on a post they cannot see.
        await admin.query(`TRUNCATE user_blocks`);
        const farPost = await rawPost(NAM, club2);
        const farTop = Number((await rows(`INSERT INTO social_comments (post_id, author_id, body) VALUES ($1, $2, 'q') RETURNING id`, [farPost, LINH]))[0].id);
        const farReply = Number((await rows(`INSERT INTO social_comments (post_id, author_id, body, parent_id, reply_to_id) VALUES ($1, $2, 'a', $3, $3) RETURNING id`, [farPost, NAM, farTop]))[0].id);
        assert.deepEqual((await replyNotices(db, { type: "reply", commentId: farReply, postId: farPost })).map((n) => n.to), [LINH]);
        // A mismatched post id for the comment gives nothing.
        assert.deepEqual(await replyNotices(db, { type: "reply", commentId: farReply, postId: post }), []);
      });

      test("a held or hidden reply tells nobody; when it is shown, it is told, once; an edit never tells again", async () => {
        await everyone();
        const post = await rawPost(MIA, 1);
        const { sent, deps } = collector();
        const events: SocialEvent[] = [];
        const top = ok(await addComment(db, PETE, post, "q"));
        const held = ok(await addComment(db, QUINN, post, "whore", { parentId: top.id, onEvent: (e) => events.push(e) }));
        assert.equal(held.state, "held");
        assert.deepEqual(events, [], "no event for a held reply");
        assert.equal(await tellAboutReply(db, { type: "reply", commentId: held.id, postId: post }, deps), false, "even if asked");
        assert.equal((await commentRows(`id = ${held.id}`))[0].reply_notified_at, null, "nothing claimed while it waits");
        // Hidden after being shown but before anyone was told.
        await admin.query(`UPDATE social_comments SET state = 'hidden' WHERE id = $1`, [held.id]);
        assert.equal(await tellAboutReply(db, { type: "reply", commentId: held.id, postId: post }, deps), false);
        // A moderator restores it (or approves it): now, and once. (mentions-after's hook calls this for a comment.)
        await admin.query(`UPDATE social_comments SET state = 'visible' WHERE id = $1`, [held.id]);
        assert.equal(await tellAboutReply(db, { type: "reply", commentId: held.id, postId: post }, deps), true);
        assert.equal(await tellAboutReply(db, { type: "reply", commentId: held.id, postId: post }, deps), false);
        assert.deepEqual(sent.map((s) => s.to).sort(), [MIA, PETE].sort());
        // Hidden and restored again, edited: still once.
        sent.length = 0;
        await admin.query(`UPDATE social_comments SET state = 'hidden' WHERE id = $1`, [held.id]);
        await admin.query(`UPDATE social_comments SET state = 'visible' WHERE id = $1`, [held.id]);
        ok(await editComment(db, QUINN, held.id, "better words", { onEvent: (e) => events.push(e) }));
        assert.deepEqual(events, [], "an edit fires nothing for a person already told");
        assert.equal(await tellAboutReply(db, { type: "reply", commentId: held.id, postId: post }, deps), false);
        assert.deepEqual(sent, []);
        // A reply on a held post (or a removed one) tells nobody.
        const heldPost = await rawPost(MIA, 1, { state: "held" });
        const c = Number((await rows(`INSERT INTO social_comments (post_id, author_id, body) VALUES ($1, $2, 'q') RETURNING id`, [heldPost, PETE]))[0].id);
        const r = Number((await rows(`INSERT INTO social_comments (post_id, author_id, body, parent_id, reply_to_id) VALUES ($1, $2, 'a', $3, $3) RETURNING id`, [heldPost, QUINN, c]))[0].id);
        assert.equal(await tellAboutReply(db, { type: "reply", commentId: r, postId: heldPost }, deps), false);
      });

      test("the person's own choices rule a reply notice: Community notices off sends no push; the Inbox keeps it", async () => {
        await everyone();
        const ENV = { PUSH_KEKS: `p1:${randomBytes(32).toString("base64")}` };
        const PHONE = `fcm-replies-device-001:APA91b${"x".repeat(60)}`;
        const inbox: { to: number; text: string }[] = [];
        const pushes: { tokens: string[]; title: string; type?: string }[] = [];
        const notifier = createNotifier({
          db,
          appendInApp: async (to, text) => {
            inbox.push({ to, text });
            return true;
          },
          pushSender: () => async (n) => {
            pushes.push(n as never);
            return { ok: true };
          },
          pushAllowed: () => true,
          env: ENV,
        });
        const deps = { notify: notifier.notifyPlayer, clubName: () => "Three Wolves", env: process.env };
        assert.ok(pushSeal(ENV));
        await registerDevice(db, PETE, { token: PHONE, platform: "ios" }, ENV);
        const post = await rawPost(MIA, 1);
        const top = ok(await addComment(db, PETE, post, "q"));
        const replyOnce = async (who: number) => {
          const r = ok(await addComment(db, who, post, "an answer", { parentId: top.id }));
          return tellAboutReply(db, { type: "reply", commentId: r.id, postId: post }, deps);
        };
        assert.equal(await replyOnce(QUINN), true);
        assert.equal(pushes.length, 1);
        assert.equal(pushes[0].type, "reply");
        assert.equal(pushes[0].title, "Quinn Q replied to your comment");
        assert.equal(inbox.filter((i) => i.to === PETE).length, 1);
        await setPrefs(db, PETE, { social: false });
        assert.equal(await replyOnce(TAMA), true);
        assert.equal(pushes.length, 1, "no push once Community notices are off");
        assert.equal(inbox.filter((i) => i.to === PETE).length, 2, "the Inbox follows its own switch");
        assert.equal(NOTICE_TYPES.reply.kind, "social");
      });

      test("cross-club isolation: nobody edits, deletes or answers a comment or post of a club they are not in", async () => {
        await everyone();
        const post = await rawPost(MIA, 1);
        const c = ok(await addComment(db, PETE, post, "wolves only"));
        assert.deepEqual(await editComment(db, LINH, c.id, "from hanoi"), NOT_FOUND);
        assert.deepEqual(await deleteComment(db, LINH, c.id), NOT_FOUND);
        assert.deepEqual(await addComment(db, LINH, post, "x", { parentId: c.id }), NOT_FOUND);
        assert.deepEqual(await editPost(db, LINH, post, "from hanoi"), NOT_FOUND);
        // The answers are the same as for an id that is not there.
        assert.deepEqual(await editComment(db, LINH, 987654, "x"), await editComment(db, LINH, c.id, "x"));
        assert.deepEqual(await addComment(db, LINH, post, "x", { parentId: 987654 }), await addComment(db, LINH, post, "x", { parentId: c.id }));
        assert.equal((await commentRows(`id = ${c.id}`))[0].body, "wolves only");
      });

      test("the download lists what was edited and whom a reply answers; deleting an account keeps other people's replies as comments on the post", async () => {
        await everyone();
        const post = await rawPost(MIA, 1);
        const top = ok(await addComment(db, PETE, post, "from pete"));
        const reply = ok(await addComment(db, QUINN, post, "from quinn", { parentId: top.id }));
        ok(await editComment(db, QUINN, reply.id, "from quinn, edited"));
        const mine = ok(await createPost(db, QUINN, { clubId: 1, body: "my post" }));
        ok(await editPost(db, QUINN, mine.id, "my post, edited"));
        const out = await exportSocial(db, QUINN);
        assert.deepEqual(out.comments.map((c) => [c.id, c.body, c.replyToId, c.editedAt !== null]), [[reply.id, "from quinn, edited", top.id, true]]);
        assert.deepEqual(out.posts.map((p) => [p.id, p.body, p.editedAt !== null]), [[mine.id, "my post, edited", true]]);
        assert.deepEqual((await exportSocial(db, PETE)).comments.map((c) => [c.replyToId, c.editedAt]), [[null, null]]);
        // Pete's account goes: his comment is deleted for good; Quinn's reply stays, no longer under anything.
        await forgetSocial(db, PETE, { deleteFiles: async () => {}, listFiles: async () => [], alert: async () => {} });
        assert.deepEqual((await commentRows()).map((r) => [Number(r.id), r.parent_id, r.reply_to_id]), [[reply.id, null, null]]);
        assert.deepEqual(ok(await listComments(db, MIA, post)).map((c) => [c.id, c.parentId]), [[reply.id, undefined]]);
      });
    });
  }
});
