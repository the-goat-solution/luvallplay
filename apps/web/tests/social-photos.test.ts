// Social plan, Task 4 (the photo groundwork, lane H): migration 0025's
// `purpose` column, the Gallery's reads that must not see a post's photo
// (lib/photos-db.ts), and the account's own photo path for posts and
// listings (lib/social/photos.ts). Against a real Postgres, with two clubs,
// once as the database owner (TENANT_SCOPE=off) and once as the app's role
// for one club (TENANT_SCOPE=enforce). Made-up people only.
import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import pg from "pg";
import { migrate } from "../scripts/db/migrate.mjs";
import type { ModerationResult } from "../lib/photo-moderation.ts";
import { GALLERY_FOLDER, ownBlob, ownStoreHost } from "../lib/photos-service.ts";
import {
  SOCIAL_PHOTO_FOLDERS,
  SOCIAL_PHOTOS_PER_DAY,
  UNREGISTERED_GRACE_MS,
  deleteSocialPhotos,
  deleteUnregisteredPhotoFiles,
  postPhotoJoinSql,
  registerSocialPhoto,
  socialPhotoUploadAnswer,
  sweepUnregisteredPhotoFiles,
  sweepUnregisteredPhotoFilesNow,
  usablePostPhoto,
  type LockDb,
  type SocialPhotoPurpose,
} from "../lib/social/photos.ts";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `social_photos_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");
// The photo store this deployment is connected to, for the whole file: its
// token names the store, and the store's id is the host its files are read from.
const TOKEN = "vercel_blob_rw_OurStore1_notarealsecret";
const HOST = "ourstore1.public.blob.vercel-storage.com";
const STORE = `https://${HOST}`;
const OUR = { host: HOST };
process.env.PHOTO_BLOB_READ_WRITE_TOKEN = TOKEN;
delete process.env.PHOTO_STORE_ID;

test("our own store's host comes from the store's token or id; nothing connected gives none", () => {
  const env = { token: process.env.PHOTO_BLOB_READ_WRITE_TOKEN, id: process.env.PHOTO_STORE_ID };
  try {
    assert.equal(ownStoreHost(), HOST);
    delete process.env.PHOTO_BLOB_READ_WRITE_TOKEN;
    assert.equal(ownStoreHost(), null);
    process.env.PHOTO_STORE_ID = "store_AbC123xyz";
    assert.equal(ownStoreHost(), "abc123xyz.public.blob.vercel-storage.com");
    process.env.PHOTO_STORE_ID = "AbC123xyz";
    assert.equal(ownStoreHost(), "abc123xyz.public.blob.vercel-storage.com");
    for (const bad of ["store_", "store_a.evil.test/", "store_a b", "a_b"]) {
      process.env.PHOTO_STORE_ID = bad;
      assert.equal(ownStoreHost(), null, bad);
    }
    delete process.env.PHOTO_STORE_ID;
    for (const bad of ["vercel_blob_rw", "vercel_blob_rw__secret", "vercel_blob_rw_a.evil.test_secret", "nonsense"]) {
      process.env.PHOTO_BLOB_READ_WRITE_TOKEN = bad;
      assert.equal(ownStoreHost(), null, bad);
    }
  } finally {
    process.env.PHOTO_BLOB_READ_WRITE_TOKEN = env.token;
    if (env.id === undefined) delete process.env.PHOTO_STORE_ID;
    else process.env.PHOTO_STORE_ID = env.id;
  }
});

test("a file is the player's own only in our own store, in the folder it was uploaded for", () => {
  assert.equal(GALLERY_FOLDER, "photos");
  assert.deepEqual(SOCIAL_PHOTO_FOLDERS, { social: "social-photos", market: "market-photos" });
  // The Gallery's check (store launch, task 3.3): its own folder, and pinned
  // to our own store by default, like posts and listings. Another Vercel
  // public store's file in a "photos/<id>/" folder is not the player's own.
  assert.equal(ownBlob(`${STORE}/photos/3/a.jpg`, 3), true);
  assert.equal(ownBlob(`https://store.public.blob.vercel-storage.com/photos/3/a.jpg`, 3), false);
  assert.equal(ownBlob(`https://attacker-own-store.public.blob.vercel-storage.com/photos/3/a.jpg`, 3), false);
  assert.equal(ownBlob(`https://x.${HOST}/photos/3/a.jpg`, 3), false);
  assert.equal(ownBlob(`${STORE}/social-photos/3/a.jpg`, 3), false);
  assert.equal(ownBlob(`${STORE}/photos/3/../../social-photos/3/a.jpg`, 3), false);
  // Pinned (posts and listings): our store's exact host, nothing else.
  assert.equal(ownBlob(`${STORE}/social-photos/3/a.jpg`, 3, "social-photos", OUR), true);
  for (const [url, playerId, folder] of [
    [`https://attacker-own-store.public.blob.vercel-storage.com/social-photos/3/a.jpg`, 3, "social-photos"],
    [`https://x${HOST}/social-photos/3/a.jpg`, 3, "social-photos"],
    [`https://x.${HOST}/social-photos/3/a.jpg`, 3, "social-photos"],
    [`https://${HOST}.evil.test/social-photos/3/a.jpg`, 3, "social-photos"],
    [`https://${HOST}:8443/social-photos/3/a.jpg`, 3, "social-photos"],
    [`https://user@${HOST}/social-photos/3/a.jpg`, 3, "social-photos"],
    [`https://evil.test/social-photos/3/a.jpg?${HOST}`, 3, "social-photos"],
    [`http://${HOST}/social-photos/3/a.jpg`, 3, "social-photos"],
    [`${STORE}/photos/3/a.jpg`, 3, "social-photos"],
    [`${STORE}/market-photos/3/a.jpg`, 3, "social-photos"],
    [`${STORE}/social-photos/4/a.jpg`, 3, "social-photos"],
    [`${STORE}/social-photos/33/a.jpg`, 3, "social-photos"],
    [`${STORE}/social-photos/3/%2e%2e/4/a.jpg`, 3, "social-photos"],
    [`${STORE}/social-photos/3/a.jpg`, 3, "social-photos/3/.."],
    [`${STORE}/social-photos/3/a.jpg`, 3, ""],
    ["not a url", 3, "social-photos"],
  ] as const) {
    assert.equal(ownBlob(url, playerId, folder, OUR), false, `${url} for ${playerId} in ${folder}`);
  }
  // No store connected: a pinned check accepts nothing.
  assert.equal(ownBlob(`${STORE}/social-photos/3/a.jpg`, 3, "social-photos", { host: null }), false);
  assert.equal(ownBlob(`${STORE}/social-photos/3/a.jpg`, 3, "social-photos", { host: "" }), false);
});

test("a Gallery photo is registered only from our own store; with no store connected nothing is", async () => {
  const { registerPhoto } = await import("../lib/photos-service.ts");
  const who = { id: 3, email: "p3@e2e.test", firstName: "P", lastName: "Three" };
  const body = (host: string) => ({
    originalUrl: `https://${host}/photos/3/o.jpg`,
    displayUrl: `https://${host}/photos/3/d.jpg`,
    thumbUrl: `https://${host}/photos/3/t.jpg`,
    width: 10,
    height: 10,
    bytes: 100,
    caption: null,
    consent: true as const,
  });
  // Refused before anything is counted or stored (no database is reached).
  assert.deepEqual(await registerPhoto(who, body("attacker-own-store.public.blob.vercel-storage.com")), { status: 400, json: { error: "invalid" } });
  // One of the three files elsewhere is enough to refuse.
  assert.deepEqual(await registerPhoto(who, { ...body(HOST), thumbUrl: "https://attacker-own-store.public.blob.vercel-storage.com/photos/3/t.jpg" }), { status: 400, json: { error: "invalid" } });
  const token = process.env.PHOTO_BLOB_READ_WRITE_TOKEN;
  delete process.env.PHOTO_BLOB_READ_WRITE_TOKEN;
  try {
    assert.deepEqual(await registerPhoto(who, body(HOST)), { status: 400, json: { error: "invalid" } });
  } finally {
    process.env.PHOTO_BLOB_READ_WRITE_TOKEN = token;
  }
});

