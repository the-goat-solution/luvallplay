// Marketplace v2: trades and trade ratings (lib/marketplace/trades.ts,
// trade-notify.ts, profile.ts; migration 0069_market_v2), delivery options,
// ten photos, the one search field and the seller filter (browse.ts,
// listings.ts), and what deleting an account does to them (data-rights.ts).
// Against a real Postgres, with two clubs, once as the database owner
// (TENANT_SCOPE=off) and once as the app's role for one club
// (TENANT_SCOPE=enforce). Made-up people only.
import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { randomBytes } from "node:crypto";
import pg from "pg";
import { MARKET_LIMITS, MARKET_RULES_VERSION, TRADE_LIMITS } from "@luvallplay/core/marketplace";
import { NOTICE_TYPES } from "@luvallplay/core/notices";
import { migrate } from "../scripts/db/migrate.mjs";
import { suspend } from "../lib/moderation/suspensions.ts";
import { fileReport } from "../lib/moderation/reports.ts";
import { act, clubQueue, platformQueue } from "../lib/moderation/queue.ts";
import { clubTradeRatings } from "../lib/marketplace/club.ts";
import { moderationSeal } from "../lib/moderation/seal.ts";
import type { NotifyInput } from "../lib/notify-player.ts";
import { joinMarket } from "../lib/marketplace/members.ts";
import { createListing, markSold, removeListing, updateListing, type LockDb } from "../lib/marketplace/listings.ts";
import { browse, getListing } from "../lib/marketplace/browse.ts";
import { commit, confirmBuyer, releaseBuyer, withdraw } from "../lib/marketplace/commitments.ts";
import { myListings } from "../lib/marketplace/mine.ts";
import { exportMarket, forgetMarket } from "../lib/marketplace/data-rights.ts";
import { marketPublicIdOfSocial, memberProfile, memberRatingsPage, myProfile } from "../lib/marketplace/profile.ts";
import { tellAboutTrade } from "../lib/marketplace/trade-notify.ts";
import { confirmTrade, disputeTrade, editTradeRating, getTrade, listTrades, rateTrade, settleTrades, tradeOpenedBy, tradesOfListings } from "../lib/marketplace/trades.ts";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `market_trades_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");
const key = () => randomBytes(32).toString("base64");
const NOT_FOUND = { ok: false, code: "not_found" } as const;
const NOT_OPEN = { ok: false, code: "not_open" } as const;
const STORE = "https://teststore.public.blob.vercel-storage.com";

describe("the Marketplace's trades, trade ratings, delivery options and search", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const saved = { ...process.env };
  let admin: pg.Client;
  let database: typeof import("../lib/database.ts");
  let club2 = 0;
  let LINH = 0;
  // Seed accounts in Three Wolves (club 1): 1 Olivia (owner), 2 Adam (admin), 3 Mia, 4 Pete, 5 Quinn, 7 Sione (also in club 2), 8 Tama.
  const ADAM = 2;
  const MIA = 3;
  const PETE = 4;
  const QUINN = 5;
  const SIONE = 7;
  const TAMA = 8;
  const KEYS = { CONTACT_INDEX_KEYS: `i1:${key()}`, MODERATION_KEKS: `m1:${key()}` };
  const ON = { MARKET_AVAILABILITY: "available", ...KEYS };
  const opt = { env: ON };
  const seal = moderationSeal(KEYS);
  const rows = async (text: string, params: unknown[] = []) => (await admin.query(text, params)).rows;
  const marketOn = (clubId: number) =>
    admin.query(`INSERT INTO tenant_modules (tenant_id, module_id, enabled) VALUES ($1, 'marketplace', true) ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = true`, [clubId]);
  let n = 0;
  async function photo(playerId: number, status = "approved", clubId = 1) {
    const url = `${STORE}/market-photos/${playerId}/${++n}-d.jpg`;
    const r = await rows(
      `INSERT INTO player_photos (tenant_id, player_id, purpose, status, original_url, display_url, thumb_url, width, height, bytes)
       VALUES ($3, $1, 'market', $4, $2, $2, $2, 1600, 1200, 1000) RETURNING id`,
      [playerId, url, clubId, status],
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
    await admin.query(`INSERT INTO club_members (tenant_id, user_id, role, status) VALUES ($1, $2, 'member', 'active')`, [club2, SIONE]);
    // Someone in club 2 only.
    LINH = Number((await admin.query(`INSERT INTO players (email, first_name, last_name) VALUES ('linh@trades.test', 'Linh', 'Tran') RETURNING id`)).rows[0].id);
    await admin.query(`INSERT INTO club_members (tenant_id, user_id, role, status) VALUES ($1, $2, 'member', 'active')`, [club2, LINH]);
    process.env.POSTGRES_URL = urlFor(NAME);
    process.env.DATABASE_DRIVER = "postgres";
    process.env.TENANT_SLUG = "three-wolves";
    delete process.env.TENANT_SCOPE;
    delete process.env.APP_DATABASE_URL;
    delete process.env.CONTACT_KEKS;
    delete process.env.PII_READS;
    delete process.env.MARKET_PILOT_TENANTS;
    delete process.env.VERCEL_ENV;
    // The report loaders read the deployment's own switches.
    process.env.MARKET_AVAILABILITY = "available";
    process.env.CONTACT_INDEX_KEYS = KEYS.CONTACT_INDEX_KEYS;
    process.env.MODERATION_KEKS = KEYS.MODERATION_KEKS;
    process.env.RESEND_API_KEY = "re_captured_never_sent";
    process.env.EMAIL_FROM = "Club <club@trades.test>";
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

  test("0069: two platform tables the app's role can use; the database refuses what the rules refuse", async () => {
    for (const t of ["market_trades", "market_trade_ratings"]) {
      const r = (await rows(`SELECT c.relrowsecurity AS rls, EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'tenant_id') AS tenant FROM pg_class c WHERE c.relname = $1`, [t]))[0];
      assert.deepEqual(r, { rls: false, tenant: false }, t);
      for (const p of ["SELECT", "INSERT", "UPDATE", "DELETE"]) assert.equal((await rows(`SELECT has_table_privilege('luvallplay_app', $1, $2) AS ok`, [t, p]))[0].ok, true, `${t} ${p}`);
    }
    assert.equal((await rows(`SELECT has_function_privilege('luvallplay_app', 'market_photo_files(bigint[], integer)', 'EXECUTE') AS ok`))[0].ok, true);
    assert.equal((await rows(`SELECT has_function_privilege('public', 'market_photo_files(bigint[], integer)', 'EXECUTE') AS ok`))[0].ok, false);
    const t = Number((await rows(`INSERT INTO market_trades (seller_id, buyer_id, club_id, confirm_by) VALUES (3, 4, 1, now() + interval '7 days') RETURNING id`))[0].id);
    await assert.rejects(admin.query(`INSERT INTO market_trades (seller_id, buyer_id, club_id, confirm_by) VALUES (3, 3, 1, now() + interval '7 days')`), /market_trades_parties_check/);
    await assert.rejects(admin.query(`UPDATE market_trades SET status = 'completed' WHERE id = $1`, [t]), /market_trades_completed_check/);
    await assert.rejects(admin.query(`UPDATE market_trades SET status = 'done' WHERE id = $1`, [t]), /market_trades_status_check/);
    await assert.rejects(admin.query(`INSERT INTO market_trade_ratings (trade_id, rater_role, rater_id, ratee_id, stars) VALUES ($1, 'buyer', 4, 3, 6)`, [t]), /market_trade_ratings_stars_check/);
    await assert.rejects(admin.query(`INSERT INTO market_trade_ratings (trade_id, rater_role, rater_id, ratee_id, stars) VALUES ($1, 'buyer', 4, 4, 5)`, [t]), /market_trade_ratings_self_check/);
    await assert.rejects(admin.query(`INSERT INTO market_trade_ratings (trade_id, rater_role, rater_id, ratee_id, stars, comment) VALUES ($1, 'buyer', 4, 3, 5, $2)`, [t, "x".repeat(301)]), /market_trade_ratings_comment_check/);
    await admin.query(`INSERT INTO market_trade_ratings (trade_id, rater_role, rater_id, ratee_id, stars) VALUES ($1, 'buyer', 4, 3, 5)`, [t]);
    await assert.rejects(admin.query(`INSERT INTO market_trade_ratings (trade_id, rater_role, rater_id, ratee_id, stars) VALUES ($1, 'buyer', 4, 3, 1)`, [t]), /market_trade_ratings_trade_role_key/);
    await assert.rejects(admin.query(`INSERT INTO market_listing_photos (listing_id, photo_id, position) VALUES (1, 1, 11)`), /market_listing_photos_position_check|foreign key/);
    await admin.query(`DELETE FROM market_trades WHERE id = $1`, [t]);
    assert.equal((await rows(`SELECT count(*)::int AS n FROM market_trade_ratings`))[0].n, 0, "ratings go with their trade");
    // The four notices exist, with icons the app has (tests/notice-registry.test.ts checks the icons).
    for (const type of ["tradeConfirm", "tradeRate", "tradeRated", "tradeDisputed"] as const) assert.equal(NOTICE_TYPES[type].kind, "social");
  });

  for (const mode of ["off", "enforce"] as const) {
    describe(`TENANT_SCOPE=${mode}`, () => {
      let db: LockDb;
      async function join(playerId: number, displayName = `Person ${playerId}`) {
        const r = await joinMarket(db, playerId, { adultConfirmed: true, rulesVersion: MARKET_RULES_VERSION, displayName }, opt);
        assert.equal(r.ok, true, JSON.stringify(r));
      }
      const item = (photoIds: number[], more: Record<string, unknown> = {}) => ({
        clubId: 1,
        title: "Yonex Astrox 88D, 4U",
        description: "Restrung in October.",
        priceMinor: 12000,
        category: "racquets",
        condition: "good",
        sport: "badminton",
        city: "Wellington",
        photoIds,
        ...more,
      });
      async function list(sellerId: number, more: Record<string, unknown> = {}) {
        const r = await createListing(db, sellerId, item([await photo(sellerId)], more), opt);
        assert.equal(r.ok, true, JSON.stringify(r));
        return r.ok ? r.value.id : 0;
      }
      /** A listing of `seller` sold to `buyer`, the buyer confirmed first: its trade's id. */
      async function sale(sellerId: number, buyerId: number, more: Record<string, unknown> = {}) {
        const listingId = await list(sellerId, more);
        const c = await commit(db, buyerId, listingId, { termsVersion: 1, consentToShareEmail: true }, opt);
        assert.ok(c.ok, JSON.stringify(c));
        assert.deepEqual(await confirmBuyer(db, sellerId, c.value.id, opt), { ok: true, value: null });
        assert.deepEqual(await markSold(db, sellerId, listingId, opt), { ok: true, value: null });
        const tradeId = await tradeOpenedBy(db, sellerId, listingId);
        assert.ok(tradeId, "a trade was opened");
        return { listingId, tradeId: tradeId!, commitmentId: c.value.id };
      }
      /** A completed trade: the buyer said they received it. */
      async function done(sellerId: number, buyerId: number) {
        const s = await sale(sellerId, buyerId);
        const r = await confirmTrade(db, buyerId, s.tradeId, opt);
        assert.ok(r.ok, JSON.stringify(r));
        return s;
      }
      const trade = async (viewer: number, id: number) => {
        const r = await getTrade(db, viewer, id, opt);
        assert.ok(r.ok, JSON.stringify(r));
        return r.value;
      };
      const publicIdOf = async (id: number) => String((await rows(`SELECT public_id FROM market_members WHERE player_id = $1`, [id]))[0].public_id);
      const summary = async (viewer: number, of: number) => {
        const r = await memberProfile(db, viewer, await publicIdOf(of), opt);
        assert.ok(r.ok, JSON.stringify(r));
        return r.value;
      };
      const ratingRows = () => rows(`SELECT trade_id::int, rater_role, rater_id, ratee_id, stars::int, comment, state, published_at IS NOT NULL AS published FROM market_trade_ratings ORDER BY id`);
      /** The notices one event makes, captured instead of sent. */
      async function told(event: Parameters<typeof tellAboutTrade>[1]) {
        const sent: { to: number; input: NotifyInput }[] = [];
        await tellAboutTrade(db, event, { env: ON, clubName: () => "Three Wolves", notify: async (to, input) => void sent.push({ to, input }) });
        return sent;
      }

      before(async () => {
        await database.closeDatabase();
        process.env.TENANT_SCOPE = mode;
        db = { query: (text, params) => database.sql.query(text, params), connect: () => database.sql.connect() } as LockDb;
      });
      beforeEach(async () => {
        await admin.query(
          `TRUNCATE market_trade_ratings, market_trades, market_notices, market_contact_reveals, market_commitments, market_questions, market_listing_photos, market_listings, market_members, user_blocks, player_suspensions, moderation_evidence, moderation_actions, content_reports CASCADE`,
        );
        await admin.query(`TRUNCATE social_follows, social_profiles CASCADE`);
        await admin.query(`DELETE FROM player_photos WHERE purpose = 'market'`);
        await admin.query(`DELETE FROM tenant_modules WHERE module_id = 'marketplace'`);
        await admin.query(`UPDATE players SET deleted_at = NULL WHERE id IN (3, 4, 5, 7, 8, $1)`, [LINH]);
        await marketOn(1);
        await marketOn(club2);
        await join(MIA, "Mia Wolfe");
        await join(PETE, "Pete Rangi");
        await join(QUINN, "Quinn");
        await join(SIONE, "Sione Tau");
        await join(TAMA, "Tama Ihaka");
        await join(LINH, "Linh Tran");
      });

      // ── Delivery options, photos, search, the seller filter ──────────────

      test("delivery options: at least one, any combination, saved in one order; an older app's listing gets pick-up and meetup", async () => {
        const ph = await photo(MIA);
        const made = await createListing(db, MIA, item([ph]), opt);
        assert.ok(made.ok);
        assert.deepEqual(made.value.deliveryOptions, ["pickup", "meetup"], "left out: the default");
        assert.deepEqual(await createListing(db, MIA, item([await photo(MIA)], { deliveryOptions: [] }), opt), { ok: false, code: "delivery_required" });
        for (const bad of [["post"], ["delivery", "DROP TABLE"], "delivery", [1], ["delivery", "delivery", "pickup", "meetup", "x"]]) {
          assert.deepEqual(await createListing(db, MIA, item([await photo(MIA)], { deliveryOptions: bad }), opt), { ok: false, code: "delivery_invalid" }, JSON.stringify(bad));
        }
        const all = await createListing(db, MIA, item([await photo(MIA)], { deliveryOptions: ["meetup", "delivery", "pickup", "delivery"] }), opt);
        assert.ok(all.ok);
        assert.deepEqual(all.value.deliveryOptions, ["delivery", "pickup", "meetup"], "one order, no repeats");
        assert.deepEqual((await rows(`SELECT delivery_options FROM market_listings WHERE id = $1`, [all.value.id]))[0].delivery_options, ["delivery", "pickup", "meetup"]);
        // On the card, on the listing, on "mine".
        assert.deepEqual((await browse(db, PETE, {}, opt)).listings.find((l) => l.id === all.value.id)?.deliveryOptions, ["delivery", "pickup", "meetup"]);
        const seen = await getListing(db, PETE, all.value.id, opt);
        assert.ok(seen.ok);
        assert.deepEqual(seen.value.deliveryOptions, ["delivery", "pickup", "meetup"]);
        assert.deepEqual((await myListings(db, MIA, opt)).find((l) => l.id === all.value.id)?.deliveryOptions, ["delivery", "pickup", "meetup"]);
        // The database's own backstop.
        await assert.rejects(admin.query(`UPDATE market_listings SET delivery_options = '{}' WHERE id = $1`, [all.value.id]), /market_listings_delivery_options_check/);
        await assert.rejects(admin.query(`UPDATE market_listings SET delivery_options = '{pickup,delivery}' WHERE id = $1`, [all.value.id]), /market_listings_delivery_options_check/);
        await assert.rejects(admin.query(`UPDATE market_listings SET delivery_options = '{courier}' WHERE id = $1`, [all.value.id]), /market_listings_delivery_options_check/);
      });

      test("delivery options and the terms: taking an option away withdraws waiting buyers; adding one doesn't", async () => {
        const id = await list(MIA, { deliveryOptions: ["delivery", "pickup"] });
        const c = await commit(db, PETE, id, { termsVersion: 1, consentToShareEmail: true }, opt);
        assert.ok(c.ok);
        const added = await updateListing(db, MIA, id, { deliveryOptions: ["delivery", "pickup", "meetup"] }, opt);
        assert.ok(added.ok, JSON.stringify(added));
        assert.equal(added.value.termsVersion, 1, "more ways to get it: nobody loses anything");
        assert.equal((await rows(`SELECT state FROM market_commitments WHERE id = $1`, [c.value.id]))[0].state, "requested");
        const removed = await updateListing(db, MIA, id, { deliveryOptions: ["pickup"] }, opt);
        assert.ok(removed.ok, JSON.stringify(removed));
        assert.equal(removed.value.termsVersion, 2, "the buyer may have wanted delivery");
        assert.deepEqual(removed.value.deliveryOptions, ["pickup"]);
        assert.equal((await rows(`SELECT state FROM market_commitments WHERE id = $1`, [c.value.id]))[0].state, "withdrawn");
        assert.deepEqual(await rows(`SELECT kind FROM market_notices WHERE player_id = $1 AND kind = 'terms_changed'`, [PETE]), [{ kind: "terms_changed" }]);
        assert.deepEqual(await updateListing(db, MIA, id, { deliveryOptions: [] }, opt), { ok: false, code: "delivery_required" });
        assert.deepEqual(await updateListing(db, MIA, id, { deliveryOptions: ["teleport"] }, opt), { ok: false, code: "delivery_invalid" });
      });

      test("photos: ten at most, in the seller's order, the first the cover, each with its size", async () => {
        assert.deepEqual(MARKET_LIMITS.photos, [1, 10]);
        const ids: number[] = [];
        for (let i = 0; i < 11; i++) ids.push(await photo(MIA));
        assert.deepEqual(await createListing(db, MIA, item(ids), opt), { ok: false, code: "too_many_photos" });
        const ten = ids.slice(0, 10).reverse();
        const made = await createListing(db, MIA, item(ten), opt);
        assert.ok(made.ok, JSON.stringify(made));
        assert.deepEqual(made.value.photos.map((p) => p.id), ten);
        assert.deepEqual(made.value.photos.map((p) => p.position), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
        assert.equal(made.value.photoCount, 10);
        const seen = await getListing(db, PETE, made.value.id, opt);
        assert.ok(seen.ok);
        assert.equal(seen.value.photos.length, 10);
        assert.ok(seen.value.photos.every((p) => p.url?.startsWith(STORE) && p.width === 1600 && p.height === 1200 && p.id === undefined));
        assert.deepEqual(seen.value.cover, { url: seen.value.photos[0].url, width: 1600, height: 1200 });
        assert.equal(seen.value.photoUrl, seen.value.photos[0].url);
        const card = (await browse(db, PETE, {}, opt)).listings.find((l) => l.id === made.value.id)!;
        assert.deepEqual(card.cover, seen.value.cover);
        assert.equal(card.photoCount, 10);
        // A new order is a new cover.
        const moved = await updateListing(db, MIA, made.value.id, { photoIds: [ten[3], ...ten.filter((_, i) => i !== 3)] }, opt);
        assert.ok(moved.ok);
        assert.equal(moved.value.photos[0].id, ten[3]);
        // A photo that waits for a check keeps the listing out of browse (and its file from everyone but the seller).
        const waiting = await photo(MIA, "needs_review");
        const held = await createListing(db, MIA, item([await photo(MIA), waiting]), opt);
        assert.ok(held.ok);
        assert.ok(!(await browse(db, PETE, {}, opt)).listings.some((l) => l.id === held.value.id));
        assert.deepEqual(await getListing(db, PETE, held.value.id, opt), NOT_FOUND);
        assert.equal(held.value.own?.photoCheck, "waiting");
        assert.equal(held.value.photos[1].state, "waiting");
      });

      test("search: one field for the name, the town and the price, in the listing's own currency", async () => {
        const racket = await list(MIA, { title: "Yonex Astrox 88D", priceMinor: 5000, city: "Wellington" });
        const shoes = await list(PETE, { title: "Court shoes, size 42", description: "Worn twice.", priceMinor: 9950, city: "Lower Hutt", category: "shoes" });
        const bag = await list(QUINN, { title: "Túi vợt Lining", description: "Còn mới", priceMinor: 15000, city: "Porirua", category: "bags" });
        const free = await list(TAMA, { title: "Old grips, free", priceMinor: 0, city: null, category: "strings_grips" });
        const look = async (text: string) => {
          const page = await browse(db, SIONE, { text }, opt);
          return page.listings.map((l) => l.id).sort((a, b) => a - b);
        };
        // Words: the title, the description, the town; accents or not.
        assert.deepEqual(await look("astrox"), [racket]);
        assert.deepEqual(await look("worn twice"), [shoes]);
        assert.deepEqual(await look("lower hutt"), [shoes]);
        assert.deepEqual(await look("porirua"), [bag]);
        assert.deepEqual(await look("tui vot"), [bag]);
        assert.deepEqual(await look("wellington yonex"), [racket], "every word, wherever it is");
        // A price: exact (the whole major unit), a range, under, over.
        assert.deepEqual(await look("50"), [racket]);
        assert.deepEqual(await look("$50"), [racket]);
        assert.deepEqual(await look("99"), [shoes], "99.50 is 99");
        assert.deepEqual(await look("50-100"), [racket, shoes]);
        assert.deepEqual(await look("50 - 100"), [racket, shoes]);
        assert.deepEqual(await look("under 100"), [racket, shoes, free]);
        assert.deepEqual(await look("<100"), [racket, shoes, free]);
        assert.deepEqual(await look("over 100"), [bag]);
        assert.deepEqual(await look(">= 150"), [bag]);
        assert.deepEqual(await look("0"), [free]);
        // Words and a price together.
        assert.deepEqual(await look("shoes under 100"), [shoes]);
        assert.deepEqual(await look("yonex under 40"), []);
        // A number among words is a word ("size 42"), not a price.
        assert.deepEqual(await look("size 42"), [shoes]);
        // What the field was read as, and what each card matched on.
        const page = await browse(db, SIONE, { text: "Shoes under 100" }, opt);
        assert.deepEqual(page.search, { words: ["shoes"], price: { min: null, max: 100 } });
        assert.deepEqual(page.listings[0].matched?.sort(), ["price", "title"]);
        const town = await browse(db, SIONE, { text: "porirua" }, opt);
        assert.deepEqual(town.listings[0].matched, ["city"]);
        assert.equal((await browse(db, SIONE, {}, opt)).search, null);
        assert.equal((await browse(db, SIONE, {}, opt)).listings[0].matched, undefined);
        // Nothing a person types reaches the query as SQL; too long a text is cut, not refused.
        assert.deepEqual(await look("'; DROP TABLE market_listings; --"), []);
        assert.deepEqual(await look("%%%"), []);
        assert.deepEqual(await look(`${"astrox".padEnd(100)}${"zzz ".repeat(100)}`), [racket], "only the first 100 characters are read");
        assert.equal((await rows(`SELECT count(*)::int AS n FROM market_listings`))[0].n, 4);
        // Paging keeps the search.
        const first = await browse(db, SIONE, { text: "under 1000" }, { ...opt, limit: 3 });
        assert.equal(first.listings.length, 3);
        const second = await browse(db, SIONE, { text: "under 1000", ...first.next! }, { ...opt, limit: 3 });
        assert.equal(second.listings.length, 1);
        assert.equal(second.next, null);
      });

      test("search prices are per currency: 50 in a club that prices in đồng is 50 đồng, never 5,000", async () => {
        // Written as the owner would: under enforce the app can't file a photo under another club.
        const ph = await photo(LINH, "approved", club2);
        const vn = Number(
          (
            await rows(
              `INSERT INTO market_listings (seller_player_id, club_id, sport, category, condition, title, search_text, price_minor, currency, city, status, expires_at)
               VALUES ($1, $2, 'badminton', 'racquets', 'good', 'Vợt Yonex cũ', 'vot yonex cu', 350000, 'VND', 'Hà Nội', 'active', now() + interval '30 days') RETURNING id`,
              [LINH, club2],
            )
          )[0].id,
        );
        await admin.query(`INSERT INTO market_listing_photos (listing_id, position, photo_id) VALUES ($1, 1, $2)`, [vn, ph]);
        const nz = await list(MIA, { priceMinor: 35000 });
        const ids = async (text: string) => (await browse(db, SIONE, { text }, opt)).listings.map((l) => l.id).sort((a, b) => a - b);
        assert.deepEqual(await ids("350000"), [vn], "VND has no minor unit");
        assert.deepEqual(await ids("350k"), [vn]);
        assert.deepEqual(await ids("350"), [nz], "NZD: 350.00");
        assert.deepEqual(await ids("ha noi"), [vn]);
        assert.deepEqual(await ids("under 400"), [nz], "under 400 đồng is nothing; under 400 dollars is the racket");
      });

      test("the seller filter: one member's listings, by the rules of browse; nobody the viewer couldn't see", async () => {
        const a = await list(MIA, { title: "Racket one" });
        const b = await list(MIA, { title: "Racket two" });
        const other = await list(PETE);
        const mia = await publicIdOf(MIA);
        const ids = async (viewer: number, seller: unknown) => (await browse(db, viewer, { seller: seller as string }, opt)).listings.map((l) => l.id).sort((x, y) => x - y);
        assert.deepEqual(await ids(QUINN, mia), [a, b]);
        assert.ok(!(await ids(QUINN, mia)).includes(other));
        // The card names its seller, with their reputation in short.
        const card = (await browse(db, QUINN, { seller: mia }, opt)).listings[0];
        assert.deepEqual(card.seller, { publicId: mia, displayName: "Mia Wolfe", rating: { average: null, count: 0 } });
        // Not an id, someone else's club, nobody: an empty page, never an error and never everything.
        for (const bad of ["", "nope", "x".repeat(12), "' OR 1=1 --", 12, null]) assert.deepEqual(await ids(QUINN, bad), [], JSON.stringify(bad));
        assert.deepEqual(await ids(LINH, mia), [], "not in a club of hers");
        // A block either way, a suspension, a deleted account: nothing, as in browse.
        await admin.query(`INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [MIA, QUINN]);
        assert.deepEqual(await ids(QUINN, mia), []);
        assert.deepEqual(await ids(TAMA, mia), [a, b]);
        await suspend(db, { playerId: MIA, scope: "market", until: null, reasonCode: "scam", actorId: null }, KEYS);
        assert.deepEqual(await ids(TAMA, mia), []);
        // With the search and a cursor too.
        await admin.query(`TRUNCATE player_suspensions`);
        assert.deepEqual((await browse(db, TAMA, { seller: mia, text: "two" }, opt)).listings.map((l) => l.id), [b]);
        const first = await browse(db, TAMA, { seller: mia }, { ...opt, limit: 1 });
        assert.deepEqual((await browse(db, TAMA, { seller: mia, ...first.next! }, { ...opt, limit: 1 })).listings.map((l) => l.id), [a]);
      });

      // ── Trades ───────────────────────────────────────────────────────────

      test("a trade opens only when a player's listing is sold to its confirmed buyer", async () => {
        // Sold to nobody: no trade.
        const alone = await list(MIA);
        assert.deepEqual(await markSold(db, MIA, alone, opt), { ok: true, value: null });
        assert.equal(await tradeOpenedBy(db, MIA, alone), null);
        // A buyer who only asked: no trade either.
        const asked = await list(MIA);
        assert.ok((await commit(db, PETE, asked, { termsVersion: 1, consentToShareEmail: true }, opt)).ok);
        await markSold(db, MIA, asked, opt);
        assert.equal(await tradeOpenedBy(db, MIA, asked), null);
        assert.equal((await rows(`SELECT count(*)::int AS n FROM market_trades`))[0].n, 0);
        // Sold to the confirmed buyer: one trade, waiting for them, for 7 days.
        const s = await sale(MIA, PETE);
        const row = (await rows(`SELECT seller_id, buyer_id, club_id, status, confirm_by - sold_at = make_interval(days => $2) AS week FROM market_trades WHERE id = $1`, [s.tradeId, TRADE_LIMITS.confirmDays]))[0];
        assert.deepEqual(row, { seller_id: MIA, buyer_id: PETE, club_id: 1, status: "awaiting_buyer", week: true });
        const forBuyer = await trade(PETE, s.tradeId);
        assert.equal(forBuyer.role, "buyer");
        assert.deepEqual(forBuyer.other, { publicId: await publicIdOf(MIA), displayName: "Mia Wolfe" });
        assert.equal(forBuyer.listing?.id, s.listingId);
        assert.equal(forBuyer.listing?.title, "Yonex Astrox 88D, 4U");
        assert.ok(forBuyer.listing?.cover?.url.startsWith(STORE));
        assert.deepEqual([forBuyer.status, forBuyer.canConfirm, forBuyer.canDispute, forBuyer.canRate], ["awaiting_buyer", true, true, false]);
        const forSeller = await trade(MIA, s.tradeId);
        assert.deepEqual([forSeller.role, forSeller.canConfirm, forSeller.canDispute, forSeller.canRate], ["seller", false, false, false]);
        assert.deepEqual(forSeller.other, { publicId: await publicIdOf(PETE), displayName: "Pete Rangi" });
        // Marking it sold again changes nothing; one trade a listing, ever.
        assert.deepEqual(await markSold(db, MIA, s.listingId, opt), NOT_FOUND);
        assert.equal((await rows(`SELECT count(*)::int AS n FROM market_trades`))[0].n, 1);
        // It is on the listing's own screens: the seller's "mine", and both people's trade lists; nobody else's.
        assert.equal((await myListings(db, MIA, opt)).find((l) => l.id === s.listingId)?.trade?.id, s.tradeId);
        assert.equal((await tradesOfListings(db, PETE, [s.listingId])).get(s.listingId)?.id, s.tradeId);
        assert.equal((await tradesOfListings(db, QUINN, [s.listingId])).size, 0);
        assert.deepEqual((await listTrades(db, MIA, opt)).map((t) => t.id), [s.tradeId]);
        assert.deepEqual((await listTrades(db, PETE, opt)).map((t) => t.id), [s.tradeId]);
        assert.deepEqual(await listTrades(db, QUINN, opt), []);
        assert.deepEqual(await listTrades(db, MIA, { env: {} }), [], "nothing without the Marketplace");
      });

      test("only its two people ever read or change a trade (someone else's is not_found, whatever they send)", async () => {
        const s = await done(MIA, PETE);
        for (const stranger of [QUINN, LINH, ADAM, 999999, 0, -1]) {
          assert.deepEqual(await getTrade(db, stranger, s.tradeId, opt), NOT_FOUND);
          assert.deepEqual(await confirmTrade(db, stranger, s.tradeId, opt), NOT_FOUND);
          assert.deepEqual(await disputeTrade(db, stranger, s.tradeId, opt), NOT_FOUND);
          assert.deepEqual(await rateTrade(db, stranger, s.tradeId, { stars: 5 }, opt), NOT_FOUND);
          assert.deepEqual(await rateTrade(db, stranger, s.tradeId, { stars: 99 }, opt), NOT_FOUND, "not_found before the body is read");
          assert.deepEqual(await editTradeRating(db, stranger, s.tradeId, { stars: 1 }, opt), NOT_FOUND);
        }
        for (const bad of ["1", 1.5, null, undefined, {}, -3, Number.MAX_SAFE_INTEGER + 2]) {
          assert.deepEqual(await getTrade(db, MIA, bad, opt), NOT_FOUND);
          assert.deepEqual(await rateTrade(db, MIA, bad, { stars: 5 }, opt), NOT_FOUND);
        }
        assert.equal((await rows(`SELECT count(*)::int AS n FROM market_trade_ratings`))[0].n, 0);
        // Without the Marketplace (the deployment's switch off): nothing, for its own people too.
        assert.deepEqual(await getTrade(db, MIA, s.tradeId, { env: {} }), NOT_FOUND);
        assert.deepEqual(await rateTrade(db, MIA, s.tradeId, { stars: 5 }, { env: {} }), NOT_FOUND);
      });

      test("no rating before the trade is complete: not while it waits, not disputed, not cancelled", async () => {
        const s = await sale(MIA, PETE);
        assert.deepEqual(await rateTrade(db, MIA, s.tradeId, { stars: 5 }, opt), NOT_OPEN, "the seller can't rate a buyer who hasn't said they got it");
        assert.deepEqual(await rateTrade(db, PETE, s.tradeId, { stars: 1 }, opt), NOT_OPEN);
        // The seller can't complete it themselves.
        assert.deepEqual(await confirmTrade(db, MIA, s.tradeId, opt), { ok: false, code: "forbidden" });
        assert.deepEqual(await disputeTrade(db, MIA, s.tradeId, opt), { ok: false, code: "forbidden" });
        // Disputed: nobody rates.
        const disputed = await disputeTrade(db, PETE, s.tradeId, opt);
        assert.ok(disputed.ok);
        assert.deepEqual([disputed.value.trade.status, disputed.value.changed.disputed, disputed.value.trade.canConfirm, disputed.value.trade.canDispute], ["disputed", true, true, false]);
        assert.deepEqual((await disputeTrade(db, PETE, s.tradeId, opt)).ok && (await disputeTrade(db, PETE, s.tradeId, opt)), { ok: true, value: { trade: await trade(PETE, s.tradeId), changed: { completed: false, disputed: false, ratingId: null, published: false } } });
        assert.deepEqual(await rateTrade(db, MIA, s.tradeId, { stars: 1 }, opt), NOT_OPEN);
        assert.deepEqual(await rateTrade(db, PETE, s.tradeId, { stars: 1 }, opt), NOT_OPEN);
        // The daily job never completes a disputed trade.
        await admin.query(`UPDATE market_trades SET sold_at = now() - interval '9 days', confirm_by = now() - interval '2 days' WHERE id = $1`, [s.tradeId]);
        assert.deepEqual(await settleTrades(db), { completed: 0, toAsk: [], published: 0 });
        assert.equal((await trade(MIA, s.tradeId)).status, "disputed");
        // The buyer takes the dispute back: complete, and now both may rate.
        const back = await confirmTrade(db, PETE, s.tradeId, opt);
        assert.ok(back.ok);
        assert.deepEqual([back.value.trade.status, back.value.trade.completedBy, back.value.trade.canRate, back.value.changed.completed], ["completed", "buyer", true, true]);
        assert.ok((await rateTrade(db, MIA, s.tradeId, { stars: 4 }, opt)).ok);
        // Too long after the sale, a dispute stands.
        const old = await sale(QUINN, TAMA);
        assert.ok((await disputeTrade(db, TAMA, old.tradeId, opt)).ok);
        await admin.query(`UPDATE market_trades SET sold_at = now() - make_interval(days => $2), confirm_by = now() - interval '20 days' WHERE id = $1`, [old.tradeId, TRADE_LIMITS.reopenDays + 1]);
        assert.equal((await trade(TAMA, old.tradeId)).canConfirm, false);
        assert.deepEqual(await confirmTrade(db, TAMA, old.tradeId, opt), NOT_OPEN);
      });

      test("the buyer confirms: complete, 30 days to rate; again changes nothing", async () => {
        const s = await sale(MIA, PETE);
        const r = await confirmTrade(db, PETE, s.tradeId, opt);
        assert.ok(r.ok);
        assert.deepEqual(r.value.changed, { completed: true, disputed: false, ratingId: null, published: false });
        const t = r.value.trade;
        assert.deepEqual([t.status, t.completedBy, t.canConfirm, t.canDispute, t.canRate, t.myRating, t.theirRated, t.theirRating], ["completed", "buyer", false, false, true, null, false, null]);
        assert.equal(Math.round((Date.parse(t.ratingClosesAt!) - Date.parse(t.completedAt!)) / 86400000), TRADE_LIMITS.ratingDays);
        const again = await confirmTrade(db, PETE, s.tradeId, opt);
        assert.ok(again.ok);
        assert.equal(again.value.changed.completed, false);
        assert.equal(again.value.trade.completedAt, t.completedAt);
        assert.deepEqual(await disputeTrade(db, PETE, s.tradeId, opt), NOT_OPEN, "received is received");
        assert.equal((await trade(MIA, s.tradeId)).canRate, true);
        // Counted as a completed trade on both profiles.
        assert.deepEqual((await summary(QUINN, MIA)).completedTrades, { asSeller: 1, asBuyer: 0 });
        assert.deepEqual((await summary(QUINN, PETE)).completedTrades, { asSeller: 0, asBuyer: 1 });
      });

      test("no word from the buyer: complete by itself after 7 days, for reads at once and written down by the next write or the daily job", async () => {
        const s = await sale(MIA, PETE);
        await admin.query(`UPDATE market_trades SET sold_at = now() - interval '8 days', confirm_by = now() - interval '1 day' WHERE id = $1`, [s.tradeId]);
        const t = await trade(MIA, s.tradeId);
        assert.deepEqual([t.status, t.completedBy, t.canRate, t.completedAt], ["completed", "auto", true, t.confirmBy]);
        assert.equal((await rows(`SELECT status FROM market_trades WHERE id = $1`, [s.tradeId]))[0].status, "awaiting_buyer", "a read writes nothing");
        assert.deepEqual([(await trade(PETE, s.tradeId)).canDispute, (await trade(PETE, s.tradeId)).canConfirm], [false, false]);
        // Too late to dispute; the write wrote the completion down.
        assert.deepEqual(await disputeTrade(db, PETE, s.tradeId, opt), NOT_OPEN);
        assert.deepEqual((await rows(`SELECT status, completed_by, completed_at = confirm_by AS at_due FROM market_trades WHERE id = $1`, [s.tradeId]))[0], { status: "completed", completed_by: "auto", at_due: true });
        // The daily job: the same for a trade nobody touched, and it says who to ask.
        const other = await sale(QUINN, TAMA);
        await admin.query(`UPDATE market_trades SET sold_at = now() - interval '8 days', confirm_by = now() - interval '1 hour' WHERE id = $1`, [other.tradeId]);
        const job = await settleTrades(db);
        assert.equal(job.completed, 1);
        assert.deepEqual(job.toAsk.sort((a, b) => a - b), [s.tradeId, other.tradeId].sort((a, b) => a - b), "the one a late write completed is still to be asked");
        assert.deepEqual(await settleTrades(db).then((j) => j.completed), 0, "again changes nothing");
        // Rating works on a trade complete by itself (and a release can no longer cancel it).
        assert.ok((await rateTrade(db, TAMA, other.tradeId, { stars: 5, comment: "Easy pick-up, thanks" }, opt)).ok);
        await releaseBuyer(db, QUINN, other.listingId, opt);
        assert.equal((await rows(`SELECT status FROM market_trades WHERE id = $1`, [other.tradeId]))[0].status, "completed");
      });

      test("a buyer let go, or who withdraws, before the trade is complete: cancelled, and nobody rates", async () => {
        const released = await sale(MIA, PETE);
        assert.deepEqual(await releaseBuyer(db, MIA, released.listingId, opt), { ok: true, value: null });
        assert.equal((await trade(MIA, released.tradeId)).status, "cancelled");
        assert.deepEqual(await rateTrade(db, MIA, released.tradeId, { stars: 1 }, opt), NOT_OPEN);
        assert.deepEqual(await confirmTrade(db, PETE, released.tradeId, opt), NOT_OPEN);
        assert.deepEqual(await disputeTrade(db, PETE, released.tradeId, opt), NOT_OPEN);
        assert.deepEqual(await listTrades(db, MIA, opt), [], "a cancelled trade leaves the list");
        const withdrawn = await sale(QUINN, TAMA);
        assert.ok((await disputeTrade(db, TAMA, withdrawn.tradeId, opt)).ok);
        assert.deepEqual(await withdraw(db, TAMA, withdrawn.commitmentId), { ok: true, value: null });
        assert.equal((await rows(`SELECT status FROM market_trades WHERE id = $1`, [withdrawn.tradeId]))[0].status, "cancelled");
        // Once complete, letting the buyer go changes nothing: the ratings stand.
        const kept = await done(SIONE, PETE);
        assert.ok((await rateTrade(db, PETE, kept.tradeId, { stars: 2 }, opt)).ok);
        await withdraw(db, PETE, kept.commitmentId);
        assert.equal((await rows(`SELECT status FROM market_trades WHERE id = $1`, [kept.tradeId]))[0].status, "completed");
        assert.ok((await rateTrade(db, SIONE, kept.tradeId, { stars: 3 }, opt)).ok);
      });

      // ── Ratings ──────────────────────────────────────────────────────────

      test("a rating: 1 to 5 whole stars, a short comment with no contact details; who is rated comes from the trade", async () => {
        const s = await done(MIA, PETE);
        for (const stars of [0, 6, 4.5, "5", null, undefined, Number.NaN]) assert.deepEqual(await rateTrade(db, PETE, s.tradeId, { stars }, opt), { ok: false, code: "stars_invalid" }, String(stars));
        assert.deepEqual(await rateTrade(db, PETE, s.tradeId, { stars: 5, comment: "x".repeat(TRADE_LIMITS.comment + 1) }, opt), { ok: false, code: "too_long" });
        for (const comment of ["Call me on 021 555 1234", "mail pete@example.com", "see www.example.com", "zalo me", "add me @pete_r", 42]) {
          assert.deepEqual(await rateTrade(db, PETE, s.tradeId, { stars: 5, comment }, opt), { ok: false, code: "not_allowed" }, String(comment));
        }
        assert.equal((await rows(`SELECT count(*)::int AS n FROM market_trade_ratings`))[0].n, 0);
        // Fields nobody asked for are never read: the rater is the caller, the one rated the trade's other person.
        const made = await rateTrade(db, PETE, s.tradeId, { stars: 4, comment: "  Racket as   described. ", rateeId: QUINN, raterId: MIA, raterRole: "seller", state: "removed", publishedAt: "2020-01-01" } as never, opt);
        assert.ok(made.ok, JSON.stringify(made));
        assert.deepEqual(await ratingRows(), [{ trade_id: s.tradeId, rater_role: "buyer", rater_id: PETE, ratee_id: MIA, stars: 4, comment: "Racket as described.", state: "visible", published: false }]);
        const mine = made.value.trade.myRating!;
        assert.deepEqual([mine.stars, mine.comment, mine.published, mine.state, mine.editedAt], [4, "Racket as described.", false, "visible", null]);
        assert.ok(mine.editableUntil && Date.parse(mine.editableUntil) > Date.now());
        assert.equal(made.value.trade.canRate, false);
        // An empty comment is no comment.
        const quiet = await done(QUINN, TAMA);
        const r = await rateTrade(db, QUINN, quiet.tradeId, { stars: 5, comment: "   " }, opt);
        assert.ok(r.ok);
        assert.equal(r.value.trade.myRating?.comment, null);
        // Not joined under the current rules: not_member (their own trade, so not not_found).
        await admin.query(`UPDATE market_members SET rules_version = 'old' WHERE player_id = $1`, [TAMA]);
        assert.deepEqual(await rateTrade(db, TAMA, quiet.tradeId, { stars: 5 }, opt), { ok: false, code: "not_member" });
        // Suspended from the Marketplace: nothing at all.
        await suspend(db, { playerId: MIA, scope: "market", until: null, reasonCode: "scam", actorId: null }, KEYS);
        assert.deepEqual(await rateTrade(db, MIA, s.tradeId, { stars: 1 }, opt), NOT_FOUND);
        // Someone suspended can still be rated.
        const sus = await done(SIONE, QUINN);
        await suspend(db, { playerId: SIONE, scope: "market", until: null, reasonCode: "scam", actorId: null }, KEYS);
        assert.ok((await rateTrade(db, QUINN, sus.tradeId, { stars: 1, comment: "Never turned up" }, opt)).ok);
      });

      test("ratings are blind: each is unseen, and counts nowhere, until both have rated", async () => {
        const s = await done(MIA, PETE);
        const first = await rateTrade(db, MIA, s.tradeId, { stars: 2, comment: "Late twice" }, opt);
        assert.ok(first.ok);
        assert.deepEqual(first.value.changed, { completed: false, disputed: false, ratingId: first.value.trade.myRating!.id, published: false });
        // The buyer knows a rating waits, and nothing of what it says.
        const blind = await trade(PETE, s.tradeId);
        assert.deepEqual([blind.theirRated, blind.theirRating, blind.canRate], [true, null, true]);
        assert.ok(!JSON.stringify(blind).includes("Late twice"));
        assert.equal((await summary(QUINN, PETE)).ratings.overall.count, 0, "not public yet");
        assert.deepEqual((await memberRatingsPage(db, QUINN, await publicIdOf(PETE), {}, opt)), { ok: true, value: { ratings: [], next: null } });
        // The buyer rates: both are published together, and frozen.
        const second = await rateTrade(db, PETE, s.tradeId, { stars: 5, comment: "Great seller" }, opt);
        assert.ok(second.ok);
        assert.equal(second.value.changed.published, true);
        assert.deepEqual(second.value.trade.theirRating && [second.value.trade.theirRating.stars, second.value.trade.theirRating.comment], [2, "Late twice"]);
        assert.deepEqual([second.value.trade.myRating?.published, second.value.trade.myRating?.editableUntil], [true, null]);
        const seller = await trade(MIA, s.tradeId);
        assert.deepEqual([seller.theirRating?.stars, seller.theirRating?.comment, seller.myRating?.published], [5, "Great seller", true]);
        assert.deepEqual((await ratingRows()).map((r) => r.published), [true, true]);
        // Public now: the buyer's rating is of Mia as a seller; the seller's of Pete as a buyer.
        const mia = await summary(QUINN, MIA);
        assert.deepEqual(mia.ratings.asSeller, { count: 1, average: 5, distribution: [0, 0, 0, 0, 1] });
        assert.deepEqual(mia.ratings.asBuyer, { count: 0, average: null, distribution: [0, 0, 0, 0, 0] });
        const pete = await summary(QUINN, PETE);
        assert.deepEqual(pete.ratings.asBuyer, { count: 1, average: 2, distribution: [0, 1, 0, 0, 0] });
        assert.deepEqual(pete.ratings.overall.count, 1);
        // On Mia's listings: the card's short reputation, the listing's whole one.
        const next = await list(MIA, { title: "Another racket" });
        assert.deepEqual((await browse(db, QUINN, {}, opt)).listings.find((l) => l.id === next)?.seller?.rating, { average: 5, count: 1 });
        const open = await getListing(db, QUINN, next, opt);
        assert.ok(open.ok);
        assert.deepEqual(open.value.seller?.ratings?.asSeller, { count: 1, average: 5, distribution: [0, 0, 0, 0, 1] });
        assert.ok(open.value.seller?.joinedAt);
      });

      test("once, ever: the same rating again is the first one's answer, a different one is already_rated; published ones can't be changed", async () => {
        const s = await done(MIA, PETE);
        const first = await rateTrade(db, PETE, s.tradeId, { stars: 4, comment: "Fine" }, opt);
        assert.ok(first.ok);
        const same = await rateTrade(db, PETE, s.tradeId, { stars: 4, comment: " Fine " }, opt);
        assert.ok(same.ok);
        assert.deepEqual(same.value.changed, { completed: false, disputed: false, ratingId: null, published: false }, "a repeat tells nobody twice");
        assert.equal(same.value.trade.myRating?.id, first.value.trade.myRating?.id);
        assert.deepEqual(await rateTrade(db, PETE, s.tradeId, { stars: 1, comment: "Fine" }, opt), { ok: false, code: "already_rated" });
        assert.deepEqual(await rateTrade(db, PETE, s.tradeId, { stars: 4 }, opt), { ok: false, code: "already_rated" });
        assert.equal((await ratingRows()).length, 1);
        // Changing it: allowed for 24 hours while unpublished, checked as a new one is.
        assert.deepEqual(await editTradeRating(db, PETE, s.tradeId, { stars: 0 }, opt), { ok: false, code: "stars_invalid" });
        assert.deepEqual(await editTradeRating(db, PETE, s.tradeId, { stars: 3, comment: "call 021 555 1234" }, opt), { ok: false, code: "not_allowed" });
        assert.deepEqual(await editTradeRating(db, MIA, s.tradeId, { stars: 3 }, opt), NOT_FOUND, "the other person has no rating to change, and can't change this one");
        const edited = await editTradeRating(db, PETE, s.tradeId, { stars: 3, comment: "Fine, a bit late" }, opt);
        assert.ok(edited.ok, JSON.stringify(edited));
        assert.deepEqual([edited.value.trade.myRating?.stars, edited.value.trade.myRating?.comment, edited.value.trade.myRating?.editedAt !== null], [3, "Fine, a bit late", true]);
        assert.deepEqual((await ratingRows())[0], { trade_id: s.tradeId, rater_role: "buyer", rater_id: PETE, ratee_id: MIA, stars: 3, comment: "Fine, a bit late", state: "visible", published: false });
        // After 24 hours: no more.
        await admin.query(`UPDATE market_trade_ratings SET created_at = now() - make_interval(hours => $1 + 1)`, [TRADE_LIMITS.editHours]);
        assert.equal((await trade(PETE, s.tradeId)).myRating?.editableUntil, null);
        assert.deepEqual(await editTradeRating(db, PETE, s.tradeId, { stars: 5 }, opt), { ok: false, code: "not_editable" });
        // Published (the other rated): no more, however recent.
        const t2 = await done(QUINN, TAMA);
        assert.ok((await rateTrade(db, QUINN, t2.tradeId, { stars: 5 }, opt)).ok);
        assert.ok((await rateTrade(db, TAMA, t2.tradeId, { stars: 1, comment: "Not as described" }, opt)).ok);
        assert.deepEqual(await editTradeRating(db, QUINN, t2.tradeId, { stars: 1 }, opt), { ok: false, code: "not_editable" }, "no changing your stars after reading theirs");
        assert.deepEqual(await editTradeRating(db, TAMA, t2.tradeId, { stars: 5 }, opt), { ok: false, code: "not_editable" });
      });

      test("the 30 days: no rating after them; a one-sided rating is published when they end", async () => {
        const s = await done(MIA, PETE);
        assert.ok((await rateTrade(db, PETE, s.tradeId, { stars: 5, comment: "Smooth" }, opt)).ok);
        await admin.query(`UPDATE market_trades SET sold_at = now() - interval '40 days', confirm_by = now() - interval '33 days', completed_at = now() - interval '31 days', rating_closes_at = now() - interval '1 day' WHERE id = $1`, [s.tradeId]);
        await admin.query(`UPDATE market_trade_ratings SET created_at = now() - interval '30 days'`);
        assert.deepEqual(await rateTrade(db, MIA, s.tradeId, { stars: 1 }, opt), NOT_OPEN, "the window shut");
        assert.deepEqual(await editTradeRating(db, PETE, s.tradeId, { stars: 1 }, opt), { ok: false, code: "not_editable" });
        // Its people see it as published at once; everyone else once the daily job has written it down.
        const seller = await trade(MIA, s.tradeId);
        assert.deepEqual([seller.canRate, seller.theirRating?.stars, seller.theirRating?.comment], [false, 5, "Smooth"]);
        assert.equal((await trade(PETE, s.tradeId)).myRating?.published, true);
        assert.equal((await summary(QUINN, MIA)).ratings.asSeller.count, 0);
        assert.deepEqual(await settleTrades(db), { completed: 0, toAsk: [], published: 1 });
        assert.equal((await summary(QUINN, MIA)).ratings.asSeller.count, 1);
        assert.deepEqual(await settleTrades(db), { completed: 0, toAsk: [], published: 0 });
      });

      test("no rating once a moderator took the listing down, or the other person's account is gone", async () => {
        const s = await done(MIA, PETE);
        await admin.query(`UPDATE market_listings SET hidden_at = now() WHERE id = $1`, [s.listingId]);
        assert.deepEqual(await rateTrade(db, PETE, s.tradeId, { stars: 1 }, opt), NOT_OPEN);
        const hidden = await trade(PETE, s.tradeId);
        assert.deepEqual([hidden.listing, hidden.canRate], [null, false]);
        await admin.query(`UPDATE market_listings SET hidden_at = NULL WHERE id = $1`, [s.listingId]);
        await admin.query(`UPDATE players SET deleted_at = now() WHERE id = $1`, [MIA]);
        assert.deepEqual(await rateTrade(db, PETE, s.tradeId, { stars: 1 }, opt), NOT_OPEN);
        assert.deepEqual([(await trade(PETE, s.tradeId)).other, (await trade(PETE, s.tradeId)).canRate], [null, false]);
        // The seller taking their own sold listing down changes nothing for the trade.
        const own = await done(QUINN, TAMA);
        assert.deepEqual(await removeListing(db, QUINN, own.listingId, opt), { ok: true, value: null });
        assert.ok((await rateTrade(db, TAMA, own.tradeId, { stars: 4 }, opt)).ok);
      });

      test("two requests at once: one rating per side, never two; both sides together publish both", async () => {
        const s = await done(MIA, PETE);
        // The same person, twice, with different stars: one is kept, the other is told so.
        const twice = await Promise.all([rateTrade(db, PETE, s.tradeId, { stars: 5 }, opt), rateTrade(db, PETE, s.tradeId, { stars: 1 }, opt)]);
        assert.deepEqual(twice.map((r) => (r.ok ? "ok" : r.code)).sort(), ["already_rated", "ok"]);
        assert.equal((await ratingRows()).length, 1);
        // The same rating twice at once: both answered, one row, one notice to send.
        const t2 = await done(QUINN, TAMA);
        const same = await Promise.all([rateTrade(db, TAMA, t2.tradeId, { stars: 4, comment: "ok" }, opt), rateTrade(db, TAMA, t2.tradeId, { stars: 4, comment: "ok" }, opt)]);
        assert.ok(same.every((r) => r.ok));
        assert.equal(same.filter((r) => r.ok && r.value.changed.ratingId !== null).length, 1);
        assert.equal((await rows(`SELECT count(*)::int AS n FROM market_trade_ratings WHERE trade_id = $1`, [t2.tradeId]))[0].n, 1);
        // Both sides at the same moment: two rows, both published, neither lost.
        const t3 = await done(SIONE, QUINN);
        const both = await Promise.all([rateTrade(db, SIONE, t3.tradeId, { stars: 5 }, opt), rateTrade(db, QUINN, t3.tradeId, { stars: 4 }, opt)]);
        assert.ok(both.every((r) => r.ok), JSON.stringify(both));
        assert.deepEqual(await rows(`SELECT rater_role, published_at IS NOT NULL AS published FROM market_trade_ratings WHERE trade_id = $1 ORDER BY rater_role`, [t3.tradeId]), [
          { rater_role: "buyer", published: true },
          { rater_role: "seller", published: true },
        ]);
        assert.equal(both.filter((r) => r.ok && r.value.changed.published).length, 1, "published once, by whoever came second");
        // Ten confirms at once: complete once.
        const t4 = await sale(MIA, TAMA);
        const confirms = await Promise.all(Array.from({ length: 6 }, () => confirmTrade(db, TAMA, t4.tradeId, opt)));
        assert.ok(confirms.every((r) => r.ok));
        assert.equal(confirms.filter((r) => r.ok && r.value.changed.completed).length, 1);
        // A confirm and a dispute at once: one of them wins, and the trade is in one state.
        const t5 = await sale(MIA, QUINN);
        const mixed = await Promise.all([confirmTrade(db, QUINN, t5.tradeId, opt), disputeTrade(db, QUINN, t5.tradeId, opt)]);
        const end = (await rows(`SELECT status FROM market_trades WHERE id = $1`, [t5.tradeId]))[0].status;
        assert.ok(mixed[0].ok, "a confirm also takes a dispute back");
        assert.equal(end, "completed");
      });

      test("a block between the two: each may still rate, neither sees the other's name or words", async () => {
        const s = await done(MIA, PETE);
        await admin.query(`INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [MIA, PETE]);
        const a = await rateTrade(db, PETE, s.tradeId, { stars: 1, comment: "Rude at pick-up" }, opt);
        assert.ok(a.ok, "a bad sale is when people block");
        assert.equal(a.value.trade.other, null);
        const b = await rateTrade(db, MIA, s.tradeId, { stars: 1, comment: "Haggled after agreeing" }, opt);
        assert.ok(b.ok);
        assert.deepEqual([b.value.trade.theirRating?.stars, b.value.trade.theirRating?.comment], [1, null], "the stars, not the words");
        // In public: the stars count; someone in a block with the writer isn't shown the name or the words.
        const forMia = await memberRatingsPage(db, MIA, await publicIdOf(MIA), {}, opt);
        assert.ok(forMia.ok);
        assert.deepEqual(forMia.value.ratings.map((r) => [r.stars, r.comment, r.by, r.as]), [[1, null, null, "seller"]]);
        const forQuinn = await memberRatingsPage(db, QUINN, await publicIdOf(MIA), {}, opt);
        assert.ok(forQuinn.ok);
        assert.deepEqual(forQuinn.value.ratings.map((r) => [r.stars, r.comment, r.by, r.as]), [[1, "Rude at pick-up", "Pete R.", "seller"]]);
        // And no notice crosses the block.
        assert.deepEqual(await told({ type: "rated", ratingId: a.value.trade.myRating!.id }), []);
        assert.deepEqual(await told({ type: "rated", ratingId: b.value.trade.myRating!.id }), []);
      });

      // ── Notices ──────────────────────────────────────────────────────────

      test("notices: asked once whether they got it, asked once to rate, told once they were rated; never the stars or the words", async () => {
        const s = await sale(MIA, PETE);
        const opened = await told({ type: "opened", tradeId: s.tradeId });
        assert.equal(opened.length, 1);
        assert.equal(opened[0].to, PETE);
        assert.deepEqual(
          { kind: opened[0].input.kind, type: opened[0].input.type, clubName: opened[0].input.clubName, title: opened[0].input.title, actor: opened[0].input.actor, path: opened[0].input.path, group: opened[0].input.group },
          { kind: "social", type: "tradeConfirm", clubName: "Three Wolves", title: "Did you get it?", actor: "Mia Wolfe", path: `/market/${s.listingId}`, group: `trade:${s.tradeId}` },
        );
        assert.match(opened[0].input.body, /Mia Wolfe marked “Yonex Astrox 88D, 4U” as sold to you/);
        assert.deepEqual(await told({ type: "opened", tradeId: s.tradeId }), [], "once");
        // The path opens for the receiver: the listing sold to them, with the trade.
        assert.ok((await getListing(db, PETE, s.listingId, opt)).ok);
        // Not complete yet: no rate request.
        assert.deepEqual(await told({ type: "completed", tradeId: s.tradeId }), []);
        // The buyer confirms: the SELLER is asked to rate (the buyer did it themselves).
        assert.ok((await confirmTrade(db, PETE, s.tradeId, opt)).ok);
        const asked = await told({ type: "completed", tradeId: s.tradeId });
        assert.deepEqual(asked.map((x) => [x.to, x.input.type, x.input.title, x.input.actor]), [[MIA, "tradeRate", "Pete Rangi received “Yonex Astrox 88D, 4U”", "Pete Rangi"]]);
        assert.deepEqual(await told({ type: "completed", tradeId: s.tradeId }), [], "once");
        // A rating: the one rated is told that, and how to see it; nothing of what it says.
        const r1 = await rateTrade(db, PETE, s.tradeId, { stars: 1, comment: "Terrible, string broken" }, opt);
        assert.ok(r1.ok);
        const first = await told({ type: "rated", ratingId: r1.value.trade.myRating!.id });
        assert.deepEqual(first.map((x) => [x.to, x.input.type, x.input.title]), [[MIA, "tradeRated", "Pete Rangi rated your trade"]]);
        assert.match(first[0].input.body, /^Rate Pete Rangi to see it\./);
        assert.ok(!/Terrible|string|1 star|★/.test(JSON.stringify(first)), "blind on the lock screen too");
        assert.deepEqual(await told({ type: "rated", ratingId: r1.value.trade.myRating!.id }), [], "once");
        const r2 = await rateTrade(db, MIA, s.tradeId, { stars: 5 }, opt);
        assert.ok(r2.ok);
        const second = await told({ type: "rated", ratingId: r2.value.trade.myRating!.id });
        assert.deepEqual(second.map((x) => [x.to, x.input.title]), [[PETE, "Mia Wolfe rated your trade"]]);
        assert.match(second[0].input.body, /You have both rated/);
        // Nobody is ever told about their own action.
        for (const sent of [opened, asked, first, second]) for (const x of sent) assert.notEqual(x.input.actor, x.to === MIA ? "Mia Wolfe" : "Pete Rangi");
      });

      test("notices: complete by itself asks both; a dispute tells the seller in the Inbox only; nobody who shouldn't hear", async () => {
        const s = await sale(MIA, PETE);
        await admin.query(`UPDATE market_trades SET sold_at = now() - interval '8 days', confirm_by = now() - interval '1 hour' WHERE id = $1`, [s.tradeId]);
        const job = await settleTrades(db);
        assert.deepEqual(job.toAsk, [s.tradeId]);
        const asked = await told({ type: "completed", tradeId: s.tradeId });
        assert.deepEqual(asked.map((x) => [x.to, x.input.type, x.input.title]).sort(), [
          [MIA, "tradeRate", "How did it go with Pete Rangi?"],
          [PETE, "tradeRate", "How did it go with Mia Wolfe?"],
        ]);
        assert.deepEqual((await settleTrades(db)).toAsk, [], "asked: not again tomorrow");
        // Someone who has rated already isn't asked.
        const s2 = await sale(QUINN, TAMA);
        await admin.query(`UPDATE market_trades SET sold_at = now() - interval '8 days', confirm_by = now() - interval '1 hour' WHERE id = $1`, [s2.tradeId]);
        assert.ok((await rateTrade(db, TAMA, s2.tradeId, { stars: 5 }, opt)).ok);
        assert.deepEqual((await told({ type: "completed", tradeId: s2.tradeId })).map((x) => x.to), [QUINN]);
        // A dispute: the seller, Inbox only.
        const s3 = await sale(SIONE, QUINN);
        assert.ok((await disputeTrade(db, QUINN, s3.tradeId, opt)).ok);
        const disputed = await told({ type: "disputed", tradeId: s3.tradeId });
        assert.deepEqual(disputed.map((x) => [x.to, x.input.type, x.input.push, x.input.title]), [[SIONE, "tradeDisputed", false, "Quinn says the sale didn't happen"]]);
        assert.deepEqual(await told({ type: "disputed", tradeId: s3.tradeId }), []);
        // Nobody is told: the receiver suspended, the other suspended or deleted, the listing taken down.
        const cases: [string, (ids: { listingId: number }) => Promise<unknown>][] = [
          ["the receiver is suspended", () => suspend(db, { playerId: TAMA, scope: "market", until: null, reasonCode: "spam", actorId: null }, KEYS)],
          ["the seller is suspended", () => suspend(db, { playerId: MIA, scope: "all", until: null, reasonCode: "spam", actorId: null }, KEYS)],
          ["the seller's account is gone", () => admin.query(`UPDATE players SET deleted_at = now() WHERE id = $1`, [MIA])],
          ["a moderator hid the listing", ({ listingId }) => admin.query(`UPDATE market_listings SET hidden_at = now() WHERE id = $1`, [listingId])],
          ["a block", () => admin.query(`INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [TAMA, MIA])],
        ];
        for (const [name, arrange] of cases) {
          await admin.query(`TRUNCATE player_suspensions, user_blocks`);
          await admin.query(`UPDATE players SET deleted_at = NULL WHERE id = $1`, [MIA]);
          const quiet = await sale(MIA, TAMA);
          await arrange(quiet);
          assert.deepEqual(await told({ type: "opened", tradeId: quiet.tradeId }), [], name);
        }
        // tellAboutTrade never throws, whatever the sender does.
        await admin.query(`TRUNCATE player_suspensions, user_blocks`);
        const loud = await sale(SIONE, TAMA);
        assert.equal(await tellAboutTrade(db, { type: "opened", tradeId: loud.tradeId }, { env: ON, notify: async () => Promise.reject(new Error("push is down")) }), 0);
        assert.equal(await tellAboutTrade(db, { type: "rated", ratingId: 999999 }, { env: ON }), 0);
      });

      // ── The public profile ───────────────────────────────────────────────

      test("a member's public profile: only for someone in a club of theirs, not blocked, not suspended, not deleted", async () => {
        const a = await list(MIA, { title: "Racket one" });
        const mia = await publicIdOf(MIA);
        const seen = await memberProfile(db, QUINN, mia, opt);
        assert.ok(seen.ok);
        assert.deepEqual([seen.value.member.publicId, seen.value.member.displayName, seen.value.mine], [mia, "Mia Wolfe", false]);
        assert.deepEqual(seen.value.listings.map((l) => l.id), [a]);
        assert.equal(seen.value.next, null);
        assert.deepEqual(Object.keys(seen.value).sort(), ["completedTrades", "listings", "member", "mine", "next", "ratings"]);
        assert.ok(!JSON.stringify(seen.value).includes("@"), "no email anywhere");
        const own = await memberProfile(db, MIA, mia, opt);
        assert.ok(own.ok);
        assert.equal(own.value.mine, true);
        // Nobody: a made-up id, an account id, a club they aren't in, no Marketplace.
        for (const bad of ["AAAAAAAAAAAA", String(MIA), "", null, 3, "x'--"]) assert.deepEqual(await memberProfile(db, QUINN, bad, opt), NOT_FOUND, String(bad));
        assert.deepEqual(await memberProfile(db, LINH, mia, opt), NOT_FOUND, "another club's");
        assert.deepEqual(await memberRatingsPage(db, LINH, mia, {}, opt), NOT_FOUND);
        assert.deepEqual(await memberProfile(db, QUINN, mia, { env: {} }), NOT_FOUND);
        assert.ok((await memberProfile(db, SIONE, await publicIdOf(LINH), opt)).ok, "someone in both clubs sees both");
        // Blocked either way; suspended; deleted. A person always sees themselves.
        await admin.query(`INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [QUINN, MIA]);
        assert.deepEqual(await memberProfile(db, QUINN, mia, opt), NOT_FOUND);
        assert.deepEqual(await memberProfile(db, MIA, await publicIdOf(QUINN), opt), NOT_FOUND);
        assert.deepEqual(await memberRatingsPage(db, QUINN, mia, {}, opt), NOT_FOUND);
        await admin.query(`TRUNCATE user_blocks`);
        await suspend(db, { playerId: MIA, scope: "market", until: null, reasonCode: "scam", actorId: null }, KEYS);
        assert.deepEqual(await memberProfile(db, QUINN, mia, opt), NOT_FOUND);
        await admin.query(`TRUNCATE player_suspensions`);
        await admin.query(`UPDATE players SET deleted_at = now() WHERE id = $1`, [MIA]);
        assert.deepEqual(await memberProfile(db, QUINN, mia, opt), NOT_FOUND);
      });

      test("the public ratings: newest first, by side, paged; first name and initial only; a former member's stars stay without words", async () => {
        const mia = await publicIdOf(MIA);
        // Mia sells to Pete and to Quinn, and buys from Tama.
        const t1 = await done(MIA, PETE);
        const t2 = await done(MIA, QUINN);
        const t3 = await done(TAMA, MIA);
        const each: [number, number, number, string | null][] = [
          [t1.tradeId, PETE, 5, "Quick and friendly"],
          [t2.tradeId, QUINN, 3, null],
          [t3.tradeId, TAMA, 4, "Paid on the spot"],
        ];
        for (const [tradeId, other, stars, comment] of each) {
          assert.ok((await rateTrade(db, other, tradeId, { stars, comment }, opt)).ok);
          assert.ok((await rateTrade(db, MIA, tradeId, { stars: 5 }, opt)).ok);
        }
        await admin.query(`UPDATE market_trade_ratings SET published_at = now() - make_interval(hours => (3 - (SELECT count(*) FROM market_trade_ratings x WHERE x.id < market_trade_ratings.id AND x.ratee_id = $1))::int) WHERE ratee_id = $1`, [MIA]);
        const all = await memberRatingsPage(db, SIONE, mia, {}, opt);
        assert.ok(all.ok);
        assert.deepEqual(all.value.ratings.map((r) => [r.stars, r.comment, r.as, r.by]), [
          [4, "Paid on the spot", "buyer", "Tama I."],
          [3, null, "seller", "Quinn"],
          [5, "Quick and friendly", "seller", "Pete R."],
        ]);
        assert.deepEqual(Object.keys(all.value.ratings[0]).sort(), ["as", "at", "by", "comment", "id", "stars"], "no listing, no price, no public id");
        const asSeller = await memberRatingsPage(db, SIONE, mia, { as: "seller" }, opt);
        assert.ok(asSeller.ok);
        assert.deepEqual(asSeller.value.ratings.map((r) => r.stars), [3, 5]);
        const asBuyer = await memberRatingsPage(db, SIONE, mia, { as: "buyer" }, opt);
        assert.ok(asBuyer.ok);
        assert.deepEqual(asBuyer.value.ratings.map((r) => r.stars), [4]);
        assert.deepEqual(await memberRatingsPage(db, SIONE, mia, { as: "admin" }, opt), { ok: true, value: { ratings: [], next: null } });
        // Paged, nothing skipped.
        const first = await memberRatingsPage(db, SIONE, mia, {}, { ...opt, limit: 2 });
        assert.ok(first.ok && first.value.next);
        const second = await memberRatingsPage(db, SIONE, mia, first.value.next!, { ...opt, limit: 2 });
        assert.ok(second.ok);
        assert.deepEqual([...first.value.ratings, ...second.value.ratings].map((r) => r.id), all.value.ratings.map((r) => r.id));
        assert.equal(second.value.next, null);
        assert.deepEqual(await memberRatingsPage(db, SIONE, mia, { before: "yesterday", beforeId: 1 }, opt), { ok: true, value: { ratings: [], next: null } });
        // The summary matches.
        const profile = await summary(SIONE, MIA);
        assert.deepEqual(profile.ratings.asSeller, { count: 2, average: 4, distribution: [0, 0, 1, 0, 1] });
        assert.deepEqual(profile.ratings.asBuyer, { count: 1, average: 4, distribution: [0, 0, 0, 1, 0] });
        assert.deepEqual(profile.ratings.overall, { count: 3, average: 4, distribution: [0, 0, 1, 1, 1] });
        assert.deepEqual(profile.completedTrades, { asSeller: 2, asBuyer: 1 });
      });

      test("\"My profile\": the person's own listings in four groups, a sold one with its trade, and their own reputation", async () => {
        const active = await list(MIA, { title: "Still for sale" });
        const reserved = await list(MIA, { title: "Reserved" });
        const c = await commit(db, QUINN, reserved, { termsVersion: 1, consentToShareEmail: true }, opt);
        assert.ok(c.ok);
        await confirmBuyer(db, MIA, c.value.id, opt);
        const sold = await done(MIA, PETE);
        const expired = await list(MIA, { title: "Old one" });
        await admin.query(`UPDATE market_listings SET status = 'expired' WHERE id = $1`, [expired]);
        const gone = await list(MIA, { title: "Taken down" });
        await removeListing(db, MIA, gone, opt);
        const p = await myProfile(db, MIA, opt);
        assert.equal(p.member?.displayName, "Mia Wolfe");
        assert.deepEqual(p.counts, { active: 1, committed: 1, sold: 1, expired: 1 });
        assert.deepEqual([p.listings.active.map((l) => l.id), p.listings.committed.map((l) => l.id), p.listings.sold.map((l) => l.id), p.listings.expired.map((l) => l.id)], [[active], [reserved], [sold.listingId], [expired]]);
        assert.equal(p.listings.sold[0].trade?.id, sold.tradeId);
        assert.equal(p.listings.sold[0].trade?.canRate, true);
        assert.equal(p.listings.committed[0].commitments.length, 1);
        assert.equal(p.listings.active[0].trade, null);
        assert.deepEqual(p.completedTrades, { asSeller: 1, asBuyer: 0 });
        // Someone who never joined, and someone without the Marketplace: empty, never an error.
        await admin.query(`DELETE FROM market_members WHERE player_id = $1`, [TAMA]);
        assert.equal((await myProfile(db, TAMA, opt)).member, null);
        assert.deepEqual((await myProfile(db, MIA, { env: {} })).counts, { active: 0, committed: 0, sold: 0, expired: 0 });
      });

      test("from a Community person to their Marketplace id: only where the viewer could open that profile", async () => {
        const social = async (playerId: number, publicId: string) =>
          admin.query(`INSERT INTO social_profiles (player_id, public_id, display_name, visibility, adult_confirmed_at, rules_version) VALUES ($1, $2, $3, 'club', now(), '2026-12')`, [playerId, publicId, `Social ${playerId}`]);
        await social(MIA, "SocialMia001");
        await social(ADAM, "SocialAdam01");
        assert.equal(await marketPublicIdOfSocial(db, QUINN, "SocialMia001", opt), await publicIdOf(MIA));
        assert.notEqual(await publicIdOf(MIA), "SocialMia001", "two different ids");
        assert.equal(await marketPublicIdOfSocial(db, QUINN, "SocialAdam01", opt), null, "not a Marketplace member");
        assert.equal(await marketPublicIdOfSocial(db, QUINN, "NobodyNobody", opt), null);
        assert.equal(await marketPublicIdOfSocial(db, QUINN, "'; --", opt), null);
        assert.equal(await marketPublicIdOfSocial(db, LINH, "SocialMia001", opt), null, "another club's");
        assert.equal(await marketPublicIdOfSocial(db, QUINN, "SocialMia001", { env: {} }), null, "the viewer has no Marketplace");
        await admin.query(`INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [MIA, QUINN]);
        assert.equal(await marketPublicIdOfSocial(db, QUINN, "SocialMia001", opt), null, "blocked");
        await admin.query(`TRUNCATE user_blocks`);
        await suspend(db, { playerId: MIA, scope: "market", until: null, reasonCode: "scam", actorId: null }, KEYS);
        assert.equal(await marketPublicIdOfSocial(db, QUINN, "SocialMia001", opt), null, "suspended");
        await suspend(db, { playerId: QUINN, scope: "market", until: null, reasonCode: "scam", actorId: null }, KEYS);
        assert.equal(await marketPublicIdOfSocial(db, QUINN, "SocialMia001", opt), null);
      });

      // ── Reports and moderation ───────────────────────────────────────────

      test("a published rating can be reported; a moderator's hide takes it out of every count, restore brings it back", async () => {
        const s = await done(MIA, PETE);
        const mine = await rateTrade(db, PETE, s.tradeId, { stars: 1, comment: "Total scammer, avoid" }, opt);
        assert.ok(mine.ok);
        const ratingId = mine.value.trade.myRating!.id;
        const report = (reporterId: number, targetId: unknown = ratingId) => fileReport(db, seal, { reporterId, targetType: "trade_rating", targetId, reason: "harassment" });
        // Unpublished: nobody but its writer reads it, so nobody can report it.
        assert.deepEqual(await report(MIA), NOT_FOUND);
        assert.ok((await rateTrade(db, MIA, s.tradeId, { stars: 5 }, opt)).ok);
        // Its writer can't report their own; another club's member can't reach it; a made-up id is nothing.
        assert.deepEqual(await report(PETE), NOT_FOUND);
        assert.deepEqual(await report(LINH), NOT_FOUND);
        assert.deepEqual(await report(MIA, 999999), NOT_FOUND);
        assert.deepEqual(await report(MIA, "abc"), NOT_FOUND);
        const filed = await report(MIA);
        assert.ok(filed.ok, JSON.stringify(filed));
        assert.deepEqual((await rows(`SELECT target_type, target_id::int, club_id FROM content_reports WHERE id = $1`, [filed.value.id]))[0], { target_type: "trade_rating", target_id: ratingId, club_id: 1 });
        // The queue shows the stars and the words, and who wrote it (by marketplace name).
        const queue = await clubQueue(db, { tenantId: 1, viewerId: ADAM }, { seal });
        const item = queue.find((i) => i.reportId === filed.value.id)!;
        assert.ok(item, "in the club's queue");
        assert.deepEqual([item.target.type, item.target.state, item.target.preview, item.target.author?.displayName], ["trade_rating", "visible", "1/5 · Total scammer, avoid", "Pete Rangi"]);
        assert.equal((await summary(QUINN, MIA)).ratings.asSeller.count, 1);
        // Hide: out of the summary, the list, and the other person's view; its writer sees it is hidden.
        assert.deepEqual(await act(db, { playerId: ADAM, tenantId: 1, platform: false }, filed.value.id, "hide", { reason: "Rule 2" }), { ok: true, value: { status: "actioned" } });
        assert.equal((await rows(`SELECT state FROM market_trade_ratings WHERE id = $1`, [ratingId]))[0].state, "hidden");
        // Admin's read-only list (the club's owners and admins): what a profile shows, the hidden one marked and without its words.
        const listed = await clubTradeRatings(db, ADAM, 1, opt);
        assert.ok(listed.ok, JSON.stringify(listed));
        assert.deepEqual(listed.value.map((r) => [r.by, r.as, r.stars, r.comment, r.state]).sort(), [["Mia W.", "buyer", 5, null, "visible"], ["Pete R.", "seller", 1, null, "hidden"]]);
        assert.ok(!JSON.stringify(listed.value).includes("@"));
        assert.deepEqual(await clubTradeRatings(db, QUINN, 1, opt), { ok: false, code: "forbidden" });
        assert.equal((await summary(QUINN, MIA)).ratings.asSeller.count, 0);
        assert.deepEqual((await memberRatingsPage(db, QUINN, await publicIdOf(MIA), {}, opt)), { ok: true, value: { ratings: [], next: null } });
        assert.equal((await trade(MIA, s.tradeId)).theirRating, null);
        assert.deepEqual([(await trade(PETE, s.tradeId)).myRating?.state, (await trade(PETE, s.tradeId)).myRating?.editableUntil], ["hidden", null]);
        assert.deepEqual((await rows(`SELECT actor_id, target_type, target_id::int, action FROM moderation_actions ORDER BY id DESC LIMIT 1`))[0], { actor_id: ADAM, target_type: "trade_rating", target_id: ratingId, action: "hide" });
        // Hidden, it can't be rated again in its place.
        assert.deepEqual(await rateTrade(db, PETE, s.tradeId, { stars: 5 }, opt), { ok: false, code: "already_rated" });
        // Restore (afterwards, by the club that hid it).
        assert.deepEqual(await act(db, { playerId: ADAM, tenantId: 1, platform: false }, filed.value.id, "restore"), { ok: true, value: { status: "actioned" } });
        assert.equal((await summary(QUINN, MIA)).ratings.asSeller.count, 1);
        // The platform can remove it for good.
        const again = await report(QUINN);
        assert.ok(again.ok, JSON.stringify(again));
        assert.ok((await platformQueue(db, { viewerId: 999, platform: true }, { seal })).some((i) => i.reportId === again.value.id) || (await clubQueue(db, { tenantId: 1, viewerId: ADAM }, { seal })).some((i) => i.reportId === again.value.id));
        assert.deepEqual(await act(db, { playerId: 999, tenantId: null, platform: true }, again.value.id, "remove"), { ok: true, value: { status: "actioned" } });
        assert.equal((await rows(`SELECT state FROM market_trade_ratings WHERE id = $1`, [ratingId]))[0].state, "removed");
        assert.equal((await summary(QUINN, MIA)).ratings.asSeller.count, 0);
        assert.deepEqual(await report(TAMA), NOT_FOUND, "removed: nothing left to report");
      });

      // ── Deleting an account, and the export ──────────────────────────────

      test("deleting an account: ratings about them go, ratings they wrote keep their stars with no name or words, trades stop naming them", async () => {
        const sold = await done(MIA, PETE); // Mia sells to Pete: both rate.
        assert.ok((await rateTrade(db, MIA, sold.tradeId, { stars: 4, comment: "Paid at once" }, opt)).ok);
        assert.ok((await rateTrade(db, PETE, sold.tradeId, { stars: 5, comment: "Lovely racket" }, opt)).ok);
        const bought = await done(QUINN, MIA); // Mia buys from Quinn: only Mia rates.
        assert.ok((await rateTrade(db, MIA, bought.tradeId, { stars: 2, comment: "Strings were dead" }, opt)).ok);
        const waiting = await sale(TAMA, MIA); // Mia hasn't said she got it.
        const untouched = await done(SIONE, QUINN);
        assert.ok((await rateTrade(db, QUINN, untouched.tradeId, { stars: 5 }, opt)).ok);

        const before = await exportMarket(db, MIA);
        assert.deepEqual(before.trades.map((t) => [t.id, t.role, t.status]), [
          [sold.tradeId, "seller", "completed"],
          [bought.tradeId, "buyer", "completed"],
          [waiting.tradeId, "buyer", "awaiting_buyer"],
        ]);
        assert.deepEqual(before.trades[0].other, { publicId: await publicIdOf(PETE), displayName: "Pete Rangi" });
        assert.deepEqual(before.ratingsGiven.map((r) => [r.tradeId, r.stars, r.comment]), [
          [sold.tradeId, 4, "Paid at once"],
          [bought.tradeId, 2, "Strings were dead"],
        ]);
        assert.deepEqual(before.ratingsReceived.map((r) => [r.tradeId, r.as, r.stars, r.comment]), [[sold.tradeId, "seller", 5, "Lovely racket"]]);
        assert.deepEqual(before.listings.map((l) => l.deliveryOptions), [["pickup", "meetup"]]);
        assert.ok(!JSON.stringify([before.trades, before.ratingsGiven, before.ratingsReceived]).includes("@"), "nobody's email");
        assert.deepEqual(Object.keys(before.ratingsReceived[0]).sort(), ["as", "comment", "id", "publishedAt", "stars", "tradeId"], "not who wrote it");
        // Pete's export has what he wrote and got, not what Mia wrote about anyone else.
        const petes = await exportMarket(db, PETE);
        assert.deepEqual([petes.ratingsGiven.map((r) => r.comment), petes.ratingsReceived.map((r) => r.comment)], [["Lovely racket"], ["Paid at once"]]);

        const forgotten = await forgetMarket(db, MIA, { deleteFiles: async () => {} });
        assert.deepEqual([forgotten.ratingsRemoved, forgotten.ratingsAnonymised, forgotten.trades], [1, 2, 3]);
        // About her: gone. By her: the stars, nobody's name, no words.
        assert.deepEqual(await rows(`SELECT trade_id::int, rater_id, ratee_id, stars::int, comment FROM market_trade_ratings WHERE trade_id = ANY($1::bigint[]) ORDER BY id`, [[sold.tradeId, bought.tradeId, waiting.tradeId]]), [
          { trade_id: sold.tradeId, rater_id: null, ratee_id: PETE, stars: 4, comment: null },
          { trade_id: bought.tradeId, rater_id: null, ratee_id: QUINN, stars: 2, comment: null },
        ]);
        assert.deepEqual(await rows(`SELECT id::int, seller_id, buyer_id, status FROM market_trades ORDER BY id`), [
          { id: sold.tradeId, seller_id: null, buyer_id: PETE, status: "completed" },
          { id: bought.tradeId, seller_id: QUINN, buyer_id: null, status: "completed" },
          { id: untouched.tradeId, seller_id: SIONE, buyer_id: QUINN, status: "completed" },
        ]);
        assert.equal((await rows(`SELECT count(*)::int AS n FROM market_trades WHERE id = $1`, [waiting.tradeId]))[0].n, 0, "unfinished, with no rating: nothing left of it");
        // Pete keeps the reputation he earned, from "a former member".
        await admin.query(`UPDATE players SET deleted_at = now() WHERE id = $1`, [MIA]);
        const pete = await memberRatingsPage(db, SIONE, await publicIdOf(PETE), {}, opt);
        assert.ok(pete.ok);
        assert.deepEqual(pete.value.ratings.map((r) => [r.stars, r.comment, r.by, r.as]), [[4, null, null, "buyer"]]);
        // Quinn's one-sided rating from her is published when the window shuts, like any other.
        await admin.query(`UPDATE market_trades SET rating_closes_at = now() - interval '1 minute', completed_at = now() - interval '31 days', sold_at = now() - interval '39 days', confirm_by = now() - interval '32 days' WHERE id = $1`, [bought.tradeId]);
        assert.equal((await settleTrades(db)).published, 1);
        assert.equal((await summary(SIONE, QUINN)).ratings.asSeller.count, 1);
        // The survivors' trades still open for them, with nobody named, and nobody left to rate.
        const left = await trade(PETE, sold.tradeId);
        assert.deepEqual([left.other, left.canRate, left.listing], [null, false, null]);
        // Again: nothing more to do.
        const twice = await forgetMarket(db, MIA, { deleteFiles: async () => {} });
        assert.deepEqual([twice.ratingsRemoved, twice.ratingsAnonymised, twice.trades], [0, 0, 0]);
        // Nothing of hers is left that names her.
        assert.equal((await rows(`SELECT count(*)::int AS n FROM market_trade_ratings WHERE rater_id = $1 OR ratee_id = $1`, [MIA]))[0].n, 0);
        assert.equal((await rows(`SELECT count(*)::int AS n FROM market_trades WHERE seller_id = $1 OR buyer_id = $1`, [MIA]))[0].n, 0);
      });
    });
  }
});
