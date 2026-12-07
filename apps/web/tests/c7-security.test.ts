// Moderation and privacy review of tags and club covers (build sheet item C7): the checks of the security pass
// (docs/plans/build-sheet/c7-security-notes.md) that no other test spells out.
//
//   - a junior can never be tagged, found, shown as a tag or told about one, and no table of Community, covers or photos
//     can name one (structure and behaviour);
//   - one writer can't buzz one person again and again with tags (the per-person cap of the notices);
//   - a club's cover as other clubs read it (public by design: the club list, the directory, the club's config), what the
//     database hides (club_covers is the club's table), what it shows through its SECURITY DEFINER functions, and who can
//     and cannot write one (a member, a coach, a person banned, suspended or blocked, a guardian, another club's admin,
//     and the database's own refusal to let a club's connection write another club's cover);
//   - a club whose slug is only digits can still have its cover reported.
//
// Against a real Postgres, once as the database owner (TENANT_SCOPE=off) and once as the app's role for one club
// (TENANT_SCOPE=enforce). Made-up people only.
import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import pg from "pg";
import { COMMUNITY_RULES_VERSION, tagToken } from "@luvallplay/core/social";
import { cleanCoverAlt } from "@luvallplay/core/club-cover";
import { resolveClubTheme } from "@luvallplay/ui";
import { migrate } from "../scripts/db/migrate.mjs";
import { memoryStorage, setPublicStorage } from "../lib/storage.ts";
import { appClubTheme } from "../lib/app-club-look.ts";
import { fileReport, reportTargetId } from "../lib/moderation/reports.ts";
import { moderationSeal } from "../lib/moderation/seal.ts";
import { newPublicId } from "../lib/social/public-id.ts";
import { MENTION_NOTICES_PER_PERSON_PER_DAY, mentionNotices, tellAboutMentions } from "../lib/social/mentions.ts";
import { createPost } from "../lib/social/posts.ts";
import { searchTaggable, validateTags } from "../lib/social/tags.ts";
import "../lib/social/tag-reports.ts";
import "../lib/moderation/cover-reports.ts";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `c7_security_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");
const NOT_FOUND = { ok: false, code: "not_found" } as const;

// ── No database ─────────────────────────────────────────────────────────────

test("a report's target id: numbers sent as text become numbers, but a profile, a tag and a club's slug stay text", () => {
  assert.equal(reportTargetId("post", "12"), 12);
  assert.equal(reportTargetId("comment", "7"), 7);
  assert.equal(reportTargetId("listing", "9"), 9);
  assert.equal(reportTargetId("post", 12), 12);
  assert.equal(reportTargetId("post", "012"), "012", "not a row id: left for the loader to refuse");
  assert.equal(reportTargetId("post", "1; DROP"), "1; DROP");
  assert.equal(reportTargetId("profile", "0123456789Zz"), "0123456789Zz");
  assert.equal(reportTargetId("tag", "post:12"), "post:12");
  // The bug this pins: a club whose slug is only digits was turned into a number and could never be reported.
  assert.equal(reportTargetId("club_cover", "2024"), "2024");
  assert.equal(reportTargetId("club_cover", "hanoi-smash"), "hanoi-smash");
});

test("a cover's alt text loses direction overrides and zero-width marks, keeps emoji joiners and Vietnamese, and stays one line", () => {
  assert.equal(cleanCoverAlt("Players ‮gnirps‬ on court"), "Players gnirps on court", "an override can't make the words read backwards");
  assert.equal(cleanCoverAlt("Court⁦ 3⁩ at​ night﻿"), "Court 3 at night");
  assert.equal(cleanCoverAlt("‎‏Trận đấu tối nay"), "Trận đấu tối nay");
  assert.equal(cleanCoverAlt("Team \u{1F468}‍\u{1F469}‍\u{1F467} cheering"), "Team \u{1F468}‍\u{1F469}‍\u{1F467} cheering", "the joiner of a family emoji stays");
  assert.equal(cleanCoverAlt("‮​​"), null, "nothing left is too short");
  assert.equal(cleanCoverAlt("Line one line two\nthree"), "Line one line two three");
});

test("a cover rides in the theme only as an https address with words; anything else is not shown, and a path is never made into an address", () => {
  const good = { coverUrl: "https://files.test/clubs/2/cover/cover-abc.jpg", coverAlt: "Courts at dusk" };
  assert.equal(appClubTheme(good, "hanoi-smash", "https://app.test").coverUrl, good.coverUrl);
  assert.equal(appClubTheme(good, "hanoi-smash", "https://app.test").coverAlt, "Courts at dusk");
  for (const url of ["http://files.test/c.jpg", "javascript:alert(1)", "data:image/png;base64,AAAA", "//files.test/c.jpg", "/uploads/c.jpg", 'https://files.test/c.jpg"onerror="x', "https://files.test/c j.jpg", `https://files.test/${"a".repeat(500)}.jpg`, 42, null]) {
    assert.equal(resolveClubTheme({ ...good, coverUrl: url }, "hanoi-smash").coverUrl, undefined, String(url));
  }
  assert.equal(resolveClubTheme({ coverUrl: good.coverUrl }, "hanoi-smash").coverUrl, undefined, "no words, no picture");
  assert.equal(resolveClubTheme({ ...good, coverAlt: "ab" }, "hanoi-smash").coverUrl, undefined);
});