test("the Gallery's image check covers the display copy, the thumbnail and the original: the worst verdict wins", async () => {
  const { moderateEveryFile } = await import("../lib/photos-service.ts");
  type Verdict = Awaited<ReturnType<typeof moderateEveryFile>>;
  const fine: Verdict = { status: "approved", safesearch: { adult: "VERY_UNLIKELY" }, reason: "checked" };
  const unsure: Verdict = { status: "needs_review", safesearch: { racy: "POSSIBLE" }, reason: "checked" };
  const bad: Verdict = { status: "rejected", safesearch: { adult: "VERY_LIKELY" }, reason: "checked" };
  const run = async (verdicts: Record<string, Verdict>, urls = ["d", "t", "o"]) => {
    const asked: string[] = [];
    const result = await moderateEveryFile(urls, async (url) => (asked.push(url), verdicts[url]));
    return { result, asked };
  };
  assert.deepEqual(await run({ d: fine, t: fine, o: fine }), { result: fine, asked: ["d", "t", "o"] });
  // A harmless display copy no longer carries a different thumbnail or original past the check.
  assert.deepEqual((await run({ d: fine, t: bad, o: fine })).result, bad, "the thumbnail (the public grid) is checked");
  assert.deepEqual((await run({ d: fine, t: fine, o: bad })).result, bad, "the original (the download) is checked");
  assert.deepEqual((await run({ d: fine, t: unsure, o: fine })).result, unsure, "one unsure file holds the photo");
  assert.deepEqual((await run({ d: unsure, t: fine, o: bad })).result, bad);
  const failed: Verdict = { status: "needs_review", safesearch: null, reason: "error", detail: "image fetch 404" };
  assert.deepEqual((await run({ d: fine, t: fine, o: failed })).result, failed, "a file that can't be checked is never taken as fine");
  // With no check set up every file answers the same: asked once, held for an admin as before.
  const off: Verdict = { status: "needs_review", safesearch: null, reason: "not_configured" };
  assert.deepEqual(await run({ d: off, t: off, o: off }), { result: off, asked: ["d"] });
  assert.deepEqual((await run({ d: fine }, ["d", "d", "d"])).asked, ["d"], "one file named three times is checked once");
});

test("a Gallery caption goes through the same word filter as Social: cleaned, and refused on a reject or a hold", async () => {
  const { galleryCaption } = await import("../lib/photos-service.ts");
  assert.equal(galleryCaption("  Smash   of the\nnight "), "Smash of the night");
  assert.equal(galleryCaption(null), null);
  assert.equal(galleryCaption(undefined), null);
  assert.equal(galleryCaption("   "), null, "no caption is fine");
  assert.equal(galleryCaption("what a f4ggot"), false, "a word the filter rejects, however it is typed");
  assert.equal(galleryCaption("you slut"), false, "a word the filter would hold: a caption has no held state, so it is refused too");
  assert.equal(galleryCaption("x".repeat(141)), false);
});

test("a refused upload is answered with a fixed code, never the store library's own words", async (t) => {
  const { photoUploadAnswer } = await import("../lib/photos-service.ts");
  const logged = t.mock.method(console, "error", () => {});
  const request = new Request("https://club.test/api/profile/photos/upload", { method: "POST" });
  const ask = (pathname: string, refuse: () => Promise<string | null> = async () => null) =>
    photoUploadAnswer(request, 3, { type: "blob.generate-client-token", payload: { pathname, clientPayload: null, multipart: false } }, { folder: "photos", refuse });
  assert.deepEqual(await ask("photos/4/a.jpg"), { status: 400, json: { error: "wrong_folder" } });
  assert.deepEqual(await ask("photos/3/../4/a.jpg"), { status: 400, json: { error: "wrong_folder" } });
  assert.deepEqual(await ask("photos/3/a.jpg", async () => "Daily photo limit reached"), { status: 400, json: { error: "daily_limit" } });
  assert.equal(logged.mock.callCount(), 0, "our own refusals aren't errors");
  // Anything the library itself throws (here: a call it doesn't know) is `failed`; its words go to the log only.
  const odd = await photoUploadAnswer(request, 3, { type: "blob.not-a-real-event", payload: {} }, { folder: "photos", refuse: async () => null });
  assert.deepEqual(odd, { status: 400, json: { error: "failed" } });
  assert.equal(logged.mock.callCount(), 1);
  assert.equal((await ask("photos/3/a.jpg")).status, 200, "an upload into the person's own folder still gets its token");
});

test("a Gallery photo on another Vercel Blob host is logged with the two hosts only, so a wrong store host shows at once", async (t) => {
  const { registerPhoto } = await import("../lib/photos-service.ts");
  const warn = t.mock.method(console, "warn", () => {});
  const who = { id: 3, email: "p3@e2e.test", firstName: "Pia", lastName: "Three" };
  const other = "realstore9.public.blob.vercel-storage.com";
  const file = (host: string, name: string) => `https://${host}/photos/3/${name}-Xy12.jpg`;
  const body = (host: string) => ({
    originalUrl: file(host, "o"),
    displayUrl: file(host, "d"),
    thumbUrl: file(host, "t"),
    width: 10,
    height: 10,
    bytes: 100,
    caption: "Pia's smash",
    consent: true as const,
  });

  // A Vercel Blob host that isn't the one we derived: refused as before, and one warning.
  assert.deepEqual(await registerPhoto(who, body(other)), { status: 400, json: { error: "invalid" } });
  assert.equal(warn.mock.callCount(), 1, "one warning per refused photo, not one per file");
  const logged = warn.mock.calls[0].arguments.map(String).join(" ");
  assert.ok(logged.includes(other), "names the file's host");
  assert.ok(logged.includes(HOST), "names our store's host");
  for (const leak of ["/photos/", "Xy12", ".jpg", TOKEN, "notarealsecret", who.email, who.firstName, "Three", "smash"]) {
    assert.ok(!logged.includes(leak), `the warning holds no ${leak}`);
  }

  // A host that isn't Vercel Blob at all says nothing about our host: no warning.
  assert.deepEqual(await registerPhoto(who, body("evil.test")), { status: 400, json: { error: "invalid" } });
  // Our own host in the wrong folder: refused for the folder, not the host: no warning.
  assert.deepEqual(await registerPhoto(who, { ...body(HOST), thumbUrl: `https://${HOST}/photos/4/t.jpg` }), { status: 400, json: { error: "invalid" } });
  assert.equal(warn.mock.callCount(), 1);

  // No store connected: the warning says so, still with no path or token.
  const token = process.env.PHOTO_BLOB_READ_WRITE_TOKEN;
  delete process.env.PHOTO_BLOB_READ_WRITE_TOKEN;
  try {
    assert.deepEqual(await registerPhoto(who, body(other)), { status: 400, json: { error: "invalid" } });
  } finally {
    process.env.PHOTO_BLOB_READ_WRITE_TOKEN = token;
  }
  assert.equal(warn.mock.callCount(), 2);
  const unset = warn.mock.calls[1].arguments.map(String).join(" ");
  assert.ok(unset.includes(other) && unset.includes("none"), unset);
  assert.ok(!unset.includes("/photos/") && !unset.includes(TOKEN));
});

test("Admin → Photos: changing a photo's status needs a fresh sign-in code and writes an audit row with the id and status only", () => {
  const code = fs.readFileSync(new URL("../app/admin/(console)/photos/page.tsx", import.meta.url), "utf8").replace(/^\s*\/\/.*$/gm, "");
  const action = code.slice(code.indexOf("async function setStatus("), code.indexOf("async function feature("));
  const stepUp = action.indexOf(`await requireFreshAdminActor("/admin/photos", "photos.status", \`photo:\${photoId}\`)`);
  assert.ok(stepUp > 0 && stepUp < action.indexOf("adminSetPhotoStatus("), "the fresh code is asked for before anything changes");
  assert.doesNotMatch(action.slice(0, stepUp), /await /, "and before anything else is awaited");
  assert.ok(action.includes(`recordAdminAction(ctx, { action: "photos.status", target: \`photo:\${photoId}\`, outcome: "ok", meta: { id: photoId, status: to } })`));
  assert.match(action, /outcome: "refused"/, "a photo that isn't this club's is refused and recorded");
  assert.doesNotMatch(action, /getPhotoById/, "what it is for comes from the update itself, scoped to the club");
});

test("the feed's photo join takes two table aliases and nothing else", () => {
  const join = postPhotoJoinSql("p", "ph");
  assert.match(join, /^LEFT JOIN player_photos ph ON ph\.id = p\.photo_id AND ph\.player_id = p\.author_id AND ph\.tenant_id = p\.club_id /);
  for (const part of ["ph.purpose = 'social'", "ph.status = 'approved'", "ph.deleted_at IS NULL"]) assert.ok(join.includes(part), part);
  for (const [post, photo] of [["p", "p"], ["p; DROP TABLE players", "ph"], ["p", "ph ON true --"], ["", "ph"], ["p", ""], ["p.x", "ph"], ["P", "ph"]]) {
    assert.throws(() => postPhotoJoinSql(post, photo), /not a table alias|must differ/, `${post} / ${photo}`);
  }
});

