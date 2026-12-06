// Several photos in one post, the carousel (build sheet item C8; migration
// 0063_post_photos): writing a post with up to six photos (lib/social/posts.ts),
// reading them back for each reader (lib/social/feed.ts, lib/social/photos.ts
// morePostPhotos), a photo still waiting for an admin, one taken down later,
// a post shared with everyone across clubs, deleting the post, reporting it
// (the evidence copy and the moderation queue), and an account's deletion and
// export (lib/social/data-rights.ts). Against a real Postgres, with two
// clubs, once as the database owner (TENANT_SCOPE=off) and once as the app's
// role for one club (TENANT_SCOPE=enforce). Made-up people only.
import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { randomBytes } from "node:crypto";
import pg from "pg";
import { COMMUNITY_RULES_VERSION, POST_PHOTOS_MAX } from "@luvallplay/core/social";
import { migrate } from "../scripts/db/migrate.mjs";
import { fileReport } from "../lib/moderation/reports.ts";
import { moderationSeal } from "../lib/moderation/seal.ts";
import { platformQueue } from "../lib/moderation/queue.ts";
import { newPublicId } from "../lib/social/public-id.ts";
import { createPost, deletePost, loadVisiblePost } from "../lib/social/posts.ts";
import { feed, onePost, type FeedPost } from "../lib/social/feed.ts";
import { exportSocial, forgetSocial } from "../lib/social/data-rights.ts";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `social_post_photos_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");
const STORE = "https://store.example/files";
const key = () => randomBytes(32).toString("base64");
type TxClient = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; command?: string }>; release(destroy?: Error | boolean): void };

describe("a post's photos, the carousel (C8)", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const saved = { ...process.env };
  let admin: pg.Client;
  let database: typeof import("../lib/database.ts");
  let photosDb: typeof import("../lib/photos-db.ts");
  let club2 = 0;
  // Seed accounts in Three Wolves (club 1): 3 Mia, 4 Pete, 5 Quinn. Hanoi Smash (club 2) only: Linh, Nam.
  const MIA = 3;
  const PETE = 4;
  const QUINN = 5;
  let LINH = 0;
  let NAM = 0;
  const KEYS = { MODERATION_KEKS: `m1:${key()}` };
  const seal = moderationSeal(KEYS);
  const rows = async (text: string, params: unknown[] = []) => (await admin.query(text, params)).rows;
  let n = 0;

  async function join(playerId: number, displayName: string) {
    await admin.query(`INSERT INTO social_profiles (player_id, public_id, display_name, visibility, adult_confirmed_at, rules_version) VALUES ($1, $2, $3, 'club', now(), $4)`, [playerId, newPublicId(), displayName, COMMUNITY_RULES_VERSION]);
  }
  async function everyone() {
    await join(MIA, "Smash Queen");
    await join(PETE, "Pete the Smash");
    await join(QUINN, "Quinn Q");
    await join(LINH, "Linh N");
    await join(NAM, "Nam T");
  }
  /** A post's photo written straight to the table, as the owner (the image check is tests/social-photos.test.ts's). */
  async function photo(playerId: number, status = "approved", clubId = 1) {
    const url = `${STORE}/social-photos/${playerId}/${++n}-d.jpg`;
    const r = await rows(
      `INSERT INTO player_photos (tenant_id, player_id, purpose, status, original_url, display_url, thumb_url, width, height, bytes) VALUES ($1, $2, 'social', $3, $4, $4, $4, 1200, 800 + $5, 1000) RETURNING id`,
      [clubId, playerId, status, url, n],
    );
    return { id: Number(r[0].id), url };
  }
  const photosOf = async (count: number, playerId = MIA, status = "approved", clubId = 1) => {
    const list = [];
    for (let i = 0; i < count; i++) list.push(await photo(playerId, status, clubId));
    return list;
  };
  const urls = (p: FeedPost | undefined) => (p?.photos ?? (p?.photoUrl ? [{ url: p.photoUrl }] : [])).map((x) => x.url);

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
    await admin.query(`INSERT INTO club_members (tenant_id, user_id, role, status) VALUES ($1, $2, 'member', 'active'), ($1, $3, 'member', 'active')`, [club2, LINH, NAM]);
    process.env.POSTGRES_URL = urlFor(NAME);
    process.env.DATABASE_DRIVER = "postgres";
    process.env.TENANT_SLUG = "three-wolves";
    delete process.env.TENANT_SCOPE;
    delete process.env.APP_DATABASE_URL;
    delete process.env.ARENA_TABLE_PREFIX;
    delete process.env.VERCEL_ENV;
    delete process.env.SOCIAL_PILOT_TENANTS;
    delete process.env.RESEND_API_KEY;
    process.env.SOCIAL_AVAILABILITY = "available";
    Object.assign(process.env, KEYS);
    database = await import("../lib/database.ts");
    photosDb = await import("../lib/photos-db.ts");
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

  test("the table and its functions: positions 2 to 6, one photo in one post, no UPDATE for the app, functions for the app only", async () => {
    const grants = (await rows(
      `SELECT has_table_privilege('luvallplay_app', 'social_post_photos', 'UPDATE') AS can_update,
              has_table_privilege('luvallplay_app', 'social_post_photos', 'INSERT') AS can_insert,
              has_table_privilege('luvallplay_app', 'social_post_photos', 'DELETE') AS can_delete,
              has_function_privilege('luvallplay_app', 'social_everyone_post_more_photos(bigint[], integer, boolean)', 'EXECUTE') AS fn1,
              has_function_privilege('luvallplay_app', 'moderation_post_more_photo_urls(bigint)', 'EXECUTE') AS fn2,
              EXISTS (SELECT 1 FROM pg_proc p, aclexplode(p.proacl) a WHERE p.proname IN ('social_everyone_post_more_photos', 'moderation_post_more_photo_urls') AND a.grantee = 0) AS anyone,
              (SELECT bool_and(prosecdef) FROM pg_proc WHERE proname IN ('social_everyone_post_more_photos', 'moderation_post_more_photo_urls')) AS definer`,
    ))[0];
    assert.deepEqual(grants, { can_update: false, can_insert: true, can_delete: true, fn1: true, fn2: true, anyone: false, definer: true });
    assert.equal(POST_PHOTOS_MAX, 6);
    const check = (await rows(`SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = 'social_post_photos_position_check'`))[0];
    assert.match(String(check.def), /"position" >= 2.*"position" <= 6/);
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
        await admin.query(`DELETE FROM player_photos WHERE id > 10`);
        await admin.query(`DELETE FROM club_roles WHERE player_id = $1`, [PETE]);
        await admin.query(`UPDATE players SET deleted_at = NULL WHERE id IN ($1, $2, $3, $4, $5)`, [MIA, PETE, QUINN, LINH, NAM]);
        await admin.query(`INSERT INTO tenant_modules (tenant_id, module_id, enabled) VALUES (1, 'social', true), ($1, 'social', true) ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = true`, [club2]);
      });

      test("three photos: in the author's order for every reader; the first is the one an older app shows", async () => {
        await everyone();
        const [a, b, c] = await photosOf(3);
        const made = await createPost(db, MIA, { clubId: 1, body: "Club night", photoIds: [c.id, a.id, b.id] });
        assert.ok(made.ok, JSON.stringify(made));
        assert.deepEqual([made.value.kind, made.value.state], ["photo", "visible"]);
        assert.deepEqual(await rows(`SELECT photo_id FROM social_posts WHERE id = $1`, [made.value.id]), [{ photo_id: c.id }]);
        assert.deepEqual(await rows(`SELECT position, photo_id FROM social_post_photos WHERE post_id = $1 ORDER BY position`, [made.value.id]), [
          { position: 2, photo_id: a.id },
          { position: 3, photo_id: b.id },
        ]);
        for (const viewer of [MIA, PETE]) {
          const shown = (await feed(db, viewer)).posts[0];
          assert.deepEqual(urls(shown), [c.url, a.url, b.url], `viewer ${viewer}`);
          assert.equal(shown.photoUrl, c.url);
          assert.deepEqual(shown.photos?.map((p) => [p.width, p.height]), [[1200, 800 + Number(c.url.match(/\/(\d+)-d/)![1])], [1200, 800 + Number(a.url.match(/\/(\d+)-d/)![1])], [1200, 800 + Number(b.url.match(/\/(\d+)-d/)![1])]]);
          assert.equal("photosWaiting" in shown, false);
        }
        // Its own page says the same. One photo stays one photo (no list).
        assert.deepEqual(urls((await onePost(db, PETE, made.value.id)).ok ? ((await onePost(db, PETE, made.value.id)) as { value: FeedPost }).value : undefined), [c.url, a.url, b.url]);
        const one = await photo(MIA);
        const single = await createPost(db, MIA, { clubId: 1, photoIds: [one.id] });
        assert.ok(single.ok);
        const shownSingle = (await feed(db, PETE)).posts.find((p) => p.id === single.value.id)!;
        assert.equal(shownSingle.photoUrl, one.url);
        assert.equal("photos" in shownSingle, false);
        // An older app sends one photo as photoId; a newer one may send both, the list's first as photoId.
        const [d, e] = await photosOf(2);
        const both = await createPost(db, MIA, { clubId: 1, photoId: d.id, photoIds: [d.id, e.id] });
        assert.ok(both.ok);
        assert.deepEqual(urls((await feed(db, PETE)).posts.find((p) => p.id === both.value.id)), [d.url, e.url]);
      });

      test("the rules: six at most, each once, the author's own, filed under the post's club, in no other post", async () => {
        await everyone();
        const seven = await photosOf(7);
        assert.deepEqual(await createPost(db, MIA, { clubId: 1, photoIds: seven.map((p) => p.id) }), { ok: false, code: "invalid" });
        assert.deepEqual(await createPost(db, MIA, { clubId: 1, photoIds: [seven[0].id, seven[0].id] }), { ok: false, code: "invalid" });
        assert.deepEqual(await createPost(db, MIA, { clubId: 1, photoId: seven[1].id, photoIds: [seven[0].id, seven[1].id] }), { ok: false, code: "invalid" }, "photoId must be the first");
        assert.deepEqual(await createPost(db, MIA, { clubId: 1, photoIds: "1,2" }), { ok: false, code: "invalid" });
        const petes = await photo(PETE);
        assert.deepEqual(await createPost(db, MIA, { clubId: 1, photoIds: [seven[0].id, petes.id] }), { ok: false, code: "photo_not_found" }, "someone else's");
        const elsewhere = await photo(MIA, "approved", club2);
        assert.deepEqual(await createPost(db, MIA, { clubId: 1, photoIds: [seven[0].id, elsewhere.id] }), { ok: false, code: "photo_not_found" }, "another club's");
        for (const status of ["pending", "rejected", "hidden"]) {
          assert.deepEqual(await createPost(db, MIA, { clubId: 1, photoIds: [seven[0].id, (await photo(MIA, status)).id] }), { ok: false, code: "photo_not_found" }, status);
        }
        assert.equal((await rows(`SELECT count(*)::int AS n FROM social_posts`))[0].n, 0, "nothing was written by a refused post");
        const six = await createPost(db, MIA, { clubId: 1, photoIds: seven.slice(0, 6).map((p) => p.id) });
        assert.ok(six.ok, JSON.stringify(six));
        // A photo already in a post, first or later, can't go in another, first or later.
        const spare = await photo(MIA);
        assert.deepEqual(await createPost(db, MIA, { clubId: 1, photoIds: [spare.id, seven[3].id] }), { ok: false, code: "photo_not_found" }, "a later photo of another post");
        assert.deepEqual(await createPost(db, MIA, { clubId: 1, photoIds: [spare.id, seven[0].id] }), { ok: false, code: "photo_not_found" }, "another post's first");
        assert.deepEqual(await createPost(db, MIA, { clubId: 1, photoId: seven[4].id }), { ok: false, code: "photo_not_found" }, "an older app, a later photo of another post");
        // Two posts racing for one photo, one as its first and one as a later photo: one gets it.
        const [x, y] = await photosOf(2);
        const race = await Promise.all([createPost(db, MIA, { clubId: 1, body: "a", photoIds: [x.id, y.id] }), createPost(db, MIA, { clubId: 1, body: "b", photoIds: [y.id] })]);
        assert.deepEqual(race.map((r) => (r.ok ? "ok" : r.code)).sort(), ["ok", "photo_not_found"]);
      });

      test("a photo still waiting: the post shows the approved ones, the author is told how many wait; all waiting holds the post until one is approved", async () => {
        await everyone();
        const [a, c] = await photosOf(2);
        const waiting = await photo(MIA, "needs_review");
        const made = await createPost(db, MIA, { clubId: 1, body: "Finals", photoIds: [waiting.id, a.id, c.id] });
        assert.ok(made.ok);
        assert.equal(made.value.state, "visible", "shown with the approved ones");
        const theirs = (await feed(db, PETE)).posts[0];
        assert.deepEqual(urls(theirs), [a.url, c.url], "the waiting one never reaches anyone else");
        assert.equal(theirs.photoUrl, a.url, "an older app shows the first approved");
        assert.equal("photosWaiting" in theirs, false);
        assert.ok(!JSON.stringify(theirs).includes(waiting.url));
        const own = (await feed(db, MIA)).posts[0];
        assert.deepEqual(urls(own), [a.url, c.url]);
        assert.equal(own.photosWaiting, 1);

        // Every photo waiting: the post is held, as one waiting photo always held its post.
        const [w1, w2] = await photosOf(2, MIA, "needs_review");
        const held = await createPost(db, MIA, { clubId: 1, body: "Later", photoIds: [w1.id, w2.id] });
        assert.ok(held.ok);
        assert.equal(held.value.state, "held");
        assert.equal(await loadVisiblePost(db, PETE, held.value.id), null);
        const heldOwn = (await feed(db, MIA)).posts.find((p) => p.id === held.value.id)!;
        assert.deepEqual([heldOwn.state, urls(heldOwn), heldOwn.photosWaiting], ["held", [], 2]);
        // An admin approves the second (a later photo): the post is released, with that photo.
        if (mode === "off") {
          assert.deepEqual(await photosDb.adminSetPhotoStatus(w2.id, "approved"), { purpose: "social" });
          const released = (await feed(db, PETE)).posts.find((p) => p.id === held.value.id);
          assert.ok(released, "released for everyone");
          assert.deepEqual(urls(released), [w2.url]);
          // The other is approved too: it joins the carousel in its place, first.
          await photosDb.adminSetPhotoStatus(w1.id, "approved");
          assert.deepEqual(urls((await feed(db, PETE)).posts.find((p) => p.id === held.value.id)), [w1.url, w2.url]);
        }
      });

      test("a photo taken down later drops out of the carousel; the post and the others stay", async () => {
        await everyone();
        const [a, b, c] = await photosOf(3);
        const made = await createPost(db, MIA, { clubId: 1, photoIds: [a.id, b.id, c.id] });
        assert.ok(made.ok);
        await admin.query(`UPDATE player_photos SET status = 'hidden' WHERE id = $1`, [b.id]);
        assert.deepEqual(urls((await feed(db, PETE)).posts[0]), [a.url, c.url]);
        await admin.query(`UPDATE player_photos SET deleted_at = now() WHERE id = $1`, [a.id]);
        const left = (await feed(db, PETE)).posts[0];
        assert.deepEqual([left.photoUrl, "photos" in left], [c.url, false], "one left: shown as one photo");
        // A photo moved to another account (an admin merging duplicates) isn't the author's own post photo any more.
        await admin.query(`UPDATE player_photos SET player_id = $1 WHERE id = $2`, [QUINN, c.id]);
        assert.equal("photoUrl" in (await feed(db, PETE)).posts[0], false);
      });

      test("Community: a post shared with everyone shows its photos in other clubs; a club post's never leave; a block hides them", async () => {
        await everyone();
        // Linh's posts, written as the database owner: under enforce, club 1's connection can't file Hanoi's photos.
        const rawPost = async (photoIds: number[], visibility: "club" | "everyone") => {
          const id = Number((await rows(`INSERT INTO social_posts (author_id, club_id, kind, body, photo_id, visibility) VALUES ($1, $2, 'photo', 'Our courts', $3, $4) RETURNING id`, [LINH, club2, photoIds[0], visibility]))[0].id);
          await admin.query(`INSERT INTO social_post_photos (post_id, position, photo_id) SELECT $1, p.ord + 1, p.id FROM unnest($2::int[]) WITH ORDINALITY AS p(id, ord)`, [id, photoIds.slice(1)]);
          return { value: { id } };
        };
        const pics = await photosOf(3, LINH, "approved", club2);
        const shared = await rawPost(pics.map((p) => p.id), "everyone");
        const own = await photosOf(2, LINH, "approved", club2);
        const clubOnly = await rawPost(own.map((p) => p.id), "club");
        // Nam, in the post's club: the club's own rows.
        assert.deepEqual(urls((await feed(db, NAM)).posts.find((p) => p.id === clubOnly.value.id)), mode === "off" ? own.map((p) => p.url) : [], "under enforce, club 1's connection can't read Hanoi's club post rows");
        // Mia (Three Wolves): under enforce, club 1's connection can't read Hanoi's photo rows; the function brings them.
        assert.deepEqual(urls((await feed(db, MIA)).posts.find((p) => p.id === shared.value.id)), pics.map((p) => p.url));
        assert.equal((await feed(db, MIA)).posts.some((p) => p.id === clubOnly.value.id), false);
        // The function on its own: the floor (a club post, a block either way) whatever the caller asks.
        const fn = async (postIds: number[], viewer: number, report = false) =>
          (await db.query(`SELECT post_id, position, display_url FROM social_everyone_post_more_photos($1::bigint[], $2, $3)`, [postIds, viewer, report])).rows.map((r) => `${r.post_id}:${r.position}`);
        assert.deepEqual(await fn([shared.value.id, clubOnly.value.id], MIA), [`${shared.value.id}:2`, `${shared.value.id}:3`]);
        await admin.query(`INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [LINH, MIA]);
        assert.deepEqual(await fn([shared.value.id], MIA), [], "blocked by the author");
        assert.equal((await feed(db, MIA)).posts.some((p) => p.id === shared.value.id), false);
        assert.deepEqual(await fn([shared.value.id], MIA, true), [`${shared.value.id}:2`, `${shared.value.id}:3`], "a report about a post made before the block keeps its photos");
        await admin.query(`TRUNCATE user_blocks`);
        await admin.query(`INSERT INTO social_club_bans (club_id, player_id) VALUES ($1, $2)`, [club2, MIA]);
        assert.deepEqual(await fn([shared.value.id], MIA), [], "banned in the post's club");
        await admin.query(`TRUNCATE social_club_bans`);
        await admin.query(`UPDATE social_posts SET state = 'held' WHERE id = $1`, [shared.value.id]);
        assert.deepEqual(await fn([shared.value.id], MIA), [], "a held post");
      });

      test("deleting the post deletes every one of its photos, files first", async () => {
        await everyone();
        const pics = await photosOf(4);
        const made = await createPost(db, MIA, { clubId: 1, photoIds: pics.map((p) => p.id) });
        assert.ok(made.ok);
        assert.deepEqual(await deletePost(db, PETE, made.value.id), { ok: false, code: "not_found" }, "not his");
        const gone: string[] = [];
        assert.deepEqual(await deletePost(db, MIA, made.value.id, { deleteFiles: async (u) => void gone.push(...u) }), { ok: true, value: null });
        assert.deepEqual(gone.sort(), pics.map((p) => p.url).sort());
        assert.deepEqual(await rows(`SELECT id FROM player_photos WHERE id = ANY($1::int[])`, [pics.map((p) => p.id)]), []);
        assert.deepEqual(await rows(`SELECT * FROM social_post_photos`), []);
        // The store can't remove them: the post is removed all the same, every photo out of every read.
        const again = await photosOf(3);
        const second = await createPost(db, MIA, { clubId: 1, photoIds: again.map((p) => p.id) });
        assert.ok(second.ok);
        const error = console.error;
        console.error = () => {};
        try {
          assert.deepEqual(await deletePost(db, MIA, second.value.id, { deleteFiles: async () => Promise.reject(new Error("store down")) }), { ok: true, value: null });
        } finally {
          console.error = error;
        }
        assert.deepEqual(await rows(`SELECT bool_and(deleted_at IS NOT NULL) AS all_marked FROM player_photos WHERE id = ANY($1::int[])`, [again.map((p) => p.id)]), [{ all_marked: true }]);
        assert.deepEqual(await createPost(db, MIA, { clubId: 1, photoIds: [again[1].id] }), { ok: false, code: "photo_not_found" });
      });

      test("a report keeps every photo: the evidence copy names each, and the queue shows each", async () => {
        await everyone();
        const pics = await photosOf(3);
        const made = await createPost(db, MIA, { clubId: 1, body: "Look", photoIds: pics.map((p) => p.id) });
        assert.ok(made.ok);
        const serious = await fileReport(db, seal, { reporterId: PETE, targetType: "post", targetId: made.value.id, reason: "child_safety" });
        assert.ok(serious.ok, JSON.stringify(serious));
        const r = (await rows(`SELECT sealed FROM moderation_evidence WHERE report_id = $1`, [serious.value.id]))[0];
        assert.deepEqual(JSON.parse(seal.openEvidence(serious.value.id, String(r.sealed))).content, { body: "Look", photoUrl: pics[0].url, photoUrl2: pics[1].url, photoUrl3: pics[2].url });
        assert.deepEqual((await rows(`SELECT moderation_post_more_photo_urls($1) AS u`, [made.value.id]))[0].u, [pics[1].url, pics[2].url]);
        const unreported = await createPost(db, MIA, { clubId: 1, photoIds: (await photosOf(2)).map((p) => p.id) });
        assert.ok(unreported.ok);
        assert.equal((await rows(`SELECT moderation_post_more_photo_urls($1) AS u`, [unreported.value.id]))[0].u, null, "a post nobody reported gives nothing");
        const queue = await platformQueue(db, { viewerId: QUINN, platform: true }, { seal });
        const item = queue.find((i) => i.target.type === "post" && i.target.id === made.value.id);
        assert.ok(item);
        assert.deepEqual([item.target.photoUrl, item.target.morePhotoUrls], [pics[0].url, [pics[1].url, pics[2].url]]);
      });

      test("deleting an account deletes every photo of every post; a reported post's photos are kept as evidence; the export lists them", async () => {
        await everyone();
        const pics = await photosOf(3);
        const made = await createPost(db, MIA, { clubId: 1, body: "Mine", photoIds: pics.map((p) => p.id) });
        assert.ok(made.ok);
        const exported = await exportSocial(db, MIA);
        assert.deepEqual(exported.posts.map((p) => [p.photoUrl, p.morePhotoUrls]), [[pics[0].url, [pics[1].url, pics[2].url]]]);
        const gone: string[] = [];
        const done = await forgetSocial(db, MIA, { deleteFiles: async (u) => void gone.push(...u), listFiles: async () => [] });
        assert.equal(done.posts, 1);
        assert.equal(done.photos, 3);
        assert.deepEqual(gone.sort(), pics.map((p) => p.url).sort());
        assert.deepEqual(await rows(`SELECT id FROM player_photos WHERE player_id = $1 AND purpose = 'social'`, [MIA]), []);
        assert.deepEqual(await rows(`SELECT * FROM social_post_photos`), []);

        // Pete's post, reported for child safety: every one of its photos stays, file and row, marked as kept.
        const his = await photosOf(2, PETE);
        const post = await createPost(db, PETE, { clubId: 1, body: "His", photoIds: his.map((p) => p.id) });
        assert.ok(post.ok);
        const serious = await fileReport(db, seal, { reporterId: QUINN, targetType: "post", targetId: post.value.id, reason: "child_safety" });
        assert.ok(serious.ok);
        const removed: string[] = [];
        const kept = await forgetSocial(db, PETE, { deleteFiles: async (u) => void removed.push(...u), listFiles: async () => [] });
        assert.deepEqual(kept.retainedForEvidence, his.map((p) => p.id).sort((x, y) => x - y));
        assert.deepEqual(removed, []);
        assert.deepEqual(await rows(`SELECT count(*)::int AS n FROM player_photos WHERE id = ANY($1::int[]) AND deleted_at IS NOT NULL AND caption LIKE 'retained%'`, [his.map((p) => p.id)]), [{ n: 2 }]);
      });
    });
  }
});
