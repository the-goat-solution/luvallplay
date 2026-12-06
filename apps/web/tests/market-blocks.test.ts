// Marketplace plan, Task 4 after review: blocking by a MARKETPLACE public id
// (lib/moderation/blocks.ts), so someone with the Marketplace and no Social
// can block, list and unblock. Against a real Postgres, with two clubs, once
// as the database owner (TENANT_SCOPE=off) and once as the app's role for
// one club (TENANT_SCOPE=enforce). Made-up people only.
import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { randomBytes } from "node:crypto";
import pg from "pg";
import { MARKET_RULES_VERSION } from "@luvallplay/core/marketplace";
import { migrate } from "../scripts/db/migrate.mjs";
import { block, listBlocked, unblock } from "../lib/moderation/blocks.ts";
import { newPublicId } from "../lib/social/public-id.ts";
import { joinMarket } from "../lib/marketplace/members.ts";
import { createListing, type LockDb } from "../lib/marketplace/listings.ts";
import { browse } from "../lib/marketplace/browse.ts";
import { ask, listQuestions } from "../lib/marketplace/questions.ts";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `market_blocks_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");
const key = () => randomBytes(32).toString("base64");
const NOT_FOUND = { ok: false, code: "not_found" } as const;
const OK = { ok: true, value: null } as const;
const STORE = "https://teststore.public.blob.vercel-storage.com";

describe("blocking by a Marketplace public id", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const saved = { ...process.env };
  let admin: pg.Client;
  let database: typeof import("../lib/database.ts");
  let club2 = 0;
  // Seed accounts in Three Wolves (club 1): 3 Mia, 4 Pete, 5 Quinn, 6 Rua, 7 Sione (also in club 2), 8 Tama, 25 deleted.
  const MIA = 3;
  const PETE = 4;
  const QUINN = 5;
  const RUA = 6;
  const SIONE = 7;
  const TAMA = 8;
  const DELETED = 25;
  // Hanoi Smash (club 2) only.
  let LINH = 0;
  const KEYS = { CONTACT_INDEX_KEYS: `i1:${key()}` };
  // The Marketplace open everywhere; Social nowhere (no social rows, and the deployment's switch closed).
  const ON = { MARKET_AVAILABILITY: "available", ...KEYS };
  const opt = { env: ON };
  // The deployment lets club 1 alone have the Marketplace.
  const PILOT = { env: { MARKET_PILOT_TENANTS: "1", ...KEYS } };
  // With Social open too.
  const BOTH = { env: { ...ON, SOCIAL_AVAILABILITY: "available" } };
  const rows = async (text: string, params: unknown[] = []) => (await admin.query(text, params)).rows;
  const moduleOn = (clubId: number, module: "marketplace" | "social", on = true) =>
    admin.query(`INSERT INTO tenant_modules (tenant_id, module_id, enabled) VALUES ($1, $2, $3) ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = EXCLUDED.enabled`, [clubId, module, on]);
  const marketIds = new Map<number, string>();
  const mid = (playerId: number) => marketIds.get(playerId)!;
  const socialIds = new Map<number, string>();
  const sid = (playerId: number) => socialIds.get(playerId)!;
  async function socialProfile(playerId: number, displayName: string, visibility: "club" | "everyone" = "club") {
    const publicId = newPublicId();
    await admin.query(
      `INSERT INTO social_profiles (player_id, public_id, display_name, visibility, adult_confirmed_at, rules_version) VALUES ($1, $2, $3, $4, now(), '2026-12')`,
      [playerId, publicId, displayName, visibility],
    );
    socialIds.set(playerId, publicId);
  }
  let n = 0;
  async function photo(playerId: number) {
    const url = `${STORE}/market-photos/${playerId}/${++n}-d.jpg`;
    const r = await rows(
      `INSERT INTO player_photos (tenant_id, player_id, purpose, status, original_url, display_url, thumb_url, width, height, bytes)
       VALUES (1, $1, 'market', 'approved', $2, $2, $2, 1200, 800, 1000) RETURNING id`,
      [playerId, url],
    );
    return Number(r[0].id);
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
    await admin.query(`UPDATE tenants SET sports = '{badminton,pickleball}' WHERE slug = 'three-wolves'`);
    club2 = (
      await admin.query(
        `INSERT INTO tenants (slug, name, status, country, region, timezone, currency, languages, sports, payment_mode, incorporated, stripe_status, bank_details, theme, terms)
         SELECT 'hanoi-smash', 'Hanoi Smash', status, 'VN', 'han', 'Asia/Ho_Chi_Minh', 'VND', languages, '{badminton}', payment_mode, incorporated, 'none', '{}'::jsonb, theme, terms FROM tenants WHERE slug = 'three-wolves' RETURNING id`,
      )
    ).rows[0].id;
    LINH = Number((await admin.query(`INSERT INTO players (email, first_name, last_name) VALUES ('linh@hanoi.test', 'Linh', 'Nguyen') RETURNING id`)).rows[0].id);
    await admin.query(`INSERT INTO club_members (tenant_id, user_id, role, status) VALUES ($1, $2, 'member', 'active'), ($1, $3, 'member', 'active')`, [club2, SIONE, LINH]);
    process.env.POSTGRES_URL = urlFor(NAME);
    process.env.DATABASE_DRIVER = "postgres";
    process.env.TENANT_SLUG = "three-wolves";
    delete process.env.TENANT_SCOPE;
    delete process.env.APP_DATABASE_URL;
    delete process.env.CONTACT_KEKS;
    delete process.env.CONTACT_INDEX_KEYS;
    delete process.env.PII_READS;
    delete process.env.MARKET_AVAILABILITY;
    delete process.env.MARKET_PILOT_TENANTS;
    delete process.env.SOCIAL_AVAILABILITY;
    delete process.env.SOCIAL_PILOT_TENANTS;
    delete process.env.VERCEL_ENV;
    delete process.env.MODERATION_KEKS;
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
      let db: LockDb;
      async function join(playerId: number, displayName: string) {
        const r = await joinMarket(db, playerId, { adultConfirmed: true, rulesVersion: MARKET_RULES_VERSION, displayName }, opt);
        assert.ok(r.ok, JSON.stringify(r));
        marketIds.set(playerId, r.value.publicId);
      }
      async function list(sellerId: number, title = "Yonex Astrox 88D, 4U") {
        const r = await createListing(
          db,
          sellerId,
          { clubId: 1, title, description: "Restrung in October.", priceMinor: 12000, category: "racquets", condition: "good", sport: "badminton", city: "Wellington", photoIds: [await photo(sellerId)] },
          opt,
        );
        assert.ok(r.ok, JSON.stringify(r));
        return r.value.id;
      }
      const blocks = async () => (await rows(`SELECT blocker_id, blocked_id FROM user_blocks ORDER BY 1, 2`)).map((r) => `${r.blocker_id}>${r.blocked_id}`);

      before(async () => {
        await database.closeDatabase();
        process.env.TENANT_SCOPE = mode;
        db = { query: (text, params) => database.sql.query(text, params), connect: () => database.sql.connect() } as LockDb;
      });
      beforeEach(async () => {
        await admin.query(
          `TRUNCATE social_post_photos, market_notices, market_contact_reveals, market_commitments, market_questions, market_listing_photos, market_listings, market_members, user_blocks, player_suspensions, social_follows, social_kudos, social_comments, social_posts, social_profiles CASCADE`,
        );
        await admin.query(`DELETE FROM player_photos WHERE purpose = 'market'`);
        await admin.query(`DELETE FROM tenant_modules WHERE module_id IN ('marketplace', 'social')`);
        marketIds.clear();
        socialIds.clear();
        await moduleOn(1, "marketplace");
        await moduleOn(club2, "marketplace");
        await join(MIA, "Mia Sells");
        await join(PETE, "Pete Buys");
        await join(QUINN, "Quinn Q");
        await join(LINH, "Linh Hanoi");
      });

      test("a Marketplace-only person blocks by a market public id; again is the same answer", async () => {
        assert.deepEqual(await block(db, MIA, mid(PETE), opt), OK);
        assert.deepEqual(await blocks(), [`${MIA}>${PETE}`]);
        assert.deepEqual(await block(db, MIA, mid(PETE), opt), OK, "again");
        assert.deepEqual(await blocks(), [`${MIA}>${PETE}`]);
        // Club mates under the deployment's switch too.
        assert.deepEqual(await block(db, QUINN, mid(MIA), PILOT), OK);
        assert.deepEqual(await blocks(), [`${MIA}>${PETE}`, `${QUINN}>${MIA}`]);
      });

      test("a missing, malformed or out-of-club market id answers exactly like a missing Social id", async () => {
        // Linh is in club 2 only: never in a club with Mia.
        assert.deepEqual(await block(db, MIA, mid(LINH), opt), NOT_FOUND);
        assert.deepEqual(await block(db, LINH, mid(MIA), opt), NOT_FOUND);
        // Sione shares club 2 with her, but only while the deployment and the club both have the Marketplace there.
        await join(SIONE, "Sione S");
        assert.deepEqual(await block(db, SIONE, mid(LINH), PILOT), NOT_FOUND, "club 2 isn't on the pilot list");
        await moduleOn(club2, "marketplace", false);
        assert.deepEqual(await block(db, SIONE, mid(LINH), opt), NOT_FOUND, "club 2's own switch is off");
        await moduleOn(club2, "marketplace");
        assert.deepEqual(await blocks(), []);
        assert.deepEqual(await block(db, SIONE, mid(LINH), opt), OK, "both on: allowed");
        await admin.query(`TRUNCATE user_blocks`);
        for (const bad of [newPublicId(), "", "nope", `${mid(PETE)}'`, String(PETE), null, undefined, 12]) assert.deepEqual(await block(db, MIA, bad, opt), NOT_FOUND, String(bad));
        assert.deepEqual(await block(db, MIA, mid(MIA), opt), NOT_FOUND, "yourself");
        // A deleted account, whatever its membership row still says.
        await admin.query(`INSERT INTO market_members (player_id, public_id, display_name, adult_confirmed_at, rules_version) VALUES ($1, $2, 'Gone', now(), $3)`, [DELETED, "Gone12345678", MARKET_RULES_VERSION]);
        await admin.query(`INSERT INTO club_members (tenant_id, user_id, role, status) VALUES (1, $1, 'member', 'active') ON CONFLICT DO NOTHING`, [DELETED]);
        assert.deepEqual(await block(db, MIA, "Gone12345678", opt), NOT_FOUND);
        // Someone with no club with the Marketplace at all.
        await admin.query(`DELETE FROM tenant_modules WHERE module_id = 'marketplace' AND tenant_id = 1`);
        assert.deepEqual(await block(db, MIA, mid(PETE), opt), NOT_FOUND);
        assert.deepEqual(await blocks(), [], "every refusal wrote nothing");
      });

      test("out of club but interacted (a question or a commitment, either way round), or already blocked: allowed", async () => {
        const id = await list(MIA);
        // Linh asked on Mia's listing (while she could see it): either may now block the other.
        await admin.query(`INSERT INTO market_questions (listing_id, asker_id, body) VALUES ($1, $2, 'Still for sale?')`, [id, LINH]);
        assert.deepEqual(await block(db, MIA, mid(LINH), PILOT), OK, "the asker of a question on her listing");
        assert.deepEqual(await block(db, LINH, mid(MIA), PILOT), OK, "the seller of a listing she asked on");
        await admin.query(`TRUNCATE user_blocks, market_questions`);
        await admin.query(`INSERT INTO market_commitments (listing_id, buyer_id, terms_version, email_share_consented_at) VALUES ($1, $2, 1, now())`, [id, LINH]);
        assert.deepEqual(await block(db, MIA, mid(LINH), PILOT), OK, "a buyer who committed to her listing");
        assert.deepEqual(await block(db, LINH, mid(MIA), PILOT), OK, "the seller of a listing she committed to");
        // Already blocked: the same answer, whatever has changed since.
        await admin.query(`TRUNCATE user_blocks, market_commitments`);
        await admin.query(`INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [MIA, LINH]);
        assert.deepEqual(await block(db, MIA, mid(LINH), PILOT), OK);
        // Someone else's interaction doesn't count.
        await admin.query(`INSERT INTO market_questions (listing_id, asker_id, body) VALUES ($1, $2, 'Still for sale?')`, [id, LINH]);
        assert.deepEqual(await block(db, PETE, mid(LINH), PILOT), NOT_FOUND);
      });

      test("after a block by market id, each disappears from the other's browse, and their questions vanish both ways", async () => {
        const mias = await list(MIA, "Mia's racquet");
        const petes = await list(PETE, "Pete's racquet");
        const quinns = await list(QUINN, "Quinn's racquet");
        const titles = async (viewer: number) => (await browse(db, viewer, {}, opt)).listings.map((l) => l.title).sort();
        assert.deepEqual(await titles(MIA), ["Mia's racquet", "Pete's racquet", "Quinn's racquet"]);
        const fromPete = await ask(db, PETE, quinns, "Is the grip new?", opt);
        const fromMia = await ask(db, MIA, quinns, "Any cracks?", opt);
        assert.ok(fromPete.ok && fromMia.ok);
        const bodies = async (viewer: number) => {
          const r = await listQuestions(db, viewer, quinns, opt);
          return r.ok ? r.value.map((q) => q.body) : r.code;
        };
        assert.deepEqual(await bodies(MIA), ["Is the grip new?", "Any cracks?"]);

        assert.deepEqual(await block(db, MIA, mid(PETE), opt), OK);
        assert.deepEqual(await titles(MIA), ["Mia's racquet", "Quinn's racquet"]);
        assert.deepEqual(await titles(PETE), ["Pete's racquet", "Quinn's racquet"]);
        assert.deepEqual(await bodies(MIA), ["Any cracks?"]);
        assert.deepEqual(await bodies(PETE), ["Is the grip new?"]);
        assert.deepEqual(await bodies(QUINN), ["Is the grip new?", "Any cracks?"], "a third person still sees both");
        assert.deepEqual(await ask(db, PETE, mias, "Hello?", opt), NOT_FOUND);
        assert.deepEqual(await ask(db, MIA, petes, "Hello?", opt), NOT_FOUND);
      });

      test("a Marketplace-only person lists and unblocks by market id; never a Social id or name, never a real name", async () => {
        // Pete has Social as well; Mia doesn't.
        await moduleOn(1, "social");
        await socialProfile(PETE, "Pete on Social", "everyone");
        assert.deepEqual(await block(db, MIA, mid(PETE), BOTH), OK);
        const listed = await listBlocked(db, MIA, BOTH);
        assert.deepEqual(listed.map((b) => [b.publicId, b.displayName]), [[mid(PETE), "Pete Buys"]]);
        assert.deepEqual(Object.keys(listed[0]).sort(), ["blockedAt", "displayName", "publicId"]);
        const text = JSON.stringify(listed);
        for (const secret of [sid(PETE), "Pete on Social", "Golden", "golden.test", `:${PETE},`, `:${PETE}}`]) assert.ok(!text.includes(secret), secret);
        // A block she made when she had Social, of someone with no market identity: nothing she may see, so not listed.
        await socialProfile(TAMA, "Tama on Social", "everyone");
        await admin.query(`INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [MIA, TAMA]);
        assert.deepEqual((await listBlocked(db, MIA, BOTH)).map((b) => b.publicId), [mid(PETE)]);
        assert.ok(!JSON.stringify(await listBlocked(db, MIA, BOTH)).includes("Tama"));

        assert.deepEqual(await unblock(db, MIA, mid(PETE)), OK);
        assert.deepEqual(await blocks(), [`${MIA}>${TAMA}`]);
        assert.deepEqual((await listBlocked(db, MIA, BOTH)).length, 0);
        for (const id of [mid(PETE), mid(QUINN), newPublicId(), "nope", null]) assert.deepEqual(await unblock(db, MIA, id), OK, String(id));
        // Someone out of reach can still be unblocked by market id.
        await admin.query(`INSERT INTO user_blocks (blocker_id, blocked_id, blocked_via) VALUES ($1, $2, 'market')`, [MIA, LINH]);
        assert.deepEqual((await listBlocked(db, MIA, PILOT)).map((b) => b.displayName), ["Linh Hanoi"]);
        assert.deepEqual(await unblock(db, MIA, mid(LINH)), OK);
        assert.deepEqual(await blocks(), [`${MIA}>${TAMA}`]);
      });

      test("a person with both sees sensible names: Social's for someone reachable on Social, the market's for a block from the Marketplace", async () => {
        await moduleOn(1, "social");
        await moduleOn(club2, "social");
        await socialProfile(MIA, "Mia on Social");
        await socialProfile(PETE, "Pete on Social"); // both, a club mate on Social
        await socialProfile(TAMA, "Tama on Social"); // Social only
        await socialProfile(LINH, "Linh on Social"); // both, but not someone Mia can see on Social (club 2, `club`)
        const id = await list(MIA);
        await admin.query(`INSERT INTO market_questions (listing_id, asker_id, body) VALUES ($1, $2, 'Still for sale?')`, [id, LINH]);
        assert.deepEqual(await block(db, MIA, sid(PETE), BOTH), OK);
        assert.deepEqual(await block(db, MIA, sid(TAMA), BOTH), OK);
        assert.deepEqual(await block(db, MIA, mid(QUINN), BOTH), OK); // market only
        assert.deepEqual(await block(db, MIA, mid(LINH), { env: { ...PILOT.env, SOCIAL_AVAILABILITY: "available" } }), OK);
        const named = Object.fromEntries((await listBlocked(db, MIA, BOTH)).map((b) => [b.displayName, b.publicId]));
        assert.deepEqual(named, { "Pete on Social": sid(PETE), "Tama on Social": sid(TAMA), "Quinn Q": mid(QUINN), "Linh Hanoi": mid(LINH) });
        // Unblocking by either kind of id.
        assert.deepEqual(await unblock(db, MIA, mid(PETE)), OK);
        assert.deepEqual(await unblock(db, MIA, sid(LINH)), OK);
        assert.deepEqual(await blocks(), [`${MIA}>${QUINN}`, `${MIA}>${TAMA}`]);
        // Rua has neither a Social profile nor a market id: never listed with anything.
        await admin.query(`INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [MIA, RUA]);
        assert.equal((await listBlocked(db, MIA, BOTH)).length, 2);
      });

      test("a block made by Marketplace id is listed by that id only, even when the blocker can reach the person on Social (security review M2)", async () => {
        await moduleOn(1, "social");
        await socialProfile(MIA, "Mia on Social");
        await socialProfile(PETE, "Pete on Social", "everyone"); // a club mate Mia can see on Social
        const via = async () => (await rows(`SELECT blocked_via FROM user_blocks WHERE blocker_id = $1 AND blocked_id = $2`, [MIA, PETE])).map((r) => r.blocked_via);
        assert.deepEqual(await block(db, MIA, mid(PETE), BOTH), OK);
        assert.deepEqual(await via(), ["market"]);
        const listed = await listBlocked(db, MIA, BOTH);
        assert.deepEqual(listed.map((b) => [b.publicId, b.displayName]), [[mid(PETE), "Pete Buys"]]);
        for (const secret of [sid(PETE), "Pete on Social"]) assert.ok(!JSON.stringify(listed).includes(secret), secret);
        // Blocking again by the Social id changes nothing: the block keeps the identity it was made with.
        assert.deepEqual(await block(db, MIA, sid(PETE), BOTH), OK);
        assert.deepEqual(await via(), ["market"]);
        assert.deepEqual((await listBlocked(db, MIA, BOTH)).map((b) => b.publicId), [mid(PETE)]);
        // Social's data download doesn't name him either: the block wasn't made there.
        const { exportSocial } = await import("../lib/social/data-rights.ts");
        const exported = await exportSocial(db, MIA, BOTH);
        assert.deepEqual(exported.blocked, []);
        // Unblocking by either id still lifts it.
        assert.deepEqual(await unblock(db, MIA, sid(PETE)), OK);
        assert.deepEqual(await blocks(), []);

        // The other way round: made by the Social id, listed by the Social id, never the market one.
        assert.deepEqual(await block(db, MIA, sid(PETE), BOTH), OK);
        assert.deepEqual(await via(), ["social"]);
        assert.deepEqual(await block(db, MIA, mid(PETE), BOTH), OK);
        assert.deepEqual(await via(), ["social"]);
        const social = await listBlocked(db, MIA, BOTH);
        assert.deepEqual(social.map((b) => [b.publicId, b.displayName]), [[sid(PETE), "Pete on Social"]]);
        for (const secret of [mid(PETE), "Pete Buys"]) assert.ok(!JSON.stringify(social).includes(secret), secret);
        assert.deepEqual((await exportSocial(db, MIA, BOTH)).blocked.map((b) => b.publicId), [sid(PETE)]);
        // A Social block isn't listed by the market id when the blocker has lost Social: nothing, as before.
        assert.deepEqual((await listBlocked(db, MIA, opt)).map((b) => b.publicId), []);
        assert.deepEqual(await unblock(db, MIA, mid(PETE)), OK);
        assert.deepEqual(await blocks(), []);
      });
    });
  }
});