describe("photos for posts and listings", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const env = { ...process.env };
  let admin: pg.Client;
  let database: typeof import("../lib/database.ts");
  let photosDb: typeof import("../lib/photos-db.ts");
  let club2 = 0;
  // Seed accounts in Three Wolves (club 1): 3 Mia, 4 Pete, 7 Sione (also joins club 2).
  const MIA = 3;
  const PETE = 4;
  const SIONE = 7;
  // Hanoi Smash (club 2) only.
  let LINH = 0;
  const rows = async (text: string, params: unknown[] = []) => (await admin.query(text, params)).rows;
  let n = 0;
  /** What a device sends after uploading a photo's one file into the player's own folder. */
  const files = (playerId: number, purpose: SocialPhotoPurpose, clubId = 1) => ({
    clubId,
    purpose,
    url: `${STORE}/${SOCIAL_PHOTO_FOLDERS[purpose]}/${playerId}/${++n}-display.jpg`,
    width: 1200,
    height: 800,
    bytes: 345_678,
  });
  const says = (status: ModerationResult["status"]) => ({
    moderate: async (): Promise<ModerationResult> => ({ status, safesearch: { adult: "UNLIKELY" }, reason: "checked" }),
  });
  /** A photo written straight to the table, as the owner. */
  async function photo(playerId: number, purpose: string, status = "approved", o: { clubId?: number; deleted?: boolean; age?: string } = {}) {
    const base = `${STORE}/${purpose === "gallery" ? "photos" : SOCIAL_PHOTO_FOLDERS[purpose as SocialPhotoPurpose]}/${playerId}/${++n}`;
    // A Gallery photo has three files; a post's or a listing's has one, in all three columns.
    const urls = purpose === "gallery" ? [`${base}-o.jpg`, `${base}-d.jpg`, `${base}-t.jpg`] : Array(3).fill(`${base}-d.jpg`);
    const r = await rows(
      `INSERT INTO player_photos (tenant_id, player_id, purpose, status, original_url, display_url, thumb_url, width, height, bytes, consent_at, deleted_at, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 1200, 800, 1000, CASE WHEN $3 = 'gallery' THEN now() END, CASE WHEN $8 THEN now() END, now() - $9::interval) RETURNING id`,
      [o.clubId ?? 1, playerId, purpose, status, ...urls, o.deleted ?? false, o.age ?? "0"],
    );
    return Number(r[0].id);
  }
  const post = async (authorId: number, clubId: number, photoId: number) =>
    Number((await rows(`INSERT INTO social_posts (author_id, club_id, kind, body, photo_id) VALUES ($1, $2, 'photo', 'Net play', $3) RETURNING id`, [authorId, clubId, photoId]))[0].id);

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
    LINH = Number((await admin.query(`INSERT INTO players (email, first_name, last_name) VALUES ('linh@hanoi.test', 'Linh', 'Nguyen') RETURNING id`)).rows[0].id);
    await admin.query(`INSERT INTO club_members (tenant_id, user_id, role, status) VALUES ($1, $2, 'member', 'active'), ($1, $3, 'member', 'active')`, [club2, LINH, SIONE]);
    process.env.POSTGRES_URL = urlFor(NAME);
    process.env.DATABASE_DRIVER = "postgres";
    process.env.TENANT_SLUG = "three-wolves";
    delete process.env.TENANT_SCOPE;
    delete process.env.APP_DATABASE_URL;
    database = await import("../lib/database.ts");
    photosDb = await import("../lib/photos-db.ts");
  });
  after(async () => {
    await database?.closeDatabase();
    process.env = env;
    await admin?.end();
    const root = new pg.Client({ connectionString: urlFor("postgres") });
    await root.connect();
    await root.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await root.end();
  });

  test("0025: every photo so far is a Gallery photo; the purpose is one of three; only a Gallery photo needs the Gallery's consent", async () => {
    assert.deepEqual(await rows(`SELECT purpose, count(*)::int AS n FROM player_photos GROUP BY 1`), [{ purpose: "gallery", n: 10 }]);
    const column = (await rows(`SELECT column_default, is_nullable FROM information_schema.columns WHERE table_name = 'player_photos' AND column_name = 'purpose'`))[0];
    assert.deepEqual(column, { column_default: "'gallery'::text", is_nullable: "NO" });
    const insert = (purpose: string, consent: string) =>
      admin.query(`INSERT INTO player_photos (player_id, purpose, original_url, display_url, thumb_url, consent_at) VALUES ($1, $2, 'o', 'd-' || $2, 't', ${consent}) RETURNING id`, [MIA, purpose]);
    await assert.rejects(insert("avatar", "now()"), /player_photos_purpose_check/);
    await assert.rejects(insert("gallery", "NULL"), /player_photos_gallery_consent_check/);
    const made = [(await insert("social", "NULL")).rows[0].id, (await insert("market", "NULL")).rows[0].id];
    await admin.query(`DELETE FROM player_photos WHERE id = ANY($1::int[])`, [made]);
    // Still one club's table, behind the club's row-level security.
    const table = (await rows(`SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE relname = 'player_photos'`))[0];
    assert.deepEqual(table, { relrowsecurity: true, relforcerowsecurity: true });
    assert.deepEqual(await rows(`SELECT policyname FROM pg_policies WHERE tablename = 'player_photos'`), [{ policyname: "tenant_isolation" }]);
  });

  test("0025: a photo's purpose never changes; one file is one photo for posts and listings; one photo is in at most one post", async () => {
    try {
      // Not even the owner can move a photo between the Gallery and a post.
      for (const [id, to] of [[1, "social"], [1, "market"]] as const) await assert.rejects(admin.query(`UPDATE player_photos SET purpose = $2 WHERE id = $1`, [id, to]), /purpose cannot be changed/);
      const social = await photo(MIA, "social");
      for (const to of ["gallery", "market"]) await assert.rejects(admin.query(`UPDATE player_photos SET purpose = $2, consent_at = now() WHERE id = $1`, [social, to]), /purpose cannot be changed/);
      // Writing the same purpose again, or anything else, is not a change.
      await admin.query(`UPDATE player_photos SET purpose = 'social', status = 'hidden' WHERE id = $1`, [social]);
      await admin.query(`UPDATE player_photos SET purpose = purpose, featured = featured`);

      // The same file again: refused for a post or a listing, whoever asks and whatever it is for.
      const url = (await rows(`SELECT display_url FROM player_photos WHERE id = $1`, [social]))[0].display_url;
      const again = (playerId: number, purpose: string) =>
        admin.query(`INSERT INTO player_photos (player_id, purpose, original_url, display_url, thumb_url, consent_at) VALUES ($1, $2, $3, $3, $3, CASE WHEN $2 = 'gallery' THEN now() END)`, [playerId, purpose, url]);
      await assert.rejects(again(MIA, "social"), /player_photos_file_key/);
      await assert.rejects(again(PETE, "market"), /player_photos_file_key/);
      // The Gallery's rows are outside the rule, as they always were.
      await again(MIA, "gallery");
      await again(MIA, "gallery");

      const first = await post(MIA, 1, social);
      await assert.rejects(post(MIA, 1, social), /social_posts_photo_id_key/);
      await assert.rejects(post(PETE, 1, social), /social_posts_photo_id_key/);
      await admin.query(`INSERT INTO social_posts (author_id, club_id, kind, body) VALUES ($1, 1, 'text', 'No photo'), ($1, 1, 'text', 'No photo either')`, [MIA]);
      await admin.query(`DELETE FROM social_posts WHERE id = $1`, [first]);
      await post(MIA, 1, social);
      assert.deepEqual(await rows(`SELECT indexname FROM pg_indexes WHERE tablename = 'social_posts' AND indexname LIKE '%photo%'`), [{ indexname: "social_posts_photo_id_key" }]);
    } finally {
      await admin.query(`TRUNCATE social_post_photos, social_tags, social_kudos, social_comments, social_posts`);
      await admin.query(`DELETE FROM player_photos WHERE id > 10`);
    }
  });

  for (const mode of ["off", "enforce"] as const) {
    describe(`TENANT_SCOPE=${mode}`, () => {
      let db: LockDb;

      before(async () => {
        await database.closeDatabase();
        process.env.TENANT_SCOPE = mode;
        db = { query: (text, params) => database.sql.query(text, params), connect: () => database.sql.connect() } as LockDb;
      });
      beforeEach(async () => {
        await admin.query(`TRUNCATE social_post_photos, social_tags, social_kudos, social_comments, social_posts`);
        // The fixture's ten Gallery photos stay (ids 1 to 10); everything a test added goes.
        await admin.query(`DELETE FROM player_photos WHERE id > 10`);
        await admin.query(`UPDATE club_members SET status = 'active'`);
        // The upload tokens handed out (and every other counter): each test starts with none.
        await admin.query(`DELETE FROM rate_limits`);
      });

      test("the connection is what the mode says", async () => {
        const who = (await db.query(`SELECT current_user AS role, current_setting('app.tenant_id', true) AS club`)).rows[0];
        if (mode === "enforce") assert.deepEqual(who, { role: "luvallplay_app", club: "1" });
        else assert.notEqual(who.role, "luvallplay_app");
      });

      test("a photo for a post or a listing never shows in the Gallery, My photos, or the Gallery's daily count", async () => {
        const gallery = async () => ({
          pool: (await photosDb.listGalleryPhotos()).map((p) => p.id).sort((a, b) => a - b),
          mine: (await photosDb.listPhotosForPlayer(MIA)).map((p) => p.id).sort((a, b) => a - b),
          today: await photosDb.countPhotosToday(MIA),
        });
        const before = await gallery();
        assert.ok(before.pool.length > 0 && before.mine.length > 0, "the fixture has Gallery photos");
        const social = await registerSocialPhoto(db, MIA, files(MIA, "social"), says("approved"));
        const market = await registerSocialPhoto(db, MIA, files(MIA, "market"), says("approved"));
        assert.ok(social.ok && market.ok);
        assert.deepEqual(await gallery(), before, "nothing about the Gallery moved");
        // The same photo as a Gallery photo would have: the filter is the purpose, nothing else.
        const shared = await photo(MIA, "gallery");
        const now = await gallery();
        assert.deepEqual([now.pool.includes(shared), now.mine.includes(shared), now.today], [true, true, before.today + 1]);
        assert.ok(!now.pool.includes(social.value.id) && !now.mine.includes(social.value.id) && !now.pool.includes(market.value.id));
        // A player's own Gallery delete and "featured" don't reach a post's photo.
        assert.equal(await photosDb.deletePlayerPhoto(MIA, social.value.id), null);
        await photosDb.adminSetFeatured(social.value.id, true);
        assert.deepEqual(await rows(`SELECT featured, deleted_at FROM player_photos WHERE id = $1`, [social.value.id]), [{ featured: false, deleted_at: null }]);
        assert.equal((await photosDb.deletePlayerPhoto(MIA, shared))?.id, shared, "a Gallery photo is deleted as before");
      });

      test("the admin's review sees a held photo whatever it is for, and approving it makes it usable", async () => {
        const waiting = await photosDb.countPhotosNeedingReview();
        const held = await registerSocialPhoto(db, MIA, files(MIA, "social"), says("needs_review"));
        assert.deepEqual(held.ok && held.value.status, "needs_review");
        const id = held.ok ? held.value.id : 0;
        assert.equal(await photosDb.countPhotosNeedingReview(), waiting + 1);
        const listed = (await photosDb.listPhotosForAdmin("review")).find((p) => p.id === id);
        assert.deepEqual([listed?.purpose, listed?.status], ["social", "needs_review"]);
        assert.equal((await photosDb.listPhotosForAdmin("review")).find((p) => p.id === 2)?.purpose, "gallery");
        assert.equal((await usablePostPhoto(db, MIA, id))?.status, "needs_review");
        await photosDb.adminSetPhotoStatus(id, "approved");
        assert.equal((await usablePostPhoto(db, MIA, id))?.status, "approved");
        assert.ok(!(await photosDb.listGalleryPhotos()).some((p) => p.id === id), "approved, and still not in the Gallery");
        assert.equal((await photosDb.getPhotoById(id))?.purpose, "social");
      });

      test("approving a post's photo makes the post held for it visible; a post held for its words, a rejected or hidden photo, another club's and other posts stay as they were", async () => {
        const held = async (authorId: number, clubId: number, status: string, body: string | null, state = "held") => {
          const ph = await photo(authorId, "social", status, { clubId });
          const id = Number((await rows(`INSERT INTO social_posts (author_id, club_id, kind, body, photo_id, state) VALUES ($1, $2, 'photo', $3, $4, $5) RETURNING id`, [authorId, clubId, body, ph, state]))[0].id);
          return { ph, id };
        };
        const state = async (id: number) => (await rows(`SELECT state FROM social_posts WHERE id = $1`, [id]))[0].state;
        const plain = await held(MIA, 1, "needs_review", "Net play");
        const noWords = await held(MIA, 1, "needs_review", null);
        const textHeld = await held(PETE, 1, "needs_review", "Pay me in bitcoin");
        const rejected = await held(PETE, 1, "needs_review", "Net play");
        const hiddenOne = await held(PETE, 1, "needs_review", "Net play");
        const moderated = await held(MIA, 1, "needs_review", "Net play", "hidden");
        const untouched = await held(MIA, 1, "needs_review", "Net play");
        const abroad = await held(SIONE, club2, "needs_review", "Xin chào");

        assert.deepEqual(await photosDb.adminSetPhotoStatus(plain.ph, "approved"), { purpose: "social" });
        assert.deepEqual(await photosDb.adminSetPhotoStatus(noWords.ph, "approved"), { purpose: "social" });
        assert.deepEqual(await photosDb.adminSetPhotoStatus(textHeld.ph, "approved"), { purpose: "social" });
        await photosDb.adminSetPhotoStatus(rejected.ph, "rejected");
        await photosDb.adminSetPhotoStatus(hiddenOne.ph, "hidden");
        await photosDb.adminSetPhotoStatus(moderated.ph, "approved");
        assert.equal(await photosDb.adminSetPhotoStatus(abroad.ph, "approved"), null, "another club's photo is not this club's to approve");

        assert.deepEqual(
          await Promise.all([plain, noWords, textHeld, rejected, hiddenOne, moderated, untouched, abroad].map((p) => state(p.id))),
          ["visible", "visible", "held", "held", "held", "hidden", "held", "held"],
        );
        assert.equal((await rows(`SELECT status FROM player_photos WHERE id = $1`, [abroad.ph]))[0].status, "needs_review");
        // Approving the same photo again changes nothing more.
        await photosDb.adminSetPhotoStatus(plain.ph, "approved");
        assert.equal(await state(plain.id), "visible");
      });

      test("Admin → Photos is the deployment's club's: another club's photo is neither listed, counted, changed nor featured", async () => {
        const abroad = await photo(SIONE, "social", "needs_review", { clubId: club2 });
        const abroadGallery = await photo(SIONE, "gallery", "approved", { clubId: club2 });
        const here = await photo(MIA, "social", "needs_review");
        const waiting = await photosDb.countPhotosNeedingReview();
        assert.equal(waiting, Number((await rows(`SELECT count(*)::int AS n FROM player_photos WHERE tenant_id = 1 AND status IN ('needs_review', 'pending') AND deleted_at IS NULL`))[0].n));
        const listed = (await photosDb.listPhotosForAdmin("review")).map((p) => p.id);
        assert.ok(listed.includes(here) && !listed.includes(abroad), "only this club's");
        assert.ok(!(await photosDb.listPhotosForAdmin("approved")).some((p) => p.id === abroadGallery));
        // Changing one: this club's answers with what it is for; another club's (or none) answers null and nothing changes.
        assert.deepEqual(await photosDb.adminSetPhotoStatus(here, "approved"), { purpose: "social" });
        assert.equal(await photosDb.adminSetPhotoStatus(abroad, "approved"), null);
        assert.equal(await photosDb.adminSetPhotoStatus(987654, "approved"), null);
        await photosDb.adminSetFeatured(abroadGallery, true);
        assert.deepEqual(await rows(`SELECT id, status, featured FROM player_photos WHERE id = ANY($1::int[]) ORDER BY id`, [[abroad, abroadGallery]]), [
          { id: abroad, status: "needs_review", featured: false },
          { id: abroadGallery, status: "approved", featured: false },
        ]);
      });

      test("registering: one file, in our own store and the purpose's own folder; the check reads that file and its answer is the status; no Gallery consent is stored", async () => {
        const seen: string[][] = [];
        const check = (status: ModerationResult["status"]) => ({
          moderate: async (...urls: string[]): Promise<ModerationResult> => {
            seen.push(urls);
            return { status, safesearch: { adult: "UNLIKELY" }, reason: "checked" };
          },
        });
        const sent = [files(MIA, "social"), files(MIA, "market"), files(MIA, "social")];
        const approved = await registerSocialPhoto(db, MIA, sent[0], check("approved"));
        const held = await registerSocialPhoto(db, MIA, sent[1], check("needs_review"));
        const blocked = await registerSocialPhoto(db, MIA, sent[2], check("rejected"));
        assert.deepEqual([approved, held, blocked].map((r) => r.ok && r.value.status), ["approved", "needs_review", "rejected"]);
        // The check was given the one file that is stored, and nothing else.
        assert.deepEqual(seen, sent.map((f) => [f.url]));
        const stored = await rows(`SELECT purpose, status, tenant_id, consent_at, safesearch, featured, original_url, display_url, thumb_url FROM player_photos WHERE id > 10 ORDER BY id`);
        assert.deepEqual(stored.map((r) => [r.purpose, r.status, r.tenant_id, r.consent_at, r.featured]), [
          ["social", "approved", 1, null, false],
          ["market", "needs_review", 1, null, false],
          ["social", "rejected", 1, null, false],
        ]);
        // Every column a page could show holds the file that was checked.
        for (const [i, r] of stored.entries()) assert.deepEqual([r.original_url, r.display_url, r.thumb_url], Array(3).fill(sent[i].url));
        assert.deepEqual(stored[0].safesearch, { adult: "UNLIKELY" });
        // A check that breaks, or can't say, holds the photo. It never approves by failing.
        const broken = await registerSocialPhoto(db, MIA, files(MIA, "social"), { moderate: async () => Promise.reject(new Error("vision is down")) });
        const odd = await registerSocialPhoto(db, MIA, files(MIA, "social"), says("pending"));
        assert.deepEqual([broken, odd].map((r) => r.ok && r.value.status), ["needs_review", "needs_review"]);

        const count = async () => Number((await rows(`SELECT count(*)::int AS n FROM player_photos WHERE id > 10`))[0].n);
        const had = await count();
        // The same file a second time, by anyone, for anything: refused, and the check isn't asked.
        seen.length = 0;
        assert.deepEqual(await registerSocialPhoto(db, MIA, { ...sent[0] }, check("approved")), { ok: false, code: "duplicate" });
        assert.deepEqual(seen, []);

        const good = files(MIA, "social");
        for (const bad of [
          // Somebody else's store: its owner could swap the file after the check.
          { ...good, url: good.url.replace(HOST, "attacker-own-store.public.blob.vercel-storage.com") },
          { ...good, url: good.url.replace(HOST, `x.${HOST}`) },
          { ...good, url: good.url.replace("https://", "http://") },
          { ...good, url: good.url.replace("/social-photos/", "/photos/") },
          { ...good, url: good.url.replace("/social-photos/", "/market-photos/") },
          { ...good, url: good.url.replace(`/${MIA}/`, `/${PETE}/`) },
          { ...good, url: "https://evil.test/social-photos/3/x.jpg" },
          { ...good, url: undefined },
          { ...good, url: `${good.url}${"x".repeat(500)}` },
          { ...good, purpose: "gallery" },
          { ...good, purpose: undefined },
          { ...good, clubId: "1" },
          { ...good, clubId: 0 },
          { ...good, bytes: -1 },
          { ...good, width: 0 },
          { ...files(MIA, "market"), purpose: "social" },
        ]) {
          assert.deepEqual(await registerSocialPhoto(db, MIA, bad as never, says("approved")), { ok: false, code: "invalid" }, JSON.stringify(bad));
        }
        assert.deepEqual(await registerSocialPhoto(db, 0, good, says("approved")), { ok: false, code: "invalid" });
        // No store connected, so no host to hold a file to: nothing is accepted.
        delete process.env.PHOTO_BLOB_READ_WRITE_TOKEN;
        try {
          assert.deepEqual(await registerSocialPhoto(db, MIA, good, says("approved")), { ok: false, code: "invalid" });
        } finally {
          process.env.PHOTO_BLOB_READ_WRITE_TOKEN = TOKEN;
        }
        assert.equal(await count(), had, "nothing was stored for any of them");
      });

      test("registering answers with what the row ended as: an admin who blocked it during the check is not overruled", async () => {
        const during = (change: string, says: ModerationResult["status"]) => ({
          moderate: async (url: string): Promise<ModerationResult> => {
            await admin.query(`${change} WHERE display_url = $1`, [url]);
            return { status: says, safesearch: null, reason: "checked" };
          },
        });
        const blocked = await registerSocialPhoto(db, MIA, files(MIA, "social"), during(`UPDATE player_photos SET status = 'rejected'`, "approved"));
        assert.deepEqual(blocked.ok && blocked.value.status, "rejected");
        const hidden = await registerSocialPhoto(db, MIA, files(MIA, "social"), during(`UPDATE player_photos SET status = 'hidden'`, "approved"));
        assert.deepEqual(hidden.ok && hidden.value.status, "rejected", "hidden is not usable: told as blocked");
        const allowed = await registerSocialPhoto(db, MIA, files(MIA, "social"), during(`UPDATE player_photos SET status = 'approved'`, "needs_review"));
        assert.deepEqual(allowed.ok && allowed.value.status, "approved");
        assert.deepEqual((await rows(`SELECT status FROM player_photos WHERE id > 10 ORDER BY id`)).map((r) => r.status), ["rejected", "hidden", "approved"]);
        assert.equal(await usablePostPhoto(db, MIA, blocked.ok ? blocked.value.id : 0), null);
        assert.equal(await usablePostPhoto(db, MIA, hidden.ok ? hidden.value.id : 0), null);
        // Removed during the check (the account was deleted): there is no photo to answer with.
        assert.deepEqual(await registerSocialPhoto(db, MIA, files(MIA, "social"), during(`DELETE FROM player_photos`, "approved")), { ok: false, code: "invalid" });
      });

      test("registering needs an active membership of that club", async () => {
        // Linh is in Hanoi Smash only; Pete in Three Wolves only.
        assert.deepEqual(await registerSocialPhoto(db, LINH, files(LINH, "social", 1), says("approved")), { ok: false, code: "not_member" });
        assert.deepEqual(await registerSocialPhoto(db, PETE, files(PETE, "social", club2), says("approved")), { ok: false, code: "not_member" });
        assert.deepEqual(await registerSocialPhoto(db, PETE, files(PETE, "market", 999_999), says("approved")), { ok: false, code: "not_member" });
        await admin.query(`UPDATE club_members SET status = 'disabled' WHERE tenant_id = 1 AND user_id = $1`, [PETE]);
        assert.deepEqual(await registerSocialPhoto(db, PETE, files(PETE, "social"), says("approved")), { ok: false, code: "not_member" }, "a membership that was switched off");
        assert.deepEqual(await rows(`SELECT 1 FROM player_photos WHERE id > 10`), []);

        // Sione is in both clubs. The photo is filed under the club it was uploaded for.
        const own = await registerSocialPhoto(db, SIONE, files(SIONE, "social", 1), says("approved"));
        assert.equal(own.ok, true);
        const other = await registerSocialPhoto(db, SIONE, files(SIONE, "social", club2), says("approved"));
        if (mode === "enforce") {
          // This connection is club 1's: it can't see the membership in club 2, nor write a row there.
          assert.deepEqual(other, { ok: false, code: "not_member" });
        } else {
          assert.equal(other.ok, true);
          assert.deepEqual((await rows(`SELECT tenant_id FROM player_photos WHERE id = $1`, [other.ok && other.value.id]))[0], { tenant_id: club2 });
          assert.equal((await usablePostPhoto(db, SIONE, other.ok ? other.value.id : 0))?.clubId, club2);
        }
      });

      test("usablePostPhoto: the author's own post photo, approved or held; anything else is null", async () => {
        const mine = await photo(MIA, "social", "approved");
        assert.deepEqual(await usablePostPhoto(db, MIA, mine), {
          id: mine,
          status: "approved",
          clubId: 1,
          url: (await rows(`SELECT display_url FROM player_photos WHERE id = $1`, [mine]))[0].display_url,
          width: 1200,
          height: 800,
        });
        // Already in a post (even one since removed from view): not for a second one.
        const used = await photo(MIA, "social", "approved");
        const usedIn = await post(MIA, 1, used);
        assert.equal(await usablePostPhoto(db, MIA, used), null, "in a post already");
        await admin.query(`UPDATE social_posts SET state = 'removed' WHERE id = $1`, [usedIn]);
        assert.equal(await usablePostPhoto(db, MIA, used), null);
        await admin.query(`DELETE FROM social_posts WHERE id = $1`, [usedIn]);
        assert.equal((await usablePostPhoto(db, MIA, used))?.id, used);
        assert.equal((await usablePostPhoto(db, MIA, await photo(MIA, "social", "needs_review")))?.status, "needs_review");
        assert.equal(await usablePostPhoto(db, PETE, mine), null, "someone else's photo");
        assert.equal(await usablePostPhoto(db, MIA, await photo(MIA, "gallery", "approved")), null, "a Gallery photo");
        assert.equal(await usablePostPhoto(db, MIA, 2), null, "one of the fixture's Gallery photos");
        assert.equal(await usablePostPhoto(db, MIA, await photo(MIA, "market", "approved")), null, "a listing's photo");
        assert.equal(await usablePostPhoto(db, MIA, await photo(MIA, "social", "approved", { deleted: true })), null, "deleted");
        for (const status of ["rejected", "hidden", "pending"]) assert.equal(await usablePostPhoto(db, MIA, await photo(MIA, "social", status)), null, status);
        for (const bad of [0, -1, 1.5, 2 ** 31, Number.NaN, "7", `${mine}`, null, undefined, { valueOf: () => mine }]) assert.equal(await usablePostPhoto(db, MIA, bad), null, String(bad));
        assert.equal(await usablePostPhoto(db, Number.NaN, mine), null);
        // Another club's photo: there for the owner's connection, out of sight for club 1's.
        const abroad = await photo(SIONE, "social", "approved", { clubId: club2 });
        assert.equal((await usablePostPhoto(db, SIONE, abroad))?.clubId ?? null, mode === "enforce" ? null : club2);
      });

      test("the feed's join checks the photo again on every read", async () => {
        const read = async (postId: number) =>
          (await db.query(`SELECT p.id, ph.display_url FROM social_posts p ${postPhotoJoinSql("p", "ph")} WHERE p.id = $1`, [postId])).rows[0];
        const photoId = await photo(MIA, "social", "approved");
        const postId = await post(MIA, 1, photoId);
        assert.match(String((await read(postId)).display_url), /\/social-photos\/3\//);
        for (const [change, undo] of [
          [`status = 'hidden'`, `status = 'approved'`],
          [`status = 'rejected'`, `status = 'approved'`],
          [`status = 'needs_review'`, `status = 'approved'`],
          [`deleted_at = now()`, `deleted_at = NULL`],
          [`player_id = ${PETE}`, `player_id = ${MIA}`],
        ]) {
          await admin.query(`UPDATE player_photos SET ${change} WHERE id = $1`, [photoId]);
          assert.deepEqual(await read(postId), { id: String(postId), display_url: null }, `after ${change}: the post is still there, without the photo`);
          await admin.query(`UPDATE player_photos SET ${undo} WHERE id = $1`, [photoId]);
        }
        assert.ok((await read(postId)).display_url, "and back when the photo is approved again");
        // The join is to the checked file's column and to nothing a request could name.
        assert.match(String((await read(postId)).display_url), /-d\.jpg$/);
        // A photo filed under another club than the post's doesn't show.
        const elsewhere = await post(SIONE, 1, await photo(SIONE, "social", "approved", { clubId: club2 }));
        assert.equal((await read(elsewhere)).display_url, null);
      });

      test(`at most ${SOCIAL_PHOTOS_PER_DAY} a day for each purpose, however many arrive at once, and apart from the Gallery's count`, async () => {
        for (let i = 0; i < SOCIAL_PHOTOS_PER_DAY - 3; i++) await photo(MIA, "social", i % 2 ? "approved" : "rejected", { deleted: i % 5 === 0 });
        // Yesterday's, a listing's, the Gallery's and another person's don't count.
        await photo(MIA, "social", "approved", { age: "25 hours" });
        await photo(MIA, "market");
        await photo(PETE, "social");
        for (let i = 0; i < 5; i++) await photo(MIA, "gallery");
        const galleryToday = await photosDb.countPhotosToday(MIA);
        const answers = await Promise.all(Array.from({ length: 8 }, () => registerSocialPhoto(db, MIA, files(MIA, "social"), says("approved"))));
        assert.equal(answers.filter((a) => a.ok).length, 3);
        assert.deepEqual(answers.filter((a) => !a.ok).map((a) => !a.ok && a.code), Array(5).fill("rate_limited"));
        const today = `SELECT count(*)::int AS n FROM player_photos WHERE player_id = $1 AND purpose = $2 AND created_at > now() - interval '24 hours'`;
        assert.equal((await rows(today, [MIA, "social"]))[0].n, SOCIAL_PHOTOS_PER_DAY);
        assert.deepEqual(await registerSocialPhoto(db, MIA, files(MIA, "social"), says("approved")), { ok: false, code: "rate_limited" });
        // The other purpose and the Gallery have their own room.
        assert.equal((await registerSocialPhoto(db, MIA, files(MIA, "market"), says("approved"))).ok, true);
        assert.equal(await photosDb.countPhotosToday(MIA), galleryToday);
        assert.equal((await registerSocialPhoto(db, PETE, files(PETE, "social"), says("approved"))).ok, true);
      });

      test("the upload answer: only a member, only into the purpose's own folder, not past the day's cap", async () => {
        const request = new Request("https://club.test/api/upload", { method: "POST" });
        const ask = (playerId: number, purpose: string, pathname: string, clubId = 1) =>
          socialPhotoUploadAnswer(db, request, playerId, { clubId, purpose: purpose as SocialPhotoPurpose }, { type: "blob.generate-client-token", payload: { pathname, callbackUrl: "", clientPayload: null, multipart: false } });
        assert.deepEqual(await ask(LINH, "social", `social-photos/${LINH}/a.jpg`), { status: 403, json: { error: "not_member" } });
        assert.deepEqual(await ask(MIA, "gallery", `photos/${MIA}/a.jpg`), { status: 400, json: { error: "invalid" } });
        delete process.env.PHOTO_BLOB_READ_WRITE_TOKEN;
        try {
          assert.deepEqual(await ask(MIA, "social", `social-photos/${MIA}/a.jpg`), { status: 503, json: { error: "not_configured" } }, "no photo store connected");
        } finally {
          process.env.PHOTO_BLOB_READ_WRITE_TOKEN = TOKEN;
        }
        {
          const good = await ask(MIA, "social", `social-photos/${MIA}/a.jpg`);
          assert.deepEqual([good.status, good.json.type, typeof good.json.clientToken], [200, "blob.generate-client-token", "string"]);
          assert.equal((await ask(MIA, "market", `market-photos/${MIA}/a.jpg`)).status, 200);
          for (const pathname of [`photos/${MIA}/a.jpg`, `market-photos/${MIA}/a.jpg`, `social-photos/${PETE}/a.jpg`, `social-photos/${MIA}/../${PETE}/a.jpg`, `social-photos/a.jpg`]) {
            assert.deepEqual(await ask(MIA, "social", pathname), { status: 400, json: { error: "invalid" } }, pathname);
          }
          // Anything else the photo store's library refuses: a fixed code, the library's words only in the server's log.
          const logged: unknown[][] = [];
          const log = console.error;
          console.error = (...a: unknown[]) => void logged.push(a);
          try {
            for (const body of [{ type: "nonsense" }, { type: "blob.upload-completed", payload: {} }, null]) {
              assert.deepEqual(await socialPhotoUploadAnswer(db, request, MIA, { clubId: 1, purpose: "social" }, body), { status: 400, json: { error: "invalid" } }, JSON.stringify(body));
            }
          } finally {
            console.error = log;
          }
          assert.equal(logged.length, 3);
          assert.match(String(logged[0][0]), /^\[photos\] /);
          for (let i = 0; i < SOCIAL_PHOTOS_PER_DAY; i++) await photo(MIA, "social");
          assert.deepEqual(await ask(MIA, "social", `social-photos/${MIA}/b.jpg`), { status: 429, json: { error: "rate_limited" } }, "the day's cap is the contract's 429");
          assert.equal((await ask(MIA, "market", `market-photos/${MIA}/b.jpg`)).status, 200, "the other purpose has its own count");
        }
      });

      test("upload tokens count toward the day's cap: taking tokens and never registering stops at the cap, however many ask at once", async () => {
        const request = new Request("https://club.test/api/upload", { method: "POST" });
        const ask = (playerId: number, purpose: SocialPhotoPurpose, name: string) =>
          socialPhotoUploadAnswer(db, request, playerId, { clubId: 1, purpose }, { type: "blob.generate-client-token", payload: { pathname: `${SOCIAL_PHOTO_FOLDERS[purpose]}/${playerId}/${name}.jpg`, callbackUrl: "", clientPayload: null, multipart: false } });
        // Fifteen at once (the lock's queue holds twenty), then ten more one by one: twenty tokens in all.
        const answers = await Promise.all(Array.from({ length: 15 }, (_, i) => ask(MIA, "social", `t${i}`)));
        for (let i = 15; i < SOCIAL_PHOTOS_PER_DAY + 5; i++) answers.push(await ask(MIA, "social", `t${i}`));
        assert.equal(answers.filter((a) => a.status === 200).length, SOCIAL_PHOTOS_PER_DAY);
        assert.deepEqual(answers.filter((a) => a.status !== 200), Array(5).fill({ status: 429, json: { error: "rate_limited" } }));
        // Nothing was registered: the tokens alone reached the cap.
        assert.equal((await rows(`SELECT count(*)::int AS n FROM player_photos WHERE player_id = $1 AND id > 10`, [MIA]))[0].n, 0);
        assert.deepEqual(await ask(MIA, "social", "later"), { status: 429, json: { error: "rate_limited" } });
        // A path outside the folder is refused before anything is counted; the other purpose and other people have their own count.
        assert.equal((await ask(MIA, "market", "m")).status, 200);
        assert.equal((await ask(PETE, "social", "p")).status, 200);
        // The count lasts 24 hours from the first token: once that has passed, tokens are handed out again.
        await admin.query(`UPDATE rate_limits SET reset_at = now() - interval '1 second'`);
        assert.equal((await ask(MIA, "social", "tomorrow")).status, 200);
      });

      test("deleteUnregisteredPhotoFiles: the files in the person's own folders that no row names go; registered, kept and other people's files stay", async () => {
        const store = new Map<string, Date>();
        const put = (path: string, age = 0) => {
          store.set(`${STORE}/${path}`, new Date(Date.now() - age));
          return `${STORE}/${path}`;
        };
        const listFiles = async (prefix: string) => [...store].filter(([u]) => u.startsWith(`${STORE}/${prefix}`)).map(([url, uploadedAt]) => ({ url, pathname: url.slice(STORE.length + 1), uploadedAt }));
        const deleteFiles = async (urls: string[]) => void urls.forEach((u) => store.delete(u));
        const registered = await photo(MIA, "social");
        const registeredUrl = put(String((await rows(`SELECT display_url FROM player_photos WHERE id = $1`, [registered]))[0].display_url).slice(STORE.length + 1));
        // A row kept as evidence (marked deleted) and a row in the other club still name their files.
        const kept = await photo(MIA, "social", "approved", { deleted: true });
        const keptUrl = put(String((await rows(`SELECT display_url FROM player_photos WHERE id = $1`, [kept]))[0].display_url).slice(STORE.length + 1));
        const abroad = await photo(MIA, "market", "approved", { clubId: club2 });
        const abroadUrl = put(String((await rows(`SELECT display_url FROM player_photos WHERE id = $1`, [abroad]))[0].display_url).slice(STORE.length + 1));
        const strays = [put(`social-photos/${MIA}/never-registered.jpg`), put(`market-photos/${MIA}/refused.jpg`, 3 * UNREGISTERED_GRACE_MS)];
        const others = [put(`social-photos/${PETE}/pete.jpg`), put(`photos/${MIA}/gallery.jpg`), put(`social-photos/${MIA}0/not-mia.jpg`)];
        assert.deepEqual(await deleteUnregisteredPhotoFiles(db, MIA, { listFiles, deleteFiles }), { files: 2 });
        assert.deepEqual([...store.keys()].sort(), [registeredUrl, keptUrl, abroadUrl, ...others].sort(), "only the two strays went");
        for (const u of strays) assert.equal(store.has(u), false);
        // Again: nothing left to remove, the store isn't asked to delete.
        assert.deepEqual(await deleteUnregisteredPhotoFiles(db, MIA, { listFiles, deleteFiles: async () => assert.fail("nothing to delete") }), { files: 0 });
        // The store can't delete: it says so.
        put(`social-photos/${MIA}/another.jpg`);
        await assert.rejects(deleteUnregisteredPhotoFiles(db, MIA, { listFiles, deleteFiles: async () => Promise.reject(new Error("the store is down")) }), /the store is down/);
        assert.deepEqual(await deleteUnregisteredPhotoFiles(db, 0, { listFiles, deleteFiles }), { files: 0 });
      });

      test("the sweep: unregistered files more than a day old go, in every person's folder; newer ones and registered ones stay", async () => {
        const store = new Map<string, Date>();
        const now = new Date();
        const put = (path: string, age: number) => {
          store.set(`${STORE}/${path}`, new Date(now.getTime() - age));
          return `${STORE}/${path}`;
        };
        const listFiles = async (prefix: string) => [...store].filter(([u]) => u.startsWith(`${STORE}/${prefix}`)).map(([url, uploadedAt]) => ({ url, pathname: url.slice(STORE.length + 1), uploadedAt }));
        const deleted: string[] = [];
        const deleteFiles = async (urls: string[]) => void urls.forEach((u) => (deleted.push(u), store.delete(u)));
        const day = UNREGISTERED_GRACE_MS;
        const urlOf = async (photoId: number) => String((await rows(`SELECT display_url FROM player_photos WHERE id = $1`, [photoId]))[0].display_url).slice(STORE.length + 1);
        const registered = put(await urlOf(await photo(PETE, "social")), 3 * day);
        // Another club's row, out of this connection's sight under enforce: still a registered file.
        const abroad = put(await urlOf(await photo(SIONE, "social", "approved", { clubId: club2 })), 3 * day);
        const old = [put(`social-photos/${MIA}/old.jpg`, day + 60_000), put(`market-photos/${PETE}/old.jpg`, 5 * day)];
        const fresh = put(`social-photos/${MIA}/fresh.jpg`, day - 60_000);
        const outside = [put(`photos/${MIA}/gallery.jpg`, 5 * day), put(`social-photos/loose.jpg`, 5 * day)];
        assert.deepEqual(await sweepUnregisteredPhotoFiles(db, { listFiles, deleteFiles, now }), { checked: 4, deleted: 2 });
        assert.deepEqual(deleted.sort(), [...old].sort());
        assert.deepEqual([...store.keys()].sort(), [registered, abroad, fresh, ...outside].sort());
        deleted.length = 0;
        assert.deepEqual(await sweepUnregisteredPhotoFiles(db, { listFiles, deleteFiles, now }), { checked: 2, deleted: 0 });
        assert.deepEqual(deleted, []);
      });

      test("the sweep runs at most once every six hours across servers, and a failure is told by its name only", async () => {
        const listed: string[] = [];
        const listFiles = async (prefix: string) => {
          listed.push(prefix);
          return [];
        };
        assert.deepEqual(await sweepUnregisteredPhotoFilesNow(db, { listFiles }), { ran: true, checked: 0, deleted: 0 });
        assert.deepEqual(await sweepUnregisteredPhotoFilesNow(db, { listFiles }), { ran: false });
        assert.deepEqual(listed, ["social-photos/", "market-photos/"]);
        // Six hours on, it runs again; a store that fails is told by the error's name and code, never its message.
        await admin.query(`UPDATE rate_limits SET reset_at = now() - interval '1 second'`);
        const lines: string[] = [];
        const real = console.error;
        console.error = (...a: unknown[]) => void lines.push(a.map(String).join(" "));
        try {
          const failing = async () => Promise.reject(Object.assign(new Error(`${STORE}/social-photos/${MIA}/x.jpg is gone`), { code: "store_down" }));
          assert.deepEqual(await sweepUnregisteredPhotoFilesNow(db, { listFiles: failing }), { ran: true, failed: "Error (store_down)" });
        } finally {
          console.error = real;
        }
        assert.deepEqual(lines, ["[social] the sweep of unregistered photo files failed: Error (store_down)"]);
        assert.deepEqual(await sweepUnregisteredPhotoFilesNow(db, { listFiles }), { ran: false });
      });

      test("the files-known lookup reads across clubs, is the app's role's only, and gives back only what it was given", async () => {
        const abroad = await photo(SIONE, "social", "approved", { clubId: club2 });
        const url = String((await rows(`SELECT display_url FROM player_photos WHERE id = $1`, [abroad]))[0].display_url);
        assert.deepEqual((await db.query(`SELECT u FROM social_photo_files_known($1::text[]) AS u`, [[url, `${STORE}/social-photos/${SIONE}/nobody.jpg`]])).rows, [{ u: url }]);
        assert.deepEqual((await db.query(`SELECT u FROM social_photo_files_known($1::text[]) AS u`, [[]])).rows, []);
        const grants = await rows(
          `SELECT has_function_privilege('luvallplay_app', 'social_photo_files_known(text[])', 'EXECUTE') AS app,
                  has_function_privilege('public', 'social_photo_files_known(text[])', 'EXECUTE') AS anyone,
                  p.prosecdef AS definer, p.proconfig AS config
           FROM pg_proc p WHERE p.proname = 'social_photo_files_known'`,
        );
        assert.deepEqual(grants, [{ app: true, anyone: false, definer: true, config: ["search_path=public, pg_temp"] }]);
      });

      test("deleteSocialPhotos: the person's post and listing photos go, files first; Gallery photos and other people's stay", async () => {
        const gallery = await photo(MIA, "gallery");
        const loose = await photo(MIA, "social");
        const listing = await photo(MIA, "market", "needs_review");
        const posted = await photo(MIA, "social");
        const petes = await photo(PETE, "social");
        const postId = await post(MIA, 1, posted);
        const urlOf = async (id: number) => String((await rows(`SELECT display_url FROM player_photos WHERE id = $1`, [id]))[0].display_url);
        const mine = [await urlOf(loose), await urlOf(listing), await urlOf(posted)].sort();
        const removed: string[] = [];
        const deleteFiles = async (urls: string[]) => void removed.push(...urls);
        const fixture = await rows(`SELECT id, deleted_at FROM player_photos WHERE id <= 10 ORDER BY id`);
        const table = () => rows(`SELECT id, purpose, deleted_at IS NOT NULL AS deleted FROM player_photos WHERE id > 10 ORDER BY id`);
        const untouched = await table();

        // The store says no: the error comes out, and every row is as it was, so asking again asks the store again.
        const down = async () => Promise.reject(new Error("the store is down"));
        await assert.rejects(deleteSocialPhotos(db, MIA, { deleteFiles: down }), /the store is down/);
        assert.deepEqual(await table(), untouched);
        await assert.rejects(deleteSocialPhotos(db, MIA, { only: loose, deleteFiles: down }), /the store is down/);
        assert.deepEqual(await table(), untouched);
        assert.equal((await usablePostPhoto(db, MIA, loose))?.id, loose);

        // The files go before any row does.
        let rowsWhenFilesWent: unknown[] = [];
        assert.deepEqual(
          await deleteSocialPhotos(db, MIA, {
            deleteFiles: async (urls) => {
              rowsWhenFilesWent = await table();
              removed.push(...urls);
            },
          }),
          { photos: 3 },
        );
        assert.deepEqual(rowsWhenFilesWent, untouched);
        assert.deepEqual([...removed].sort(), mine, "one file for each photo, each asked for once");
        const left = await table();
        assert.deepEqual(left, [
          { id: gallery, purpose: "gallery", deleted: false },
          // Still pointed at by the post: marked, not removed.
          { id: posted, purpose: "social", deleted: true },
          { id: petes, purpose: "social", deleted: false },
        ]);
        assert.deepEqual(await rows(`SELECT id, deleted_at FROM player_photos WHERE id <= 10 ORDER BY id`), fixture);
        assert.equal(await usablePostPhoto(db, MIA, posted), null);
        assert.equal((await db.query(`SELECT ph.id FROM social_posts p ${postPhotoJoinSql("p", "ph")} WHERE p.id = $1`, [postId])).rows[0].id, null);

        // Again: no photo newly removed. The marked row's file is asked for again (harmless, and it covers a row marked by hand).
        removed.length = 0;
        assert.deepEqual(await deleteSocialPhotos(db, MIA, { deleteFiles }), { photos: 0 });
        assert.deepEqual(removed, [await urlOf(posted)]);
        // With the post gone, the last row goes.
        await admin.query(`DELETE FROM social_posts WHERE id = $1`, [postId]);
        assert.deepEqual(await deleteSocialPhotos(db, MIA, { deleteFiles }), { photos: 0 });
        assert.deepEqual((await table()).map((r) => r.id), [gallery, petes]);
        removed.length = 0;
        assert.deepEqual(await deleteSocialPhotos(db, MIA, { deleteFiles }), { photos: 0 });
        assert.deepEqual(removed, [], "nothing left: the store isn't asked");

        // One photo only: a post's photo, when its author deletes the post.
        const a = await photo(PETE, "social");
        assert.deepEqual(await deleteSocialPhotos(db, PETE, { only: gallery, deleteFiles }), { photos: 0 }, "not theirs, and a Gallery photo");
        assert.deepEqual(await deleteSocialPhotos(db, MIA, { only: a, deleteFiles }), { photos: 0 }, "someone else's");
        assert.deepEqual(removed, []);
        assert.deepEqual(await deleteSocialPhotos(db, PETE, { only: a, deleteFiles }), { photos: 1 });
        assert.deepEqual((await table()).map((r) => r.id), [gallery, petes]);
        assert.equal(removed.length, 1);
        for (const bad of [0, 1.5, Number.NaN, "7"]) assert.deepEqual(await deleteSocialPhotos(db, PETE, { only: bad as never, deleteFiles }), { photos: 0 });
        assert.deepEqual(await deleteSocialPhotos(db, 0, { deleteFiles }), { photos: 0 });
        assert.equal((await rows(`SELECT count(*)::int AS n FROM player_photos WHERE id = $1`, [petes]))[0].n, 1);

        // Under enforce, another club's photos are out of this connection's reach.
        const abroad = await photo(SIONE, "social", "approved", { clubId: club2 });
        const here = await photo(SIONE, "social");
        assert.deepEqual(await deleteSocialPhotos(db, SIONE, { deleteFiles }), { photos: mode === "enforce" ? 1 : 2 });
        const kept = (await rows(`SELECT id FROM player_photos WHERE id = ANY($1::int[])`, [[abroad, here]])).map((r) => r.id);
        assert.deepEqual(kept, mode === "enforce" ? [abroad] : []);
      });

      test("deleteSocialPhotos without a store that can delete: it says so, and removes no row", async () => {
        const storage = await import("../lib/storage.ts");
        const mine = await photo(MIA, "social");
        const table = () => rows(`SELECT id, deleted_at FROM player_photos WHERE id > 10 ORDER BY id`);
        const untouched = await table();
        try {
          // A store that answers with an error (the Gallery's own delete would only log it).
          storage.setPublicStorage({ ...storage.memoryStorage(STORE), delete: async () => Promise.reject(new Error("503 from the store")) });
          await assert.rejects(deleteSocialPhotos(db, MIA), /503 from the store/);
          assert.deepEqual(await table(), untouched);
          // A file the store says isn't its own can't be removed by it.
          storage.setPublicStorage(storage.memoryStorage("https://files.test"));
          await assert.rejects(deleteSocialPhotos(db, MIA), /not in this deployment's photo store/);
          assert.deepEqual(await table(), untouched);
          // No store connected at all.
          storage.setPublicStorage({ ...storage.memoryStorage(STORE), configured: () => false });
          await assert.rejects(deleteSocialPhotos(db, MIA), /no photo store is connected/);
          assert.deepEqual(await table(), untouched);
          // A store that deletes: the file goes, then the row.
          const working = storage.memoryStorage(STORE);
          const url = String((await rows(`SELECT display_url FROM player_photos WHERE id = $1`, [mine]))[0].display_url);
          working.objects.set(url.slice(STORE.length + 1), { body: Buffer.from("x"), contentType: "image/jpeg" });
          storage.setPublicStorage(working);
          assert.deepEqual(await deleteSocialPhotos(db, MIA), { photos: 1 });
          assert.equal(working.objects.size, 0);
          assert.deepEqual(await table(), []);
        } finally {
          storage.setPublicStorage(null);
        }
      });
    });
  }
});