// ── A real database ─────────────────────────────────────────────────────────

describe("C7: juniors, tag notices, covers across clubs", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const saved = { ...process.env };
  let admin: pg.Client;
  let database: typeof import("../lib/database.ts");
  let lib: typeof import("../lib/club-cover.ts");
  let directory: typeof import("../lib/app-club-directory.ts");
  let storage: ReturnType<typeof memoryStorage>;
  let club2 = 0;
  // Seed accounts in Three Wolves (club 1): 1 Olivia (owner, platform admin), 2 Adam (admin), 3 Mia, 4 Pete, 5 Quinn,
  // 7 Sione (also in club 2), 8 Tama.
  const OLIVIA = 1;
  const ADAM = 2;
  const MIA = 3;
  const PETE = 4;
  const QUINN = 5;
  const SIONE = 7;
  const TAMA = 8;
  let LINH = 0; // admin of Hanoi Smash (club 2)
  let NAM = 0; // member of Hanoi Smash
  const rows = async (text: string, params: unknown[] = []) => (await admin.query(text, params)).rows;
  const publicIds = new Map<number, string>();
  const tag = (playerId: number) => tagToken(publicIds.get(playerId)!);
  let n = 0;

  async function join(playerId: number, displayName: string) {
    const publicId = newPublicId();
    await admin.query(`INSERT INTO social_profiles (player_id, public_id, display_name, visibility, adult_confirmed_at, rules_version) VALUES ($1, $2, $3, 'club', now(), $4)`, [playerId, publicId, displayName, COMMUNITY_RULES_VERSION]);
    publicIds.set(playerId, publicId);
  }
  async function everyone() {
    for (const [id, name] of [[MIA, "Smash Queen"], [PETE, "Pete the Smash"], [QUINN, "Quinn Q"], [SIONE, "Sione S"], [TAMA, "Tama T"], [LINH, "Linh N"], [NAM, "Nam T"]] as const) await join(id, name);
  }
  async function rawPost(authorId: number, clubId: number) {
    return Number((await rows(`INSERT INTO social_posts (author_id, club_id, kind, body, state, visibility) VALUES ($1, $2, 'text', $3, 'visible', 'club') RETURNING id`, [authorId, clubId, `post ${++n}`]))[0].id);
  }
  /** A cover for a club, as lib/club-cover.ts leaves it: an approved row and the theme naming it. */
  async function cover(clubId: number, uploadedBy: number, alt = "Courts at dusk") {
    const url = `https://files.test/clubs/${clubId}/cover/cover-${++n}.webp`;
    const id = Number((await rows(`INSERT INTO club_covers (tenant_id, uploaded_by, status, file_url, alt, width, height, bytes, reason) VALUES ($1, $2, 'approved', $3, $4, 1500, 500, 1000, 'checked') RETURNING id`, [clubId, uploadedBy, url, alt]))[0].id);
    await admin.query(`UPDATE tenants SET theme = COALESCE(theme, '{}'::jsonb) || jsonb_build_object('coverUrl', $2::text, 'coverAlt', $3::text) WHERE id = $1`, [clubId, url, alt]);
    return { id, url, alt };
  }

  // A made-up JPEG with a 3:1 shape (the smallest file the cover checks read).
  const enc = (s: string) => new TextEncoder().encode(s);
  const cat = (...parts: Uint8Array[]) => {
    const out = new Uint8Array(parts.reduce((len, p) => len + p.length, 0));
    let o = 0;
    for (const p of parts) {
      out.set(p, o);
      o += p.length;
    }
    return out;
  };
  const jpeg = (width: number, height: number) => {
    const seg = (marker: number, body: Uint8Array) => cat(new Uint8Array([0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 255]), body);
    const sof = new Uint8Array([8, height >> 8, height & 255, width >> 8, width & 255, 1, 1, 0x11, 0]);
    return cat(new Uint8Array([0xff, 0xd8]), seg(0xe0, enc("JFIF\0\x01\x01\0\0\x01\0\x01\0\0")), seg(0xc0, sof), seg(0xda, new Uint8Array([1, 1, 0, 0, 0x3f, 0])), enc("scan-data"), new Uint8Array([0xff, 0xd9]));
  };
  let moderated = 0;
  const coverDeps = () => ({
    moderate: async () => {
      moderated++;
      return { status: "approved" as const, safesearch: { adult: "VERY_UNLIKELY" }, reason: "checked" as const };
    },
    storage,
    allow: async () => true,
  });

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
    // A club whose slug is only digits, so that its cover's report names it by a number-looking text.
    club2 = (
      await admin.query(
        `INSERT INTO tenants (slug, name, status, country, region, timezone, currency, languages, sports, payment_mode, incorporated, stripe_status, bank_details, theme, terms)
         SELECT '2024', 'Hanoi Smash', status, 'VN', 'han', 'Asia/Ho_Chi_Minh', 'VND', languages, sports, payment_mode, incorporated, 'none', '{}'::jsonb, theme, terms FROM tenants WHERE slug = 'three-wolves' RETURNING id`,
      )
    ).rows[0].id;
    [LINH, NAM] = (await admin.query(`INSERT INTO players (email, first_name, last_name) VALUES ('linh@hanoi.test', 'Linh', 'Nguyenova'), ('nam@hanoi.test', 'Nam', 'Tranova') RETURNING id`)).rows.map((r) => Number(r.id));
    await admin.query(`INSERT INTO club_members (tenant_id, user_id, role, status) VALUES ($1, $2, 'admin', 'active'), ($1, $3, 'member', 'active'), ($1, $4, 'member', 'active')`, [club2, LINH, NAM, SIONE]);
    await admin.query(`INSERT INTO club_roles (tenant_id, player_id, role) VALUES ($1, $2, 'admin'), (1, $3, 'coach')`, [club2, LINH, SIONE]);
    process.env.POSTGRES_URL = urlFor(NAME);
    process.env.DATABASE_DRIVER = "postgres";
    process.env.TENANT_SLUG = "three-wolves";
    delete process.env.TENANT_SCOPE;
    delete process.env.APP_DATABASE_URL;
    delete process.env.VERCEL_ENV;
    delete process.env.SOCIAL_PILOT_TENANTS;
    process.env.SOCIAL_AVAILABILITY = "available";
    database = await import("../lib/database.ts");
    lib = await import("../lib/club-cover.ts");
    directory = await import("../lib/app-club-directory.ts");
    storage = memoryStorage();
    setPublicStorage(storage);
  });
  after(async () => {
    setPublicStorage(null);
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
      let db: { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>; connect: () => Promise<pg.PoolClient> };
      before(async () => {
        await database.closeDatabase();
        process.env.TENANT_SCOPE = mode;
        db = { query: (text, params) => database.sql.query(text, params), connect: () => database.sql.connect() as unknown as Promise<pg.PoolClient> };
      });
      beforeEach(async () => {
        await admin.query(`TRUNCATE content_reports, moderation_evidence, moderation_actions CASCADE`);
        await admin.query(`TRUNCATE social_post_photos, social_follows, user_blocks, social_tags, social_kudos, social_comments, social_posts, social_club_bans, social_profiles, player_suspensions, junior_profiles CASCADE`);
        await admin.query(`TRUNCATE club_covers`);
        await admin.query(`UPDATE tenants SET theme = theme - 'coverUrl' - 'coverAlt' - 'directory', privacy = 'public'`);
        await admin.query(`INSERT INTO tenant_modules (tenant_id, module_id, enabled) VALUES (1, 'social', true), ($1, 'social', true) ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = true`, [club2]);
        publicIds.clear();
        storage.objects.clear();
        moderated = 0;
        await everyone();
      });

      // ── Juniors ──────────────────────────────────────────────────────────

      test("a junior has no account, no profile and no public id: nothing in Community, covers or photos can name one", async () => {
        // The structure: only the junior tables point at a junior; the tables of tags, profiles, posts, reports, covers and photos never do.
        const pointing = (await rows(`SELECT DISTINCT conrelid::regclass::text AS t FROM pg_constraint WHERE contype = 'f' AND confrelid = 'junior_profiles'::regclass ORDER BY 1`)).map((r) => String(r.t));
        assert.ok(pointing.length > 0, "the control: the junior tables do point at it");
        const community = /^(social_|market_|club_covers$|player_photos$|content_reports$|moderation_|push_|messages?$|notifications?$)/;
        for (const t of pointing) assert.doesNotMatch(t, community, `${t} names a junior`);
        const named = (await rows(`SELECT table_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name LIKE '%junior%' ORDER BY 1`)).map((r) => String(r.table_name));
        for (const t of named) assert.doesNotMatch(t, community, `${t} has a junior column`);
        for (const t of ["social_profiles", "social_tags", "social_posts", "social_comments", "social_kudos", "social_follows", "content_reports", "club_covers", "player_photos", "market_members"]) {
          assert.ok(!named.includes(t), `${t} has no junior column`);
        }
        // A profile in Community needs a real account (a foreign key to players) and an adult's confirmation.
        const fk = (table: string, column: string) => rows(`SELECT 1 FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey) WHERE c.contype = 'f' AND c.conrelid = $1::regclass AND c.confrelid = 'players'::regclass AND a.attname = $2`, [table, column]);
        assert.equal((await fk("social_profiles", "player_id")).length, 1);
        assert.equal((await fk("social_tags", "tagged_id")).length, 1);
        assert.equal((await fk("club_covers", "uploaded_by")).length, 1);
        assert.equal((await rows(`SELECT is_nullable FROM information_schema.columns WHERE table_name = 'social_profiles' AND column_name = 'adult_confirmed_at'`))[0].is_nullable, "NO");
        // A junior's own row holds no picture, address or contact at all.
        const cols = (await rows(`SELECT column_name FROM information_schema.columns WHERE table_name = 'junior_profiles' ORDER BY ordinal_position`)).map((r) => r.column_name);
        assert.deepEqual(cols, ["id", "tenant_id", "guardian_user_id", "name", "birth_year", "created_at", "deleted_at"]);
      });

      test("a junior is never taggable, findable, shown as a tag, or told: only the guardian's own account takes part, and no junior's name leaves", async () => {
        await admin.query(`INSERT INTO junior_profiles (tenant_id, guardian_user_id, name, birth_year) VALUES (1, $1, 'Junior Jo Smash', 2014), (1, $1, 'Kid Smashley', 2016)`, [MIA]);
        const ctx = { kind: "post", clubId: 1, visibility: "club" } as const;
        // Searching for a junior's name, or a part of it, finds nobody of that name (the adults named "Smash" are found).
        for (const q of ["junior", "jo", "kid", "smashley", "Junior Jo"]) assert.deepEqual(await searchTaggable(db, PETE, q, ctx), [], q);
        const smash = await searchTaggable(db, QUINN, "smash", ctx);
        assert.deepEqual(smash.map((p) => p.displayName), ["Pete the Smash", "Smash Queen"]);
        assert.ok(!JSON.stringify(smash).includes("Junior") && !JSON.stringify(smash).includes("Kid"));
        // Typing a junior's id, a profile id of nobody, a row number, or a name in the braces tags nobody and answers like any other refusal.
        for (const text of [`@{${"J".repeat(12)}}`, "@{1}", "@{Junior Jo Smash}", "@{000000000001}"]) {
          const r = await validateTags(db, PETE, text, ctx);
          // A token that isn't the shape of a public id is no tag at all (plain words); one that is, and names nobody, is refused.
          assert.ok(r.ok ? r.value.length === 0 : r.code === "tag_invalid", text);
        }
        assert.deepEqual(await validateTags(db, PETE, `@{${"J".repeat(12)}}`, ctx), { ok: false, code: "tag_invalid" });
        // The guardian is an adult account and is tagged as one: the notice goes to the guardian alone, and says nothing about the juniors.
        const sent: { to: number; text: string }[] = [];
        const made = await createPost(db, PETE, { clubId: 1, body: `thanks ${tag(MIA)}` });
        assert.ok(made.ok);
        const postId = made.ok ? made.value.id : 0;
        assert.equal(await tellAboutMentions(db, { type: "mention", postId }, { notify: async (to: number, input) => void sent.push({ to, text: JSON.stringify(input) }), clubName: () => "Three Wolves" }), true);
        assert.deepEqual(sent.map((s) => s.to), [MIA]);
        assert.doesNotMatch(sent[0].text, /Junior|Kid|Smashley|2014|2016/);
        // No tag row can name anyone but an account.
        assert.deepEqual((await rows(`SELECT tagged_id FROM social_tags`)).map((r) => Number(r.tagged_id)), [MIA]);
        assert.equal((await rows(`SELECT count(*)::int AS n FROM social_tags t LEFT JOIN players p ON p.id = t.tagged_id WHERE p.id IS NULL`))[0].n, 0);
      });

      // ── Mention spam ─────────────────────────────────────────────────────

      test("one writer can tell one person only MENTION_NOTICES_PER_PERSON_PER_DAY times a day; others are still told, the tags stand, and a day later it opens again", async () => {
        const sent: number[] = [];
        const deps = { notify: async (to: number) => void sent.push(to), clubName: () => "Three Wolves" };
        for (let i = 0; i < MENTION_NOTICES_PER_PERSON_PER_DAY; i++) {
          const old = await rawPost(MIA, 1);
          await admin.query(`INSERT INTO social_tags (post_id, tagged_id, notified_at) VALUES ($1, $2, now() - interval '1 hour')`, [old, PETE]);
        }
        const made = await createPost(db, MIA, { clubId: 1, body: `again ${tag(PETE)} and ${tag(QUINN)}` });
        assert.ok(made.ok);
        const postId = made.ok ? made.value.id : 0;
        assert.deepEqual((await mentionNotices(db, { type: "mention", postId })).map((x) => x.to), [QUINN], "Pete is over the writer's cap for him; Quinn is not");
        assert.equal(await tellAboutMentions(db, { type: "mention", postId }, deps), true);
        assert.deepEqual(sent, [QUINN]);
        assert.equal((await rows(`SELECT count(*)::int AS n FROM social_tags WHERE post_id = $1 AND removed_at IS NULL`, [postId]))[0].n, 2, "both tags stand");
        assert.equal((await rows(`SELECT notified_at FROM social_tags WHERE post_id = $1 AND tagged_id = $2`, [postId, PETE]))[0].notified_at, null, "Pete's was not claimed");
        // The cap is per writer: someone else's tag of Pete is told.
        const other = await createPost(db, QUINN, { clubId: 1, body: `hi ${tag(PETE)}` });
        assert.equal(await tellAboutMentions(db, { type: "mention", postId: other.ok ? other.value.id : 0 }, deps), true);
        assert.deepEqual(sent, [QUINN, PETE]);
        // A day later the writer may tell him again.
        await admin.query(`UPDATE social_tags SET notified_at = now() - interval '25 hours' WHERE tagged_id = $1 AND post_id <> $2 AND notified_at IS NOT NULL`, [PETE, other.ok ? other.value.id : 0]);
        assert.equal(await tellAboutMentions(db, { type: "mention", postId }, deps), true);
        assert.deepEqual(sent, [QUINN, PETE, PETE]);
      });

      // ── Covers across clubs ──────────────────────────────────────────────

      test("a club's cover is public by design: another club's member, and the directory, read it from the theme; a private club is never listed", async () => {
        const c = await cover(club2, LINH);
        // The directory lists a public, listed club, with its cover; the same theme object the club list and the club's config send.
        await admin.query(`UPDATE tenants SET theme = theme || '{"directory": {"listed": true, "city": "Hanoi"}}'::jsonb WHERE id = $1`, [club2]);
        const listed = await directory.listDirectory({}, "https://app.test");
        const hanoi = listed?.clubs.find((x) => x.slug === "2024");
        assert.ok(hanoi, "listed");
        assert.equal(hanoi.theme.coverUrl, c.url);
        assert.equal(hanoi.theme.coverAlt, c.alt);
        // Only the address and the words travel: nothing of who set it, when, or the check's ratings.
        const wire = JSON.stringify(hanoi);
        for (const secret of ["uploaded_by", "uploadedBy", "safesearch", "VERY_UNLIKELY", "club_covers"]) assert.ok(!wire.includes(secret), secret);
        // A private club is never listed, whatever its theme says.
        await admin.query(`UPDATE tenants SET privacy = 'private' WHERE id = $1`, [club2]);
        assert.equal((await directory.listDirectory({}, "https://app.test"))?.clubs.some((x) => x.slug === "2024"), false);
        // The club's own config reads the same way (a person of another club on this deployment sees this club's cover).
        const mine = await cover(1, ADAM, "Wolves at the net");
        const stored = (await db.query(`SELECT theme FROM tenants WHERE slug = 'three-wolves'`)).rows[0].theme;
        assert.equal(appClubTheme(stored, "three-wolves", "https://app.test").coverUrl, mine.url);
      });

      test("club_covers is the club's table: another club's connection can't read or write its rows; the SECURITY DEFINER functions answer one narrow question each", async () => {
        const c = await cover(club2, LINH);
        const own = await cover(1, ADAM);
        const seen = (await db.query(`SELECT id FROM club_covers ORDER BY id`)).rows.map((r) => Number(r.id));
        if (mode === "enforce") {
          assert.deepEqual(seen, [own.id], "only this club's cover is visible to this club's connection");
          assert.equal((await db.query(`SELECT count(*)::int AS n FROM club_covers WHERE tenant_id = $1`, [club2])).rows[0].n, 0);
          // Writing another club's cover or changing its row: refused or touching nothing.
          await assert.rejects(db.query(`INSERT INTO club_covers (tenant_id, uploaded_by, status, file_url, alt, width, height, bytes, reason) VALUES ($1, $2, 'approved', 'https://x.test/a.jpg', 'Hijack', 1500, 500, 10, 'checked')`, [club2, LINH]), /row-level security/);
          assert.equal((await db.query(`UPDATE club_covers SET status = 'removed', file_url = NULL, removed_at = now() WHERE id = $1 RETURNING id`, [c.id])).rows.length, 0);
          assert.equal((await rows(`SELECT status FROM club_covers WHERE id = $1`, [c.id]))[0].status, "approved");
          // And the app role can never delete one (a cover is marked removed).
          await assert.rejects(db.query(`DELETE FROM club_covers WHERE id = $1`, [own.id]), /permission denied/);
        } else {
          assert.deepEqual(seen, [c.id, own.id].sort((a, b) => a - b), "the owner role sees every club's");
        }
        // The one cross-club read: the club's current cover as everyone sees it (the picture, its words, its uploader's account for the report's routing).
        const fn = (await db.query(`SELECT id, uploaded_by, file_url, alt FROM moderation_club_cover($1)`, [club2])).rows;
        assert.deepEqual(fn, [{ id: c.id, uploaded_by: LINH, file_url: c.url, alt: c.alt }]);
        // It answers nothing for a cover the theme no longer names, one that was replaced, or a club that isn't active.
        await admin.query(`UPDATE tenants SET theme = theme || '{"coverUrl": "https://files.test/other.webp"}'::jsonb WHERE id = $1`, [club2]);
        assert.deepEqual((await db.query(`SELECT id FROM moderation_club_cover($1)`, [club2])).rows, []);
        await admin.query(`UPDATE tenants SET theme = theme || jsonb_build_object('coverUrl', $2::text) WHERE id = $1`, [club2, c.url]);
        await admin.query(`UPDATE club_covers SET status = 'removed', file_url = NULL, removed_at = now() WHERE id = $1`, [c.id]);
        assert.deepEqual((await db.query(`SELECT id FROM moderation_club_cover($1)`, [club2])).rows, []);
        // The reading of a cover's details and the take-down need an open report about exactly that cover.
        const again = await cover(club2, LINH);
        assert.deepEqual((await db.query(`SELECT * FROM moderation_club_target('club_cover', $1)`, [again.id])).rows, [], "no report, no answer");
        assert.equal((await db.query(`SELECT moderation_take_down(999999, 'club_cover', $1) AS done`, [again.id])).rows[0].done, false);
        assert.equal((await rows(`SELECT status FROM club_covers WHERE id = $1`, [again.id]))[0].status, "approved");
        // Nobody but the app's role can run them: no grant to PUBLIC, SECURITY DEFINER with a fixed search path.
        for (const fname of ["moderation_club_cover", "moderation_club_target", "moderation_take_down", "social_clubs_of"]) {
          const f = (await rows(`SELECT p.prosecdef, p.proconfig::text AS config, (SELECT bool_or(a.grantee = 0) FROM aclexplode(p.proacl) a) AS to_public, has_function_privilege('luvallplay_app', p.oid, 'EXECUTE') AS app FROM pg_proc p WHERE p.proname = $1`, [fname]))[0];
          assert.deepEqual({ definer: f.prosecdef, fixedPath: /search_path/.test(String(f.config)), toPublic: f.to_public, app: f.app }, { definer: true, fixedPath: true, toPublic: false, app: true }, fname);
        }
      });

      test("who can and cannot set a club's cover: only its owner or admin; a member, a coach, a person banned, suspended or blocked, a guardian, another club's admin, a deleted account", async () => {
        await admin.query(`INSERT INTO junior_profiles (tenant_id, guardian_user_id, name, birth_year) VALUES (1, $1, 'Junior Jo', 2014)`, [MIA]);
        await admin.query(`INSERT INTO social_club_bans (club_id, player_id) VALUES (1, $1)`, [PETE]);
        await admin.query(`INSERT INTO player_suspensions (player_id, scope, reason_code) VALUES ($1, 'social', 'spam')`, [QUINN]);
        await admin.query(`INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [ADAM, TAMA]);
        await admin.query(`UPDATE players SET deleted_at = now() WHERE id = $1`, [NAM]);
        const bytes = jpeg(1500, 500);
        const set = (actorId: number, clubId = 1) => lib.setClubCover(db, coverDeps(), { clubId, actorId, bytes, size: bytes.length, alt: "Players on court 3" });
        // Mia (a member and a guardian), Pete (banned from the club's Social), Quinn (suspended), Tama (blocked by an admin), Sione (a coach here), a deleted account, a stranger.
        for (const who of [MIA, PETE, QUINN, TAMA, SIONE, NAM, 999]) assert.deepEqual(await set(who), { ok: false, code: "forbidden" }, `player ${who}`);
        // Another club's admin: not this club's cover, whatever the connection (the club is never read from a request).
        assert.deepEqual(await set(LINH, 1), { ok: false, code: "forbidden" });
        assert.equal(moderated, 0, "no refused person reached the picture check");
        assert.equal(storage.objects.size, 0, "nothing was stored for any of them");
        assert.equal((await rows(`SELECT count(*)::int AS n FROM club_covers`))[0].n, 0);
        assert.equal((await rows(`SELECT theme ? 'coverUrl' AS has FROM tenants WHERE id = 1`))[0].has, false);
        for (const who of [MIA, PETE, QUINN, TAMA, SIONE, NAM]) assert.deepEqual(await lib.removeClubCover(db, { storage }, { clubId: 1, actorId: who }), { ok: false, code: "forbidden" }, `remove by ${who}`);
        // An admin may, and is not stopped by a Social suspension or a block (a cover is the club's look, not a Social surface): it is the club's roles that decide.
        await admin.query(`INSERT INTO player_suspensions (player_id, scope, reason_code) VALUES ($1, 'social', 'spam')`, [ADAM]);
        const ok = await set(ADAM);
        assert.equal(ok.ok, true);
        // The database holds the line too: this club's connection can't write ANOTHER club's cover even for a platform admin, who passes the role check.
        const theirs = await set(OLIVIA, club2);
        if (mode === "enforce") {
          assert.deepEqual(theirs, { ok: false, code: "failed" });
          assert.equal((await rows(`SELECT count(*)::int AS n FROM club_covers WHERE tenant_id = $1`, [club2]))[0].n, 0, "nothing written for the other club");
          assert.equal(storage.objects.size, 1, "and the file it had stored was taken back");
        } else {
          assert.equal(theirs.ok, true, "with no scope (the owner role), the library's own check is the only one: the route never passes another club's id");
        }
      });

      // ── Reporting ────────────────────────────────────────────────────────

      test("a club whose slug is only digits can have its cover reported; reporting is never closed to a person blocked, banned or suspended", async () => {
        const c = await cover(club2, LINH);
        const seal = moderationSeal({ MODERATION_KEKS: `m1:${Buffer.alloc(32, 7).toString("base64")}` });
        const report = (reporterId: number, targetId: unknown) => fileReport(db, seal, { reporterId, targetType: "club_cover", targetId, reason: "spam" });
        // The app sent "2024" as text; the old coercion made it the number 2024 and the report was never found.
        assert.deepEqual(await report(MIA, 2024), NOT_FOUND, "a number is never a slug");
        const r = await report(MIA, reportTargetId("club_cover", "2024"));
        assert.ok(r.ok, JSON.stringify(r));
        assert.equal((await rows(`SELECT target_id::int AS id, queue FROM content_reports WHERE id = $1`, [r.ok ? r.value.id : 0]))[0].id, c.id);
        // The cover's own uploader can't report it; nor can someone make a report by the cover's number.
        assert.deepEqual(await report(LINH, "2024"), NOT_FOUND);
        assert.deepEqual(await report(PETE, String(c.id)), NOT_FOUND);
        // Blocked by the uploader, banned from the club's Social, suspended from Social: the report is still taken (a block or a ban can't silence a reporter).
        await admin.query(`INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [LINH, PETE]);
        await admin.query(`INSERT INTO social_club_bans (club_id, player_id) VALUES ($1, $2)`, [club2, SIONE]);
        await admin.query(`INSERT INTO player_suspensions (player_id, scope, reason_code) VALUES ($1, 'social', 'spam')`, [QUINN]);
        for (const who of [PETE, SIONE, QUINN]) assert.equal((await report(who, "2024")).ok, true, `reporter ${who}`);
        // A cover is always the platform's to decide.
        assert.deepEqual((await rows(`SELECT DISTINCT queue FROM content_reports WHERE target_type = 'club_cover'`)).map((x) => x.queue), ["platform"]);
        // A deleted account (an account that is gone) has no standing to be found by a private club's rule either.
        await admin.query(`UPDATE tenants SET privacy = 'private' WHERE id = $1`, [club2]);
        assert.deepEqual(await report(TAMA, "2024"), NOT_FOUND, "a private club's cover, by someone outside");
      });
    });
  }
});
