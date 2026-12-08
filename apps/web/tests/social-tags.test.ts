// Community tags (build sheet items C4 and C5): naming people in posts and
// comments (lib/social/tags.ts), the "@" search, taking your own tag off, and
// telling the people tagged (lib/social/mentions.ts). Against a real Postgres,
// with two clubs, once as the database owner (TENANT_SCOPE=off) and once as
// the app's role for one club (TENANT_SCOPE=enforce). Made-up people only.
//
// The pure grammar (tokens, picking, plain words) is tested first with no
// database; then every rule a person could try to get around: who can be
// tagged, who can be found, who can take a tag off, who is told and who isn't.
import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { randomBytes } from "node:crypto";
import pg from "pg";
import { COMMUNITY_RULES_VERSION, MAX_TAGS, plainWords, tagParts, tagToken, tagsIn, toTokens, withoutTags } from "@luvallplay/core/social";
import { NOTICE_TYPES } from "@luvallplay/core/notices";
import { migrate } from "../scripts/db/migrate.mjs";
import { createNotifier } from "../lib/notify-player.ts";
import { registerDevice, setPrefs } from "../lib/push/devices.ts";
import { pushSeal } from "../lib/push/seal.ts";
import { newPublicId } from "../lib/social/public-id.ts";
import { addComment, listComments } from "../lib/social/comments.ts";
import { feed, onePost } from "../lib/social/feed.ts";
import { MENTION_NOTICES_PER_DAY, mentionNotices, tellAboutMentions } from "../lib/social/mentions.ts";
import { socialNotice, tellAboutSocial, type SocialEvent } from "../lib/social/notify.ts";
import { createPost } from "../lib/social/posts.ts";
import { SEARCH_LIMIT, removeOwnTag, searchTaggable, validateTags } from "../lib/social/tags.ts";
import { exportSocial, forgetSocial } from "../lib/social/data-rights.ts";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `social_tags_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");
const ID_A = "AbCdEfGhIjKl";
const ID_B = "0123456789Zz";
const TAG_INVALID = { ok: false, code: "tag_invalid" } as const;
type TxClient = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; command?: string }>; release(destroy?: Error | boolean): void };

// ── The grammar: no database ───────────────────────────────────────────────

test("a tag is a token of a public id; it is found, split, screened and drawn without ever holding a name", () => {
  assert.equal(tagToken(ID_A), "@{AbCdEfGhIjKl}");
  for (const bad of ["", "short", `${ID_A}x`, "AbCdEfGhIjK!", "@{AbCdEfGhIjKl}", "Abcd efgh ijk"]) assert.throws(() => tagToken(bad), /not a public id/, bad);
  const body = `hi ${tagToken(ID_A)}, and ${tagToken(ID_B)}; again ${tagToken(ID_A)}`;
  assert.deepEqual(tagsIn(body), [ID_A, ID_B], "each person once, in the order of the words");
  assert.equal(withoutTags(body), "hi  , and  ; again  ");
  assert.equal(tagParts(body).map((p) => (p.type === "text" ? p.text : tagToken(p.publicId))).join(""), body, "the parts give the words back");
  // Only the exact shape is a tag: another length, braces missing, an id with a symbol, a name in the braces.
  for (const plain of ["@AbCdEfGhIjKl", "@{AbCdEfGhIjK}", "@{AbCdEfGhIjKlM}", "@{Abcd-fGhIjKl}", "@{Linh Tran}", "{AbCdEfGhIjKl}", "@@{x}"]) assert.deepEqual(tagsIn(plain), [], plain);
  const names = new Map([[ID_A, "Linh"]]);
  assert.equal(plainWords(`yo ${tagToken(ID_A)} and ${tagToken(ID_B)}`, names, "someone"), "yo @Linh and @someone");
  assert.ok(MAX_TAGS === 10);
  assert.equal(Object.keys(NOTICE_TYPES).includes("mention"), true);
  assert.deepEqual(NOTICE_TYPES.mention, { kind: "social", icon: "user", tone: "heart" });
});

test("what the box holds becomes tokens only for people picked, at the end of a word, once each", () => {
  const linh = { publicId: ID_A, displayName: "Linh" };
  const long = { publicId: ID_B, displayName: "Linh Tran" };
  assert.deepEqual(toTokens("hi @Linh!", [linh]), { body: `hi ${tagToken(ID_A)}!`, tagged: [ID_A] });
  // Not picked: typed, so plain words.
  assert.deepEqual(toTokens("hi @Linh", []), { body: "hi @Linh", tagged: [] });
  // "@Lin" never takes the start of "@Linh"; the picked name must end the word.
  assert.deepEqual(toTokens("hi @Linh", [{ publicId: ID_A, displayName: "Lin" }]), { body: "hi @Linh", tagged: [] });
  // The longer name is found before the shorter one that starts it.
  assert.deepEqual(toTokens("@Linh Tran and @Linh", [linh, long]), { body: `${tagToken(ID_B)} and ${tagToken(ID_A)}`, tagged: [ID_B, ID_A] });
  // A pick whose name was edited away is dropped; a second typed copy is not a second tag.
  assert.deepEqual(toTokens("hi Linh", [linh]), { body: "hi Linh", tagged: [] });
  assert.deepEqual(toTokens("@Linh @Linh", [linh]), { body: `${tagToken(ID_A)} @Linh`, tagged: [ID_A] });
  // Not inside another word ("mail@Linh").
  assert.deepEqual(toTokens("mail@Linh", [linh]), { body: "mail@Linh", tagged: [] });
  // Vietnamese letters count as letters.
  assert.deepEqual(toTokens("@Lan Anh ơi", [{ publicId: ID_A, displayName: "Lan Anh" }]), { body: `${tagToken(ID_A)} ơi`, tagged: [ID_A] });
});

// ── The rules, against a database ──────────────────────────────────────────

describe("tags in posts and comments, the search, removing your own, and the notices", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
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

      test("the connection is what the mode says, and the tags table is the app's to use", async () => {
        const priv = (await db.query(`SELECT has_table_privilege(current_user, 'social_tags', 'INSERT') AS i, has_table_privilege(current_user, 'social_tags', 'UPDATE') AS u`)).rows[0];
        assert.deepEqual(priv, { i: true, u: true });
        // Platform-wide, like social_posts: no tenant_id, no row-level security.
        const cols = (await rows(`SELECT column_name FROM information_schema.columns WHERE table_name = 'social_tags' ORDER BY ordinal_position`)).map((r) => r.column_name);
        assert.deepEqual(cols, ["id", "post_id", "comment_id", "tagged_id", "created_at", "removed_at", "notified_at", "dropped_by_edit"]);
        assert.equal((await rows(`SELECT relrowsecurity FROM pg_class WHERE relname = 'social_tags'`))[0].relrowsecurity, false);
      });

      test("C4: tag a member in a post and in a comment; stored by account, sent by public id, drawn from the profile", async () => {
        await everyone();
        const made = await createPost(db, MIA, { clubId: 1, body: `Great game ${tag(PETE)} and ${tag(PETE)}, see ${tag(QUINN)}` });
        assert.equal(made.ok, true);
        const postId = made.ok ? made.value.id : 0;
        // One row per person (the second copy of Pete's tag is the same tag); the account id lives only here.
        assert.deepEqual((await tagRows()).map((r) => [Number(r.post_id), r.comment_id, Number(r.tagged_id), r.notified_at]), [[postId, null, PETE, null], [postId, null, QUINN, null]]);
        assert.equal((await rows(`SELECT body FROM social_posts WHERE id = $1`, [postId]))[0].body, `Great game ${tag(PETE)} and ${tag(PETE)}, see ${tag(QUINN)}`);
        const seen = await onePost(db, TAMA, postId);
        assert.equal(seen.ok, true);
        const post = seen.ok ? seen.value : null;
        assert.deepEqual(post?.tags, [{ publicId: pid(PETE), displayName: "Pete the Smash" }, { publicId: pid(QUINN), displayName: "Quinn Q" }]);
        // Nothing but a public id and a display name: no account id, no email, no phone.
        const text = JSON.stringify(post);
        for (const secret of ["pete@", "quinn@", "last_name", "tagged_id", "player_id"]) assert.ok(!text.includes(secret), secret);
        for (const t of post?.tags ?? []) assert.deepEqual(Object.keys(t).sort(), ["displayName", "publicId"]);
        // A name is read now: renaming shows everywhere, the words keep the token.
        await admin.query(`UPDATE social_profiles SET display_name = 'Pete Prime' WHERE player_id = $1`, [PETE]);
        const again = await feed(db, QUINN);
        assert.deepEqual(again.posts[0].tags?.map((t) => [t.displayName, t.mine]), [["Pete Prime", undefined], ["Quinn Q", true]], "the tagged person's own tag says `mine`");
        // A comment, by a different person, on that post.
        const c = await addComment(db, TAMA, postId, `thanks ${tag(PETE)}`);
        assert.equal(c.ok, true);
        assert.deepEqual(c.ok ? c.value.tags : null, [{ publicId: pid(PETE), displayName: "Pete Prime" }]);
        const listed = await listComments(db, MIA, postId);
        assert.deepEqual(listed.ok ? listed.value[0].tags : null, [{ publicId: pid(PETE), displayName: "Pete Prime" }]);
        assert.equal((await tagRows("comment_id IS NOT NULL")).length, 1);
        // A comment with no tag has no `tags` at all.
        const plain = await addComment(db, TAMA, postId, "plain words");
        assert.equal(plain.ok && "tags" in plain.value, false);
      });

      test("a reader sees only the tagged people they could see; the rest are an unlinked @someone", async () => {
        await everyone();
        // Sione is in both clubs; Linh only in club 2. A club-2 post by Sione tags Linh, shared with everyone.
        const made = await createPost(db, SIONE, { clubId: club2, body: `with ${tag(LINH)}`, visibility: "everyone" });
        assert.equal(made.ok, true);
        const postId = made.ok ? made.value.id : 0;
        // Linh's profile is for her clubs only: Mia (club 1 only) sees the post but not the tag.
        assert.equal((await onePost(db, MIA, postId)).ok, true);
        const forMia = await onePost(db, MIA, postId);
        assert.equal(forMia.ok && "tags" in forMia.value, false);
        // People who may see her profile see the tag.
        const forNam = await onePost(db, NAM, postId);
        assert.deepEqual(forNam.ok ? forNam.value.tags?.map((t) => t.publicId) : null, [pid(LINH)]);
        // And once she opens her profile to everyone, Mia does too.
        await admin.query(`UPDATE social_profiles SET visibility = 'everyone' WHERE player_id = $1`, [LINH]);
        const open = await onePost(db, MIA, postId);
        assert.deepEqual(open.ok ? open.value.tags?.map((t) => t.publicId) : null, [pid(LINH)]);
      });

      test("who may not be tagged is refused with one answer, whatever the reason; a made-up id is the same", async () => {
        await everyone();
        const ctx = { kind: "post", clubId: 1, visibility: "club" } as const;
        const ok = async (id: number) => (await validateTags(db, MIA, tag(id), ctx)).ok;
        assert.equal(await ok(PETE), true, "the control: a member of the club");
        assert.equal(await ok(SIONE), true);
        const reasons: [string, () => Promise<unknown>, () => Promise<unknown>][] = [
          ["blocked by the writer", () => blockRow(MIA, PETE), () => admin.query(`TRUNCATE user_blocks`)],
          ["the writer is blocked by them", () => blockRow(PETE, MIA), () => admin.query(`TRUNCATE user_blocks`)],
          ["suspended", () => suspendRow(PETE), () => admin.query(`TRUNCATE player_suspensions`)],
          ["banned from the club", () => banRow(1, PETE), () => admin.query(`TRUNCATE social_club_bans`)],
          ["a deleted account", () => admin.query(`UPDATE players SET deleted_at = now() WHERE id = $1`, [PETE]), () => admin.query(`UPDATE players SET deleted_at = NULL WHERE id = $1`, [PETE])],
          ["left the club", () => admin.query(`UPDATE club_members SET status = 'disabled' WHERE user_id = $1 AND tenant_id = 1`, [PETE]), () => admin.query(`UPDATE club_members SET status = 'active' WHERE user_id = $1`, [PETE])],
          ["the club's Social switched off", () => admin.query(`UPDATE tenant_modules SET enabled = false WHERE tenant_id = 1`), () => admin.query(`UPDATE tenant_modules SET enabled = true WHERE tenant_id = 1`)],
        ];
        for (const [what, doIt, undo] of reasons) {
          await doIt();
          // Switching the club off ends the writer's own Social too; every other reason is only about Pete.
          assert.deepEqual(await validateTags(db, MIA, tag(PETE), ctx), TAG_INVALID, what);
          await undo();
          assert.equal(await ok(PETE), true, `${what}: undone`);
        }
        // Someone who never opted in, someone in no shared club, oneself, an id nobody has.
        assert.deepEqual(await validateTags(db, MIA, `@{${"Z".repeat(12)}}`, ctx), TAG_INVALID, "no such person");
        assert.deepEqual(await validateTags(db, MIA, tag(MIA), ctx), TAG_INVALID, "oneself");
        assert.deepEqual(await validateTags(db, MIA, tag(LINH), ctx), TAG_INVALID, "someone in no club of hers");
        assert.deepEqual(await validateTags(db, LINH, tag(MIA), { kind: "post", clubId: club2, visibility: "club" }), TAG_INVALID, "and the other way round");
        // A person with no profile has no public id to name: a junior (no account at all) is the same case.
        const none = await rows(`SELECT count(*)::int AS n FROM social_profiles WHERE player_id = $1`, [NOPROFILE]);
        assert.equal(none[0].n, 0);
        // A club-only post can tag only people who can see it: Sione shares club 1 with Mia but not Hanoi's.
        assert.deepEqual(await validateTags(db, LINH, tag(MIA), { kind: "post", clubId: club2, visibility: "club" }), TAG_INVALID);
        assert.deepEqual(await validateTags(db, SIONE, tag(MIA), { kind: "post", clubId: club2, visibility: "club" }), TAG_INVALID, "Mia is not in the club the post is in");
        assert.equal((await validateTags(db, SIONE, tag(MIA), { kind: "post", clubId: club2, visibility: "everyone" })).ok, true, "shared with everyone: any shared club will do");
        // Nothing was written by any refusal, and a refused post is not saved.
        assert.deepEqual(await createPost(db, MIA, { clubId: 1, body: `hello ${tag(LINH)}` }), TAG_INVALID);
        assert.equal((await rows(`SELECT count(*)::int AS n FROM social_posts`))[0].n, 0);
        assert.equal((await tagRows()).length, 0);
        // Not a mix: one bad tag refuses the whole post.
        assert.deepEqual(await createPost(db, MIA, { clubId: 1, body: `${tag(PETE)} ${tag(LINH)}` }), TAG_INVALID);
      });

      test("a comment can tag only people who can see the post it is on", async () => {
        await everyone();
        const post = await rawPost(PETE, 1);
        // Linh is in no club of Pete's; Sione is. Quinn blocked Pete: the post is gone for her.
        assert.deepEqual(await addComment(db, MIA, post, `${tag(LINH)} look`), TAG_INVALID);
        await blockRow(QUINN, PETE);
        assert.deepEqual(await addComment(db, MIA, post, `${tag(QUINN)} look`), TAG_INVALID, "she can't see Pete's post");
        const fine = await addComment(db, MIA, post, `${tag(TAMA)} look`);
        assert.equal(fine.ok, true);
        // A post the writer can't see: nothing to tag in.
        const hidden = await rawPost(PETE, 1, { state: "hidden" });
        assert.deepEqual(await addComment(db, MIA, hidden, `${tag(TAMA)}`), { ok: false, code: "not_found" });
      });

      test("at most 10 tags in one post or comment; more is refused before anything else", async () => {
        await everyone();
        const extra: number[] = [];
        for (let i = 0; i < 10; i++) {
          const p = Number((await rows(`INSERT INTO players (email, first_name, last_name) VALUES ($1, 'X', 'Y') RETURNING id`, [`cap${++counter}-${i}@wolves.test`]))[0].id);
          await admin.query(`INSERT INTO club_members (tenant_id, user_id, role, status) VALUES (1, $1, 'member', 'active')`, [p]);
          await join(p, `Cap ${i}`);
          extra.push(p);
        }
        const ten = extra.map(tag).join(" ");
        assert.equal((await createPost(db, MIA, { clubId: 1, body: `ten ${ten}` })).ok, true);
        assert.equal((await tagRows()).length, 10);
        assert.deepEqual(await createPost(db, MIA, { clubId: 1, body: `eleven ${ten} ${tag(PETE)}` }), { ok: false, code: "too_many_tags" });
        const post = await rawPost(PETE, 1);
        assert.equal((await addComment(db, MIA, post, ten)).ok, true);
        assert.deepEqual(await addComment(db, MIA, post, `${ten} ${tag(PETE)}`), { ok: false, code: "too_many_tags" });
        // The same person eleven times is one tag.
        assert.equal((await createPost(db, MIA, { clubId: 1, body: Array(11).fill(tag(PETE)).join(" ") })).ok, true);
        // The database holds the line too: tokens that were not checked can't make a row for a made-up person.
        await assert.rejects(admin.query(`INSERT INTO social_tags (post_id, comment_id, tagged_id) VALUES (1, 1, ${PETE})`), /social_tags_one_target_check/);
        await assert.rejects(admin.query(`INSERT INTO social_tags (tagged_id) VALUES (${PETE})`), /social_tags_one_target_check/);
      });

      test("the words around a tag are screened and counted; the random id is not a word", async () => {
        await everyone();
        // A hold word still holds; a tag next to it doesn't change that.
        const held = await createPost(db, MIA, { clubId: 1, body: `whore ${tag(PETE)}` });
        assert.equal(held.ok && held.value.state, "held");
        // Words made only of an id never trip the screen, and the limit counts the token as written.
        const longest = await createPost(db, MIA, { clubId: 1, body: `${"x".repeat(500 - tag(PETE).length)}${tag(PETE)}` });
        assert.equal(longest.ok, true);
        assert.deepEqual(await createPost(db, MIA, { clubId: 1, body: `${"x".repeat(501 - tag(PETE).length)}${tag(PETE)}` }), { ok: false, code: "too_long" });
      });

      test("the @ search: only people who may be tagged, minimal fields, the same answer for everything else", async () => {
        await everyone();
        const find = async (text: string, ctx = { kind: "post", clubId: 1, visibility: "club" } as Parameters<typeof searchTaggable>[3], as = MIA) => searchTaggable(db, as, text, ctx);
        assert.deepEqual(await find("pe"), [{ publicId: pid(PETE), displayName: "Pete the Smash" }]);
        // By any word of the name, case and spacing ignored; results are sorted and every field is public.
        assert.deepEqual((await find("  SMASH ")).map((p) => p.displayName), ["Pete the Smash"], "a word of the name, any case, and never oneself");
        assert.deepEqual((await find("s")).map((p) => p.displayName), ["Pete the Smash", "Sione S"], "sorted by name");
        for (const hit of await find("s")) assert.deepEqual(Object.keys(hit).sort(), ["displayName", "publicId"]);
        // Everything that makes someone untaggable makes them unfindable, indistinguishably from not existing.
        const nobody = await find("zzzz");
        assert.deepEqual(nobody, []);
        for (const [what, doIt, undo] of [
          ["blocked", () => blockRow(MIA, PETE), () => admin.query(`TRUNCATE user_blocks`)],
          ["blocked them", () => blockRow(PETE, MIA), () => admin.query(`TRUNCATE user_blocks`)],
          ["suspended", () => suspendRow(PETE), () => admin.query(`TRUNCATE player_suspensions`)],
          ["banned", () => banRow(1, PETE), () => admin.query(`TRUNCATE social_club_bans`)],
          ["deleted", () => admin.query(`UPDATE players SET deleted_at = now() WHERE id = $1`, [PETE]), () => admin.query(`UPDATE players SET deleted_at = NULL WHERE id = $1`, [PETE])],
          ["left", () => admin.query(`UPDATE club_members SET status = 'disabled' WHERE user_id = $1`, [PETE]), () => admin.query(`UPDATE club_members SET status = 'active' WHERE user_id = $1`, [PETE])],
        ] as const) {
          await doIt();
          assert.deepEqual(await find("pete"), nobody, what);
          await undo();
        }
        assert.equal((await find("pete")).length, 1);
        // Someone in another club only is not found by a Community-wide search either, even with an open profile.
        await admin.query(`UPDATE social_profiles SET visibility = 'everyone' WHERE player_id = $1`, [LINH]);
        assert.deepEqual(await find("linh"), []);
        // A new post for the club only finds the club's people; Sione (in both clubs) is found from either side.
        assert.deepEqual((await find("sione", { kind: "post", clubId: club2, visibility: "club" })), [], "Mia is not in Hanoi's club");
        assert.deepEqual((await find("sione", { kind: "post", clubId: club2, visibility: "club" }, LINH)).map((p) => p.publicId), [pid(SIONE)]);
        // Shared with everyone: any club they share will do, so Sione finds the Wolves from a Hanoi post.
        assert.deepEqual((await find("smash", { kind: "post", clubId: club2, visibility: "everyone" }, SIONE)).map((p) => p.publicId), [pid(PETE), pid(MIA)]);
        // A comment search is scoped to people who can see that post.
        const post = await rawPost(PETE, 1);
        await blockRow(QUINN, PETE);
        assert.deepEqual(await find("quinn", { kind: "comment", postId: post }), [], "she can't see the post");
        assert.equal((await find("tama", { kind: "comment", postId: post })).length, 1);
        assert.deepEqual(await find("tama", { kind: "comment", postId: 999999 }), [], "a post nobody has");
        // Typed letters are never patterns or injection; empty and over-long are nothing.
        for (const bad of ["%", "_", "\\", "' OR 1=1 --", "", "   ", "x".repeat(41), "p%", "%e"]) assert.deepEqual(await find(bad), [], JSON.stringify(bad));
        assert.deepEqual(await searchTaggable(db, MIA, 42 as unknown as string, { kind: "post", clubId: 1, visibility: "club" }), []);
        assert.deepEqual(await searchTaggable(db, MIA, ["pete"] as unknown as string, { kind: "post", clubId: 1, visibility: "club" }), []);
        // Someone without Social gets nothing, and the list is short.
        assert.deepEqual(await find("pete", { kind: "post", clubId: 1, visibility: "club" }, NOPROFILE), []);
        assert.ok(SEARCH_LIMIT === 8);
      });

      test("the search never gives more than 8, and only the first letters of a word match", async () => {
        await everyone();
        for (let i = 0; i < 12; i++) {
          const p = Number((await rows(`INSERT INTO players (email, first_name, last_name) VALUES ($1, 'X', 'Y') RETURNING id`, [`many${++counter}-${i}@wolves.test`]))[0].id);
          await admin.query(`INSERT INTO club_members (tenant_id, user_id, role, status) VALUES (1, $1, 'member', 'active')`, [p]);
          await join(p, `Zed ${String(i).padStart(2, "0")}`);
        }
        const hits = await searchTaggable(db, MIA, "zed", { kind: "post", clubId: 1, visibility: "club" });
        assert.equal(hits.length, 8);
        assert.deepEqual(hits.map((h) => h.displayName), ["Zed 00", "Zed 01", "Zed 02", "Zed 03", "Zed 04", "Zed 05", "Zed 06", "Zed 07"]);
        assert.deepEqual(await searchTaggable(db, MIA, "ed", { kind: "post", clubId: 1, visibility: "club" }), [], "the middle of a word isn't a match");
        assert.equal((await searchTaggable(db, MIA, "00", { kind: "post", clubId: 1, visibility: "club" })).length, 1, "but any word of a name may start with it");
      });

      test("taking your own tag off: only the tagged person, only their own, once; it goes from every read and stays gone", async () => {
        await everyone();
        const made = await createPost(db, MIA, { clubId: 1, body: `${tag(PETE)} ${tag(QUINN)}` });
        const postId = made.ok ? made.value.id : 0;
        const c = await addComment(db, TAMA, postId, `${tag(PETE)} ${tag(QUINN)}`);
        const commentId = c.ok ? c.value.id : 0;
        // The writer, a stranger, a person who isn't tagged, and ids that aren't ids: nothing changes, one answer.
        for (const who of [MIA, TAMA, SIONE, LINH]) {
          assert.deepEqual(await removeOwnTag(db, who, { postId }), { ok: false, code: "not_found" }, `player ${who}`);
          assert.deepEqual(await removeOwnTag(db, who, { commentId }), { ok: false, code: "not_found" }, `player ${who}`);
        }
        for (const bad of [0, -1, 1.5, Number.NaN, 2 ** 60, "1" as unknown as number, null as unknown as number]) {
          assert.deepEqual(await removeOwnTag(db, PETE, { postId: bad }), { ok: false, code: "not_found" }, String(bad));
          assert.deepEqual(await removeOwnTag(db, PETE, { commentId: bad }), { ok: false, code: "not_found" }, String(bad));
        }
        assert.deepEqual(await removeOwnTag(db, PETE, { postId: 987654 }), { ok: false, code: "not_found" });
        assert.equal((await tagRows("removed_at IS NOT NULL")).length, 0, "nothing was taken off by anyone else");
        // Pete takes his own off the post only; the comment's tag is separate.
        assert.deepEqual(await removeOwnTag(db, PETE, { postId }), { ok: true, value: null });
        assert.deepEqual(await removeOwnTag(db, PETE, { postId }), { ok: false, code: "not_found" }, "twice");
        assert.deepEqual((await tagRows("removed_at IS NOT NULL")).map((r) => [Number(r.post_id), Number(r.tagged_id)]), [[postId, PETE]]);
        const post = await onePost(db, TAMA, postId);
        assert.deepEqual(post.ok ? post.value.tags?.map((t) => t.publicId) : null, [pid(QUINN)]);
        assert.deepEqual((await feed(db, MIA)).posts[0].tags?.map((t) => t.publicId), [pid(QUINN)]);
        const comments = await listComments(db, MIA, postId);
        assert.deepEqual(comments.ok ? comments.value[0].tags?.map((t) => t.publicId) : null, [pid(PETE), pid(QUINN)]);
        assert.deepEqual(await removeOwnTag(db, PETE, { commentId }), { ok: true, value: null });
        // Nobody tells a person whose tag is off, and the same words can't put it back.
        assert.deepEqual(await mentionNotices(db, { type: "mention", postId }).then((x) => x.map((m) => m.to)), [QUINN]);
        assert.deepEqual(await mentionNotices(db, { type: "mention", postId, commentId }).then((x) => x.map((m) => m.to)), [QUINN]);
        // Even after the post is gone from sight, the person's own tag is still theirs to take off.
        await admin.query(`UPDATE social_posts SET state = 'hidden' WHERE id = $1`, [postId]);
        assert.deepEqual(await removeOwnTag(db, QUINN, { postId }), { ok: true, value: null });
      });

      test("C5: a tag arrives once, to the right person, with a way to the post; never to the writer", async () => {
        await everyone();
        const sent: { to: number; input: Record<string, unknown> }[] = [];
        const deps = { notify: async (to: number, input: unknown) => void sent.push({ to, input: input as Record<string, unknown> }), clubName: () => "Three Wolves" };
        const events: SocialEvent[] = [];
        const made = await createPost(db, MIA, { clubId: 1, body: `Good game ${tag(PETE)} and ${tag(QUINN)}` }, { onEvent: (e) => events.push(e) });
        assert.equal(made.ok, true);
        const postId = made.ok ? made.value.id : 0;
        assert.deepEqual(events, [{ type: "mention", postId }]);
        assert.equal(await tellAboutMentions(db, events[0] as never, deps), true);
        assert.deepEqual(sent.map((s) => s.to).sort(), [PETE, QUINN]);
        const toPete = sent.find((s) => s.to === PETE)!.input;
        assert.deepEqual(toPete, {
          kind: "social",
          type: "mention",
          clubName: "Three Wolves",
          title: "Smash Queen tagged you in a post",
          body: "Good game @Pete the Smash and @Quinn Q",
          preview: "Good game @Pete the Smash and @Quinn Q",
          actor: "Smash Queen",
          path: `/community/posts/${postId}`,
          group: `mention:post:${postId}`,
        });
        assert.ok(!JSON.stringify(sent).includes("AbCd") && !JSON.stringify(sent).includes(pid(PETE)), "no id in the words of a notice");
        assert.equal((await tagRows("notified_at IS NULL")).length, 0);
        // Looking again, retrying, editing nothing: still once. Two at the same moment: one.
        assert.equal(await tellAboutMentions(db, events[0] as never, deps), false);
        assert.equal(sent.length, 2);
        const second = await createPost(db, MIA, { clubId: 1, body: `again ${tag(TAMA)}` });
        const secondId = second.ok ? second.value.id : 0;
        const both = await Promise.all([tellAboutMentions(db, { type: "mention", postId: secondId }, deps), tellAboutMentions(db, { type: "mention", postId: secondId }, deps)]);
        assert.deepEqual(both.sort(), [false, true]);
        assert.equal(sent.filter((s) => s.to === TAMA).length, 1);
        // Through the one entry point the app uses.
        const viaSocial = await createPost(db, MIA, { clubId: 1, body: `via ${tag(SIONE)}` });
        assert.equal(await tellAboutSocial(db, { type: "mention", postId: viaSocial.ok ? viaSocial.value.id : 0 }, deps), true);
        assert.equal(sent.filter((s) => s.to === SIONE).length, 1);
      });

      test("a comment's tag opens the post; the post's author is told once, as tagged, not also as commented on", async () => {
        await everyone();
        const post = await rawPost(MIA, 1);
        const sent: { to: number; input: Record<string, unknown> }[] = [];
        const deps = { notify: async (to: number, input: unknown) => void sent.push({ to, input: input as Record<string, unknown> }), clubName: () => "Three Wolves" };
        const events: SocialEvent[] = [];
        const c = await addComment(db, PETE, post, `${tag(MIA)} and ${tag(QUINN)}, nice`, { onEvent: (e) => events.push(e) });
        assert.equal(c.ok, true);
        const commentId = c.ok ? c.value.id : 0;
        assert.deepEqual(events.map((e) => e.type), ["mention", "comment"]);
        for (const e of events) await tellAboutSocial(db, e, deps);
        assert.deepEqual(sent.map((s) => [s.to, s.input.type]).sort(), [[MIA, "mention"], [QUINN, "mention"]], "no comment notice on top of the tag for the post's author");
        assert.equal(sent[0].input.title, "Pete the Smash tagged you in a comment");
        assert.equal(sent[0].input.path, `/community/posts/${post}`);
        assert.equal(sent[0].input.group, `mention:comment:${commentId}`);
        // Without the tag, the author gets the plain comment notice as before.
        sent.length = 0;
        const plain = await addComment(db, QUINN, post, "nice");
        assert.equal(plain.ok, true);
        assert.equal((await socialNotice(db, { type: "comment", commentId: plain.ok ? plain.value.id : 0, postId: post, postAuthorId: MIA, actorId: QUINN, actorName: "Quinn Q" }, { clubName: () => "Three Wolves" }))?.input.type, "comment");
      });

      test("tags in held or hidden words tell nobody; they are told when the words are shown, once", async () => {
        await everyone();
        const sent: number[] = [];
        const deps = { notify: async (to: number) => void sent.push(to), clubName: () => "Three Wolves" };
        const events: SocialEvent[] = [];
        // Held by the word screen: no event at all, and the tag waits.
        const held = await createPost(db, MIA, { clubId: 1, body: `whore ${tag(PETE)}` }, { onEvent: (e) => events.push(e) });
        assert.equal(held.ok && held.value.state, "held");
        assert.deepEqual(events, []);
        const postId = held.ok ? held.value.id : 0;
        assert.equal(await tellAboutMentions(db, { type: "mention", postId }, deps), false, "even if asked");
        assert.deepEqual((await tagRows()).map((r) => r.notified_at), [null]);
        // Held comment: same.
        const post = await rawPost(MIA, 1);
        const hc = await addComment(db, QUINN, post, `whore ${tag(PETE)}`, { onEvent: (e) => events.push(e) });
        assert.deepEqual(events, [], "a held comment tells no one");
        const commentId = hc.ok ? hc.value.id : 0;
        assert.equal(await tellAboutMentions(db, { type: "mention", postId: post, commentId }, deps), false);
        // A comment on a held post: the post is out of sight, so are its comments' tags.
        const heldPost = await rawPost(MIA, 1, { state: "held" });
        await admin.query(`INSERT INTO social_comments (post_id, author_id, body) VALUES ($1, $2, 'x')`, [heldPost, QUINN]);
        // Hidden and removed: nobody.
        for (const state of ["hidden", "removed"]) {
          await admin.query(`UPDATE social_posts SET state = $2 WHERE id = $1`, [postId, state]);
          assert.equal(await tellAboutMentions(db, { type: "mention", postId }, deps), false, state);
        }
        // Shown (a moderator restored it, an admin approved its photo): now, and once.
        await admin.query(`UPDATE social_posts SET state = 'visible' WHERE id = $1`, [postId]);
        assert.equal(await tellAboutMentions(db, { type: "mention", postId }, deps), true);
        assert.equal(await tellAboutMentions(db, { type: "mention", postId }, deps), false);
        assert.deepEqual(sent, [PETE]);
        // The comment's tag waits the same way, then is told once.
        await admin.query(`UPDATE social_comments SET state = 'visible' WHERE id = $1`, [commentId]);
        assert.equal(await tellAboutMentions(db, { type: "mention", postId: post, commentId }, deps), true);
        assert.equal(await tellAboutMentions(db, { type: "mention", postId: post, commentId }, deps), false);
        assert.deepEqual(sent, [PETE, PETE]);
      });

      test("blocked, suspended, banned, gone or out-of-sight people get nothing, and learn nothing", async () => {
        await everyone();
        const sent: number[] = [];
        const deps = { notify: async (to: number) => void sent.push(to), clubName: () => "Three Wolves" };
        const tagged = async (who: number) => {
          const made = await createPost(db, MIA, { clubId: 1, body: `hi ${tag(who)}` });
          return made.ok ? made.value.id : 0;
        };
        const cases: [string, number, () => Promise<unknown>, () => Promise<unknown>][] = [
          ["they blocked the writer after being tagged", PETE, () => blockRow(PETE, MIA), () => admin.query(`TRUNCATE user_blocks`)],
          ["the writer blocked them after", PETE, () => blockRow(MIA, PETE), () => admin.query(`TRUNCATE user_blocks`)],
          ["they were suspended", PETE, () => suspendRow(PETE), () => admin.query(`TRUNCATE player_suspensions`)],
          ["the writer was suspended", PETE, () => suspendRow(MIA), () => admin.query(`TRUNCATE player_suspensions`)],
          ["the club banned them", PETE, () => banRow(1, PETE), () => admin.query(`TRUNCATE social_club_bans`)],
          ["the club banned the writer", PETE, () => banRow(1, MIA), () => admin.query(`TRUNCATE social_club_bans`)],
          ["their account was deleted", PETE, () => admin.query(`UPDATE players SET deleted_at = now() WHERE id = $1`, [PETE]), () => admin.query(`UPDATE players SET deleted_at = NULL WHERE id = $1`, [PETE])],
          ["they left the club", PETE, () => admin.query(`UPDATE club_members SET status = 'disabled' WHERE user_id = $1`, [PETE]), () => admin.query(`UPDATE club_members SET status = 'active' WHERE user_id = $1`, [PETE])],
        ];
        for (const [what, who, doIt, undo] of cases) {
          const post = await tagged(who);
          await doIt();
          assert.equal(await tellAboutMentions(db, { type: "mention", postId: post }, deps), false, what);
          assert.deepEqual(await mentionNotices(db, { type: "mention", postId: post }), [], what);
          await undo();
          // Nothing was spent: once the reason is gone, the tag still tells (once).
          assert.equal(await tellAboutMentions(db, { type: "mention", postId: post }, deps), true, `${what}: undone`);
          // The same writer tags the same person in every case: a day on, so the per-person cap (C7) is not what is being tested.
          await admin.query(`UPDATE social_tags SET notified_at = now() - interval '25 hours' WHERE notified_at IS NOT NULL`);
        }
        assert.equal(sent.length, cases.length);
        // A post only for the writer's club, and a tag that can't see it (they left the club that has it): nothing.
        const club2Post = await createPost(db, SIONE, { clubId: club2, body: `ho ${tag(LINH)}` });
        await admin.query(`UPDATE club_members SET status = 'disabled' WHERE user_id = $1 AND tenant_id = $2`, [LINH, club2]);
        assert.equal(await tellAboutMentions(db, { type: "mention", postId: club2Post.ok ? club2Post.value.id : 0 }, deps), false);
      });

      test("a writer's tags tell at most MENTION_NOTICES_PER_DAY people a day; the tags themselves still stand", async () => {
        await everyone();
        const sent: number[] = [];
        const deps = { notify: async (to: number) => void sent.push(to), clubName: () => "Three Wolves" };
        for (let i = 0; i < MENTION_NOTICES_PER_DAY; i++) {
          // Old posts (so the daily post limit is not what stops the next one), tags told just now.
          const post = Number((await rows(`INSERT INTO social_posts (author_id, club_id, kind, body, created_at) VALUES ($1, 1, 'text', 'old', now() - interval '40 hours') RETURNING id`, [MIA]))[0].id);
          await admin.query(`INSERT INTO social_tags (post_id, tagged_id, notified_at) VALUES ($1, $2, now())`, [post, TAMA]);
        }
        const made = await createPost(db, MIA, { clubId: 1, body: `one more ${tag(PETE)}` });
        assert.equal(made.ok, true);
        assert.equal(await tellAboutMentions(db, { type: "mention", postId: made.ok ? made.value.id : 0 }, deps), false);
        assert.deepEqual(sent, []);
        assert.equal((await tagRows("tagged_id = $1".replace("$1", String(PETE)))).length, 1, "the tag is there");
        // Someone else's tags are counted on their own.
        const other = await createPost(db, QUINN, { clubId: 1, body: `hi ${tag(PETE)}` });
        assert.equal(await tellAboutMentions(db, { type: "mention", postId: other.ok ? other.value.id : 0 }, deps), true);
        // And a day later the cap is open again.
        await admin.query(`UPDATE social_tags SET notified_at = now() - interval '25 hours' WHERE tagged_id = $1`, [TAMA]);
        assert.equal(await tellAboutMentions(db, { type: "mention", postId: made.ok ? made.value.id : 0 }, deps), true);
      });

      test("the person's own choices rule it: Community notices off sends no push; the Inbox follows its own switch; no phone, no push", async () => {
        await everyone();
        const ENV = { PUSH_KEKS: `p1:${randomBytes(32).toString("base64")}` };
        const PHONE = `fcm-tags-device-001:APA91b${"x".repeat(60)}`;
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
        const tagPete = async () => {
          const made = await createPost(db, MIA, { clubId: 1, body: `yo ${tag(PETE)}` });
          return tellAboutMentions(db, { type: "mention", postId: made.ok ? made.value.id : 0 }, deps);
        };
        // On by default (Community is the one kind that starts on): a push and an Inbox message.
        assert.equal(await tagPete(), true);
        assert.equal(pushes.length, 1);
        assert.equal(pushes[0].type, "mention");
        assert.equal(pushes[0].title, "Smash Queen tagged you in a post");
        assert.equal(inbox.length, 1);
        assert.match(inbox[0].text, /Smash Queen tagged you in a post\nyo @Pete the Smash\n\/community\/posts\/\d+$/);
        // Switched off: no push. The Inbox has its own switch (Settings → Messages in the app), still on.
        await setPrefs(db, PETE, { social: false });
        assert.equal(await tagPete(), true);
        assert.equal(pushes.length, 1, "no push once Community notices are off");
        assert.equal(inbox.length, 2);
        // The person who has no phone: Inbox only.
        assert.equal(await (async () => { const made = await createPost(db, MIA, { clubId: 1, body: `hello ${tag(QUINN)}` }); return tellAboutMentions(db, { type: "mention", postId: made.ok ? made.value.id : 0 }, deps); })(), true);
        assert.equal(pushes.length, 1);
        assert.equal(inbox.length, 3);
        // Mentions use the "social" kind: the only one with a switch, and not a new one.
        assert.equal(NOTICE_TYPES.mention.kind, "social");
      });

      test("deleting an account removes the tags that name it and the tags in its words; the download lists where they were tagged", async () => {
        await everyone();
        const made = await createPost(db, MIA, { clubId: 1, body: `hey ${tag(PETE)} ${tag(QUINN)}` });
        const postId = made.ok ? made.value.id : 0;
        const mine = await createPost(db, PETE, { clubId: 1, body: `hello ${tag(TAMA)}` });
        await addComment(db, TAMA, postId, `me too ${tag(PETE)}`);
        await removeOwnTag(db, QUINN, { postId });
        const exported = await exportSocial(db, PETE);
        assert.deepEqual(exported.tags.map((t) => [t.targetType, t.removed]), [["post", false], ["comment", false]]);
        assert.deepEqual(Object.keys(exported.tags[0]).sort(), ["createdAt", "removed", "targetId", "targetType"], "no one is named");
        assert.deepEqual((await exportSocial(db, QUINN)).tags.map((t) => t.removed), [true]);
        assert.deepEqual((await exportSocial(db, MIA)).tags, [], "the writer isn't tagged");
        await forgetSocial(db, PETE, { deleteFiles: async () => {}, listFiles: async () => [], alert: async () => {} });
        // Pete's tags are gone; so are the tags in Pete's own post; Quinn's, Tama's and the others' remain.
        assert.deepEqual((await tagRows()).map((r) => [Number(r.post_id) || null, Number(r.tagged_id)]), [[postId, QUINN]]);
        assert.equal(mine.ok, true);
        assert.equal((await rows(`SELECT count(*)::int AS n FROM social_tags WHERE tagged_id = $1`, [PETE]))[0].n, 0);
      });

      test("cross-club isolation: no one reaches a club's space through a tag", async () => {
        await everyone();
        // Linh (Hanoi only) can't tag Mia (Wolves only), can't find her, can't be told about a Wolves post.
        const post = await rawPost(MIA, 1);
        assert.deepEqual(await addComment(db, LINH, post, `${tag(MIA)}`), { ok: false, code: "not_found" }, "she can't even see the post");
        assert.deepEqual(await searchTaggable(db, LINH, "smash", { kind: "post", clubId: 1, visibility: "club" }), [], "Wolves' people, from Hanoi's side");
        assert.deepEqual(await searchTaggable(db, LINH, "smash", { kind: "post", clubId: club2, visibility: "club" }), []);
        // A tag row made by hand for someone who can't see the post tells nobody.
        await admin.query(`INSERT INTO social_tags (post_id, tagged_id) VALUES ($1, $2)`, [post, LINH]);
        const sent: number[] = [];
        assert.equal(await tellAboutMentions(db, { type: "mention", postId: post }, { notify: async (to: number) => void sent.push(to), clubName: () => "x" }), false);
        assert.deepEqual(sent, []);
        // And nobody can take Linh's tag off but Linh.
        assert.deepEqual(await removeOwnTag(db, MIA, { postId: post }), { ok: false, code: "not_found" });
        assert.deepEqual(await removeOwnTag(db, LINH, { postId: post }), { ok: true, value: null });
      });
    });
  }
});

// What the notice-registry test checks for kinds, checked here for the tag's type: its icon exists in the app.
test("the tag's notice type is Community's own kind, drawn with an icon the app has, in kudos' coral", () => {
  const icons = fs.readFileSync(new URL("../../app/src/components/Icon.tsx", import.meta.url), "utf8");
  assert.ok(new RegExp(`^  ["]?${NOTICE_TYPES.mention.icon}["]?: \\[`, "m").test(icons));
  assert.equal(NOTICE_TYPES.mention.tone, NOTICE_TYPES.kudos.tone);
});
