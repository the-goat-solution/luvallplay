// Marketplace plan, Task 2: the tables (migration 0031_marketplace), joining
// and access (lib/marketplace/members.ts), listings (listings.ts), browsing
// and one listing (browse.ts). Against a real Postgres, with two clubs, once
// as the database owner (TENANT_SCOPE=off) and once as the app's role for one
// club (TENANT_SCOPE=enforce). Made-up people only.
import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { randomBytes } from "node:crypto";
import pg from "pg";
import { MARKET_LIMITS, MARKET_RULES_VERSION } from "@luvallplay/core/marketplace";
import { migrate } from "../scripts/db/migrate.mjs";
import { suspend } from "../lib/moderation/suspensions.ts";
import { newPublicId } from "../lib/social/public-id.ts";
import { joinMarket, marketAccess } from "../lib/marketplace/members.ts";
import { createClubListing, createListing, expireListings, markSold, removeListing, renewListing, updateListing, type LockDb } from "../lib/marketplace/listings.ts";
import { browse, getListing } from "../lib/marketplace/browse.ts";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `market_listings_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");
const key = () => randomBytes(32).toString("base64");
const NOT_FOUND = { ok: false, code: "not_found" } as const;
const OFF = { ok: false, code: "module_off" } as const;
const SUSPENDED = { ok: false, code: "suspended" } as const;
const STORE = "https://teststore.public.blob.vercel-storage.com";

describe("the Marketplace's tables, listings and browsing", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const saved = { ...process.env };
  let admin: pg.Client;
  let database: typeof import("../lib/database.ts");
  let club2 = 0;
  // Seed accounts in Three Wolves (club 1): 1 Olivia (owner), 2 Adam (admin),
  // 3 Mia, 4 Pete, 5 Quinn, 7 Sione (also in club 2), 25 a deleted account.
  const OLIVIA = 1;
  const ADAM = 2;
  const MIA = 3;
  const PETE = 4;
  const QUINN = 5;
  const SIONE = 7;
  const DELETED = 25;
  // Hanoi Smash (club 2) only.
  let LINH = 0;
  const KEYS = { CONTACT_INDEX_KEYS: `i1:${key()}` };
  // How a test or a preview opens the Marketplace; production has only the pilot list.
  const ON = { MARKET_AVAILABILITY: "available", ...KEYS };
  const prod = (pilot: string) => ({ VERCEL_ENV: "production", MARKET_AVAILABILITY: "available", MARKET_PILOT_TENANTS: pilot, ...KEYS });
  const rows = async (text: string, params: unknown[] = []) => (await admin.query(text, params)).rows;
  const marketOn = (clubId: number, on: boolean) =>
    admin.query(
      `INSERT INTO tenant_modules (tenant_id, module_id, enabled) VALUES ($1, 'marketplace', $2) ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = EXCLUDED.enabled`,
      [clubId, on],
    );
  let n = 0;
  /** A listing photo as registerSocialPhoto stores one: one file in all three columns, purpose 'market'. */
  async function photo(playerId: number, status = "approved", o: { clubId?: number; purpose?: string } = {}) {
    const purpose = o.purpose ?? "market";
    const url = `${STORE}/${purpose === "gallery" ? "photos" : `${purpose}-photos`}/${playerId}/${++n}-d.jpg`;
    const r = await rows(
      `INSERT INTO player_photos (tenant_id, player_id, purpose, status, original_url, display_url, thumb_url, width, height, bytes, consent_at)
       VALUES ($1, $2, $3, $4, $5, $5, $5, 1200, 800, 1000, CASE WHEN $3 = 'gallery' THEN now() END) RETURNING id`,
      [o.clubId ?? 1, playerId, purpose, status, url],
    );
    return Number(r[0].id);
  }
  /** A listing as the app would send it. */
  const item = (photoIds: number[], more: Record<string, unknown> = {}) => ({
    clubId: 1,
    title: "Yonex Astrox 88D, 4U",
    description: "Restrung in October. A small chip on the frame.",
    priceMinor: 12000,
    category: "racquets",
    condition: "good",
    sport: "badminton",
    city: "Wellington",
    photoIds,
    ...more,
  });
  /** A listing in another club, written as the owner would (under enforce the app can't file a photo under another club). */
  async function abroad(sellerId: number, title = "Lining racket", more: { status?: string; club?: boolean } = {}) {
    const ph = await photo(sellerId, "approved", { clubId: club2 });
    const id = Number(
      (
        await rows(
          `INSERT INTO market_listings (seller_player_id, club_id, seller_club_id, sport, category, condition, title, search_text, price_minor, currency, city, status, expires_at)
           VALUES ($1, $2, CASE WHEN $5 THEN $2::int END, 'badminton', 'racquets', 'good', $3, lower($3), 500000, 'VND', 'Hanoi', $4, now() + interval '30 days') RETURNING id`,
          [sellerId, club2, title, more.status ?? "active", more.club ?? false],
        )
      )[0].id,
    );
    await admin.query(`INSERT INTO market_listing_photos (listing_id, position, photo_id) VALUES ($1, 1, $2)`, [id, ph]);
    return id;
  }
  const ids = (page: { listings: { id: number }[] }) => page.listings.map((l) => l.id);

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
    // A club's listing needs the club's contact address (Task 6).
    await admin.query(`UPDATE tenants SET sports = '{badminton,pickleball}', terms = terms || '{"contact_email": "hello@wolves.test"}'::jsonb WHERE slug = 'three-wolves'`);
    club2 = (
      await admin.query(
        `INSERT INTO tenants (slug, name, status, country, region, timezone, currency, languages, sports, payment_mode, incorporated, stripe_status, bank_details, theme, terms)
         SELECT 'hanoi-smash', 'Hanoi Smash', status, 'VN', 'han', 'Asia/Ho_Chi_Minh', 'VND', languages, '{badminton}', payment_mode, incorporated, 'none', '{}'::jsonb, theme, terms FROM tenants WHERE slug = 'three-wolves' RETURNING id`,
      )
    ).rows[0].id;
    LINH = Number((await admin.query(`INSERT INTO players (email, first_name, last_name) VALUES ('linh@hanoi.test', 'Linh', 'Nguyen') RETURNING id`)).rows[0].id);
    await admin.query(`INSERT INTO club_members (tenant_id, user_id, role, status) VALUES ($1, $2, 'member', 'active'), ($1, $3, 'member', 'active')`, [club2, LINH, SIONE]);
    process.env.POSTGRES_URL = urlFor(NAME);
    process.env.DATABASE_DRIVER = "postgres";
    process.env.TENANT_SLUG = "three-wolves";
    delete process.env.TENANT_SCOPE;
    delete process.env.APP_DATABASE_URL;
    delete process.env.CONTACT_KEKS;
    delete process.env.CONTACT_INDEX_KEYS;
    delete process.env.PII_READS;
    // Nothing in the process's own settings opens the Marketplace: every call below says how it is open.
    delete process.env.MARKET_AVAILABILITY;
    delete process.env.MARKET_PILOT_TENANTS;
    delete process.env.VERCEL_ENV;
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

  test("0031: six platform tables (no tenant_id, no row-level security), the search index, and an append-only reveal log", async () => {
    const tables = await rows(
      `SELECT c.relname AS t, c.relrowsecurity AS rls, EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped) AS tenant
       FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace WHERE ns.nspname = 'public' AND c.relkind = 'r' AND c.relname LIKE 'market\\_%' ORDER BY 1`,
    );
    assert.deepEqual(
      tables,
      // market_notices is 0032's (Task 3).
      // market_trade_ratings and market_trades are 0069's (trade ratings).
      ["market_commitments", "market_contact_reveals", "market_listing_photos", "market_listings", "market_members", "market_notices", "market_questions", "market_trade_ratings", "market_trades"].map((t) => ({ t, rls: false, tenant: false })),
    );
    const index = (await rows(`SELECT indexdef FROM pg_indexes WHERE indexname = 'market_listings_search_text_trgm_idx'`))[0];
    assert.match(String(index.indexdef), /USING gin \(search_text gin_trgm_ops\)/);
    const can = async (privilege: string, table = "market_contact_reveals") =>
      (await rows(`SELECT has_table_privilege('luvallplay_app', $1, $2) AS ok`, [table, privilege]))[0].ok;
    assert.deepEqual([await can("SELECT"), await can("UPDATE"), await can("DELETE"), await can("INSERT")], [true, false, false, false]);
    const column = async (c: string) => (await rows(`SELECT has_column_privilege('luvallplay_app', 'market_contact_reveals', $1, 'INSERT') AS ok`, [c]))[0].ok;
    assert.deepEqual([await column("listing_id"), await column("viewer_id"), await column("other_id"), await column("id"), await column("created_at")], [true, true, true, false, false]);
    for (const t of ["market_members", "market_listings", "market_listing_photos", "market_questions", "market_commitments"]) {
      assert.deepEqual([await can("SELECT", t), await can("INSERT", t), await can("UPDATE", t), await can("DELETE", t)], [true, true, true, true], t);
    }
    // The cross-club functions (market_photo_states as 0033 replaced it, market_club_admins 0033's): run as their owner, callable by the app's role only.
    for (const fn of ["market_clubs_of(integer)", "market_photo_states(bigint[], integer)", "market_club_admins(integer)"]) {
      const r = (await rows(`SELECT p.prosecdef AS definer, p.proconfig AS config, has_function_privilege('luvallplay_app', $1, 'EXECUTE') AS app, has_function_privilege('public', $1, 'EXECUTE') AS anyone FROM pg_proc p WHERE p.oid = $1::regprocedure`, [fn]))[0];
      assert.deepEqual(r, { definer: true, config: ["search_path=public, pg_temp"], app: true, anyone: false }, fn);
    }
    // The database's own limits, as MARKET_LIMITS says.
    await assert.rejects(admin.query(`INSERT INTO market_listings (seller_player_id, club_id, sport, category, condition, title, search_text, price_minor, currency, expires_at) VALUES (3, 1, 'badminton', 'racquets', 'good', 'Shoes', 'shoes', 10000001, 'NZD', now())`), /market_listings_price_minor_check/);
    await assert.rejects(admin.query(`INSERT INTO market_listings (seller_player_id, club_id, sport, category, condition, title, search_text, price_minor, currency, city, expires_at) VALUES (3, 1, 'badminton', 'racquets', 'good', 'Shoes', 'shoes', 1, 'NZD', '12 Queen St', now())`), /market_listings_city_check/);
    await assert.rejects(admin.query(`INSERT INTO market_listings (seller_player_id, club_id, seller_club_id, sport, category, condition, title, search_text, price_minor, currency, expires_at) VALUES (3, 1, ${club2}, 'badminton', 'racquets', 'good', 'Shoes', 'shoes', 1, 'NZD', now())`), /market_listings_seller_club_check/);
    await assert.rejects(admin.query(`INSERT INTO market_listings (seller_player_id, club_id, sport, category, condition, title, search_text, price_minor, currency, expires_at, renewals) VALUES (3, 1, 'badminton', 'racquets', 'good', 'Shoes', 'shoes', 1, 'NZD', now(), 4)`), /market_listings_renewals_check/);
  });

  test("0033: the old market_photo_states is gone, the new one answers listing, position, file and state only; DELETE stays for Task 5's forgetMarket", async () => {
    assert.deepEqual(await rows(`SELECT to_regprocedure('market_photo_states(bigint[])') AS old`), [{ old: null }]);
    const out = await rows(
      `SELECT unnest(p.proargnames) AS name, unnest(p.proargmodes) AS mode FROM pg_proc p WHERE p.oid = 'market_photo_states(bigint[], integer)'::regprocedure`,
    );
    assert.deepEqual(out.filter((r) => r.mode === "t").map((r) => r.name), ["listing_id", "position", "url", "state"]);
    // forgetMarket (Task 5) deletes the membership, listings, questions asked, commitments and notices in the app's role.
    for (const t of ["market_members", "market_listings", "market_questions", "market_commitments", "market_notices", "market_listing_photos"]) {
      assert.equal((await rows(`SELECT has_table_privilege('luvallplay_app', $1, 'DELETE') AS ok`, [t]))[0].ok, true, t);
    }
    for (const p of ["TRUNCATE", "REFERENCES", "TRIGGER"]) {
      assert.equal((await rows(`SELECT has_table_privilege('luvallplay_app', 'market_listings', $1) AS ok`, [p]))[0].ok, false, p);
    }
  });

  for (const mode of ["off", "enforce"] as const) {
    describe(`TENANT_SCOPE=${mode}`, () => {
      let db: LockDb;
      /** Joins the real way. */
      async function join(playerId: number, displayName = `Seller ${playerId}`) {
        const r = await joinMarket(db, playerId, { adultConfirmed: true, rulesVersion: MARKET_RULES_VERSION, displayName }, { env: ON });
        assert.equal(r.ok, true, `${playerId}: ${JSON.stringify(r)}`);
        return r.ok ? r.value : null!;
      }
      /** Lists an item the real way, with one fresh approved photo unless told otherwise. */
      async function list(sellerId: number, more: Record<string, unknown> = {}, status = "approved") {
        const r = await createListing(db, sellerId, item([await photo(sellerId, status)], more), { env: ON });
        assert.equal(r.ok, true, JSON.stringify(r));
        return r.ok ? r.value.id : 0;
      }
      const look = (viewerId: number, q: Parameters<typeof browse>[2] = {}) => browse(db, viewerId, q, { env: ON });

      before(async () => {
        await database.closeDatabase();
        process.env.TENANT_SCOPE = mode;
        db = { query: (text, params) => database.sql.query(text, params), connect: () => database.sql.connect() } as LockDb;
      });
      beforeEach(async () => {
        await admin.query(`TRUNCATE market_contact_reveals, market_commitments, market_questions, market_listing_photos, market_listings, market_members, user_blocks, social_profiles, player_suspensions CASCADE`);
        await admin.query(`DELETE FROM player_photos WHERE purpose = 'market'`);
        await admin.query(`DELETE FROM tenant_modules WHERE module_id = 'marketplace'`);
        await admin.query(`UPDATE club_members SET status = 'active'`);
        await marketOn(1, true);
        await marketOn(club2, true);
      });

      test("the connection is what the mode says", async () => {
        const who = (await db.query(`SELECT current_user AS role, current_setting('app.tenant_id', true) AS club, (SELECT count(*)::int FROM tenant_modules WHERE module_id = 'marketplace') AS seen`)).rows[0];
        if (mode === "enforce") assert.deepEqual(who, { role: "luvallplay_app", club: "1", seen: 1 });
        else assert.equal(who.seen, 2);
      });

      test("access: the person's Marketplace clubs, across clubs, through the switch; nobody else", async () => {
        assert.deepEqual(await marketAccess(db, MIA, ON), { ok: true, clubIds: [1], member: false, rulesCurrent: false });
        assert.deepEqual(await marketAccess(db, LINH, ON), { ok: true, clubIds: [club2], member: false, rulesCurrent: false }, "a club this connection isn't scoped to");
        assert.deepEqual(await marketAccess(db, SIONE, ON), { ok: true, clubIds: [1, club2], member: false, rulesCurrent: false });
        for (const id of [999999, DELETED, 0, -1, 1.5, Number.NaN, "3" as unknown as number]) assert.deepEqual(await marketAccess(db, id, ON), OFF, String(id));
        // Nothing open, or only the club's row: off.
        assert.deepEqual(await marketAccess(db, MIA, KEYS), OFF);
        assert.deepEqual(await marketAccess(db, MIA), OFF, "the process's own settings");
        // Production: the pilot list only.
        assert.deepEqual(await marketAccess(db, SIONE, prod(String(club2))), { ok: true, clubIds: [club2], member: false, rulesCurrent: false });
        assert.deepEqual(await marketAccess(db, MIA, prod(String(club2))), OFF);
        // The club switches it off: off, whatever the pilot list says.
        await marketOn(1, false);
        assert.deepEqual(await marketAccess(db, MIA, ON), OFF);
        assert.deepEqual(await marketAccess(db, SIONE, ON), { ok: true, clubIds: [club2], member: false, rulesCurrent: false });
        // Social's module row opens nothing here.
        await admin.query(`INSERT INTO tenant_modules (tenant_id, module_id, enabled) VALUES (1, 'social', true) ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = true`);
        assert.deepEqual(await marketAccess(db, MIA, ON), OFF);
        await admin.query(`DELETE FROM tenant_modules WHERE module_id = 'social'`);
      });

      test("a suspension from the Marketplace or from everything closes it; one from Social alone doesn't", async () => {
        await suspend(db, { playerId: MIA, scope: "social", until: null, reasonCode: "spam", actorId: null }, KEYS);
        assert.equal((await marketAccess(db, MIA, ON)).ok, true);
        await suspend(db, { playerId: MIA, scope: "market", until: null, reasonCode: "scam", actorId: null }, KEYS);
        assert.deepEqual(await marketAccess(db, MIA, ON), SUSPENDED);
        assert.deepEqual(await joinMarket(db, MIA, { adultConfirmed: true, rulesVersion: MARKET_RULES_VERSION, displayName: "Mia" }, { env: ON }), SUSPENDED);
        await suspend(db, { playerId: PETE, scope: "all", until: null, reasonCode: "scam", actorId: null }, KEYS);
        assert.deepEqual(await marketAccess(db, PETE, ON), SUSPENDED);
        // In a club without the Marketplace a suspended person learns nothing new.
        await marketOn(1, false);
        assert.deepEqual(await marketAccess(db, MIA, ON), OFF);
      });

      test("joining needs 18+ said as exactly true, the current rules, and a name that passes; joining again keeps the membership", async () => {
        const input = (more: Record<string, unknown>) => ({ adultConfirmed: true, rulesVersion: MARKET_RULES_VERSION, displayName: "Mia G", ...more });
        for (const adultConfirmed of [false, undefined, null, "true", 1]) assert.deepEqual(await joinMarket(db, MIA, input({ adultConfirmed }), { env: ON }), { ok: false, code: "adult_required" }, String(adultConfirmed));
        for (const rulesVersion of ["2025-01", "", undefined, 202612]) assert.deepEqual(await joinMarket(db, MIA, input({ rulesVersion }), { env: ON }), { ok: false, code: "rules_outdated" }, String(rulesVersion));
        // No name given and no social profile to take one from.
        assert.deepEqual(await joinMarket(db, MIA, input({ displayName: undefined }), { env: ON }), { ok: false, code: "name_required" });
        assert.deepEqual(await joinMarket(db, MIA, input({ displayName: "x".repeat(41) }), { env: ON }), { ok: false, code: "name_too_long" });
        for (const displayName of ["faggot", "mia@example.com", "zalo 0912345678"]) assert.deepEqual(await joinMarket(db, MIA, input({ displayName }), { env: ON }), { ok: false, code: "not_allowed" }, displayName);
        assert.deepEqual(await joinMarket(db, MIA, input({}), { env: {} }), OFF);
        assert.deepEqual(await rows(`SELECT * FROM market_members`), [], "a refused join writes nothing");

        const joined = await joinMarket(db, MIA, input({ displayName: "  Smash   Queen " }), { env: ON });
        assert.ok(joined.ok);
        assert.deepEqual(Object.keys(joined.value).sort(), ["displayName", "joinedAt", "publicId"]);
        assert.match(joined.value.publicId, /^[0-9A-Za-z]{12}$/);
        assert.equal(joined.value.displayName, "Smash Queen");
        assert.deepEqual(await marketAccess(db, MIA, ON), { ok: true, clubIds: [1], member: true, rulesCurrent: true });
        // Again: the same membership; the rules accepted now are recorded.
        await admin.query(`UPDATE market_members SET rules_version = '2025-01' WHERE player_id = $1`, [MIA]);
        assert.deepEqual(await marketAccess(db, MIA, ON), { ok: true, clubIds: [1], member: true, rulesCurrent: false });
        const again = await joinMarket(db, MIA, input({ displayName: "Someone Else" }), { env: ON });
        assert.ok(again.ok);
        assert.deepEqual(again.value, joined.value);
        assert.equal((await rows(`SELECT rules_version FROM market_members WHERE player_id = $1`, [MIA]))[0].rules_version, MARKET_RULES_VERSION);

        // Someone with a social profile joins under its name when they give none.
        await admin.query(`INSERT INTO social_profiles (player_id, public_id, display_name, adult_confirmed_at, rules_version) VALUES ($1, $2, 'Pete the Smasher', now(), '2026-12')`, [PETE, newPublicId()]);
        const pete = await joinMarket(db, PETE, input({ displayName: undefined }), { env: ON });
        assert.equal(pete.ok && pete.value.displayName, "Pete the Smasher");
      });

      test("a listing: stored as checked, with its photos in order, never a club listing from the player's path", async () => {
        await join(MIA);
        const [a, b] = [await photo(MIA), await photo(MIA)];
        const made = await createListing(db, MIA, { ...item([b, a]), sellerClubId: 1, seller_club_id: 1, status: "sold", terms_version: 9 } as never, { env: ON });
        assert.ok(made.ok, JSON.stringify(made));
        const row = (await rows(`SELECT seller_player_id, club_id, seller_club_id, status, title, price_minor, currency, city, terms_version, renewals, search_text, expires_at - created_at = interval '30 days' AS life FROM market_listings`))[0];
        assert.deepEqual(row, {
          seller_player_id: MIA,
          club_id: 1,
          seller_club_id: null,
          status: "active",
          title: "Yonex Astrox 88D, 4U",
          price_minor: 12000,
          currency: "NZD",
          city: "Wellington",
          terms_version: 1,
          renewals: 0,
          search_text: "yonex astrox 88d, 4u restrung in october. a small chip on the frame.",
          life: true,
        });
        assert.deepEqual(await rows(`SELECT position, photo_id FROM market_listing_photos ORDER BY position`), [{ position: 1, photo_id: b }, { position: 2, photo_id: a }]);
        assert.equal(made.value.mine, true);
        assert.equal(made.value.own?.status, "active");
        assert.equal(made.value.photoUrl, made.value.photos[0].url, "the first photo is the cover");
        assert.equal(made.value.unverified, true);
        assert.equal(made.value.club, null);
        assert.equal(made.value.seller?.publicId, (await rows(`SELECT public_id FROM market_members WHERE player_id = $1`, [MIA]))[0].public_id);
        assert.equal(made.value.seller?.displayName, `Seller ${MIA}`);
        assert.deepEqual(made.value.seller?.rating, { average: null, count: 0 });
        assert.deepEqual(made.value.deliveryOptions, ["pickup", "meetup"]);
      });

      test("a listing is refused for someone who hasn't joined, a club that isn't theirs, words that break the rules, and photos that aren't theirs to use", async () => {
        const ph = await photo(MIA);
        assert.deepEqual(await createListing(db, MIA, item([ph]), { env: ON }), { ok: false, code: "not_member" }, "not joined");
        await join(MIA);
        assert.deepEqual(await createListing(db, MIA, item([ph]), { env: {} }), { ok: false, code: "not_member" }, "no Marketplace");
        assert.deepEqual(await createListing(db, MIA, item([ph], { clubId: club2 }), { env: ON }), { ok: false, code: "not_member" }, "not her club");
        await admin.query(`UPDATE market_members SET rules_version = '2025-01' WHERE player_id = $1`, [MIA]);
        assert.deepEqual(await createListing(db, MIA, item([ph]), { env: ON }), { ok: false, code: "not_member" }, "rules not current");
        await join(MIA);
        // The rules (Task 1's checkListing): the first problem in form order.
        const refused = async (more: Record<string, unknown>, code: string) => assert.deepEqual(await createListing(db, MIA, item([ph], more), { env: ON }), { ok: false, code }, JSON.stringify(more));
        await refused({ title: "ab" }, "title_required");
        await refused({ title: "Racket, email me at mia@example.com" }, "not_allowed");
        await refused({ description: "Call 021 555 1234 after six" }, "not_allowed");
        await refused({ title: "Shoes, zalo me" }, "not_allowed");
        await refused({ title: "Vape pen, barely used" }, "banned_item");
        await refused({ priceMinor: 10_000_001 }, "price_invalid");
        await refused({ sport: "tennis" }, "sport_invalid");
        await refused({ photoIds: [] }, "photos_required");
        await refused({ city: "12 Queen Street" }, "city_invalid");
        await refused({ city: "W" }, "city_invalid");
        // The town is screened like the title (security review L4).
        await refused({ city: "Zalo samlee" }, "city_invalid");
        await refused({ city: "Telegram" }, "city_invalid");
        // Photos: someone else's, a Gallery photo, another club's, refused by the check, deleted, a listing photo already in a listing.
        const others = [await photo(PETE), await photo(MIA, "approved", { purpose: "gallery" }), await photo(MIA, "approved", { clubId: club2 }), await photo(MIA, "rejected"), 99999999];
        for (const other of others) assert.deepEqual(await createListing(db, MIA, item([ph, other]), { env: ON }), { ok: false, code: "photo_not_found" }, String(other));
        const deleted = await photo(MIA);
        await admin.query(`UPDATE player_photos SET deleted_at = now() WHERE id = $1`, [deleted]);
        assert.deepEqual(await createListing(db, MIA, item([deleted]), { env: ON }), { ok: false, code: "photo_not_found" });
        assert.deepEqual(await rows(`SELECT id FROM market_listings`), [], "nothing written");
        assert.equal((await createListing(db, MIA, item([ph]), { env: ON })).ok, true);
        assert.deepEqual(await createListing(db, MIA, item([ph]), { env: ON }), { ok: false, code: "photo_not_found" }, "one photo, one listing");
        // No city is allowed: the town is optional.
        assert.equal((await createListing(db, MIA, item([await photo(MIA)], { city: undefined }), { env: ON })).ok, true);
      });

      test("at most 20 active listings: the 21st is refused, and 25 at once leave 20", async () => {
        await join(MIA);
        for (let i = 0; i < MARKET_LIMITS.activePerSeller; i++) await list(MIA, { title: `Shuttle tube ${i + 1}` });
        assert.deepEqual(await createListing(db, MIA, item([await photo(MIA)]), { env: ON }), { ok: false, code: "too_many_active" });
        // A sold one frees a place.
        const first = Number((await rows(`SELECT min(id) AS id FROM market_listings`))[0].id);
        assert.deepEqual(await markSold(db, MIA, first, { env: ON }), { ok: true, value: null });
        assert.equal((await createListing(db, MIA, item([await photo(MIA)]), { env: ON })).ok, true);

        await join(PETE);
        const photos = await Promise.all(Array.from({ length: 25 }, () => photo(PETE)));
        // More than the lock's queue (20) may be turned away while waiting; none gets past the cap.
        const settled = await Promise.allSettled(photos.map((p, i) => createListing(db, PETE, item([p], { title: `Grip pack ${i + 1}` }), { env: ON })));
        const made = settled.filter((s) => s.status === "fulfilled" && s.value.ok).length;
        for (const s of settled) {
          if (s.status === "rejected") assert.match(String(s.reason?.message), /gave up waiting/);
          else if (!s.value.ok) assert.equal(s.value.code, "too_many_active");
        }
        assert.ok(made <= MARKET_LIMITS.activePerSeller && made > 0, String(made));
        assert.equal(Number((await rows(`SELECT count(*)::int AS n FROM market_listings WHERE seller_player_id = $1 AND status = 'active'`, [PETE]))[0].n), made);
        // Twelve more, one at a time: the cap, exactly.
        for (let i = 0; i < 12; i++) await createListing(db, PETE, item([await photo(PETE)], { title: `Grip pack extra ${i}` }), { env: ON });
        assert.equal(Number((await rows(`SELECT count(*)::int AS n FROM market_listings WHERE seller_player_id = $1 AND status = 'active'`, [PETE]))[0].n), MARKET_LIMITS.activePerSeller);
      });

      test("Review Focus 5: a listing whose photo waits for a check isn't in browse; its seller sees it waiting; approval brings it in", async () => {
        await join(MIA);
        const ok = await list(MIA, { title: "Court shoes, size 42" });
        const ph = await photo(MIA, "needs_review");
        const made = await createListing(db, MIA, item([await photo(MIA), ph], { title: "Grip tape, ten rolls" }), { env: ON });
        assert.ok(made.ok);
        assert.equal(made.value.own?.photoCheck, "waiting");
        assert.deepEqual(ids(await look(PETE)), [ok]);
        assert.deepEqual(await getListing(db, PETE, made.value.id, { env: ON }), NOT_FOUND);
        const mine = await getListing(db, MIA, made.value.id, { env: ON });
        assert.ok(mine.ok);
        assert.equal(mine.value.own?.photoCheck, "waiting");
        await admin.query(`UPDATE player_photos SET status = 'approved' WHERE id = $1`, [ph]);
        assert.deepEqual(ids(await look(PETE)), [made.value.id, ok]);
        const seen = await getListing(db, PETE, made.value.id, { env: ON });
        assert.ok(seen.ok);
        assert.equal(seen.value.own, null);
        assert.equal(seen.value.photos.length, 2);
        // A photo an admin later hides takes the listing out again (checked on every read).
        await admin.query(`UPDATE player_photos SET status = 'hidden' WHERE id = $1`, [ph]);
        assert.deepEqual(ids(await look(PETE)), [ok]);
        assert.deepEqual(await getListing(db, PETE, made.value.id, { env: ON }), NOT_FOUND);
        assert.equal((await getListing(db, MIA, made.value.id, { env: ON })).ok && "seen", "seen");
      });

      test("Review Focus 2: terms can't change under a buyer: a confirmed buyer blocks edits; a change withdraws waiting buyers and bumps the terms", async () => {
        await join(MIA);
        const id = await list(MIA);
        const commit = (buyerId: number, state: string) =>
          admin.query(`INSERT INTO market_commitments (listing_id, buyer_id, state, terms_version, email_share_consented_at) VALUES ($1, $2, $3, 1, now())`, [id, buyerId, state]);
        await commit(PETE, "requested");
        await commit(QUINN, "requested");
        // A change that isn't a term (the town, the category): same terms, buyers stay.
        const town = await updateListing(db, MIA, id, { city: "Lower Hutt", category: "other" }, { env: ON });
        assert.ok(town.ok);
        assert.equal(town.value.termsVersion, 1);
        assert.deepEqual(await rows(`SELECT state FROM market_commitments ORDER BY buyer_id`), [{ state: "requested" }, { state: "requested" }]);
        // The price: a new terms version, and each waiting buyer is withdrawn.
        const price = await updateListing(db, MIA, id, { priceMinor: 15000 }, { env: ON });
        assert.ok(price.ok);
        assert.equal(price.value.termsVersion, 2);
        assert.deepEqual(await rows(`SELECT state FROM market_commitments ORDER BY buyer_id`), [{ state: "withdrawn" }, { state: "withdrawn" }]);
        // The same price again isn't a change.
        assert.equal((await updateListing(db, MIA, id, { priceMinor: 15000 }, { env: ON })).ok && "same", "same");
        assert.equal((await rows(`SELECT terms_version FROM market_listings WHERE id = $1`, [id]))[0].terms_version, 2);
        // The photo order is a term (the cover).
        const [p1, p2] = [await photo(MIA), await photo(MIA)];
        const photos = await updateListing(db, MIA, id, { photoIds: [p1, p2] }, { env: ON });
        assert.ok(photos.ok);
        assert.deepEqual([photos.value.termsVersion, photos.value.photos.map((p) => p.position)], [3, [1, 2]]);
        assert.equal((await updateListing(db, MIA, id, { photoIds: [p2, p1] }, { env: ON })).ok && "reordered", "reordered");
        assert.equal((await rows(`SELECT terms_version FROM market_listings WHERE id = $1`, [id]))[0].terms_version, 4);

        // A confirmed buyer (the listing committed): no edit until the seller releases them.
        await admin.query(`UPDATE market_listings SET status = 'committed' WHERE id = $1`, [id]);
        await admin.query(`INSERT INTO market_commitments (listing_id, buyer_id, state, terms_version, email_share_consented_at) VALUES ($1, $2, 'confirmed', 4, now())`, [id, SIONE]);
        for (const patch of [{ priceMinor: 9000 }, { description: "Now with a cover." }, { city: "Porirua" }]) assert.deepEqual(await updateListing(db, MIA, id, patch, { env: ON }), { ok: false, code: "committed" });
        assert.deepEqual(await rows(`SELECT price_minor, terms_version, city FROM market_listings WHERE id = $1`, [id]), [{ price_minor: 15000, terms_version: 4, city: "Lower Hutt" }]);
      });

      test("an edit is checked as a new listing is, takes only the fields a seller may change, and only the seller's own", async () => {
        await join(MIA);
        await join(PETE);
        const id = await list(MIA);
        for (const patch of [{ status: "sold" }, { sellerTenantId: 2 }, { sellerClubId: 1 }, { termsVersion: 1 }, { hiddenAt: null }, null, "x"]) {
          assert.deepEqual(await updateListing(db, MIA, id, patch as never, { env: ON }), { ok: false, code: "invalid" }, JSON.stringify(patch));
        }
        assert.deepEqual(await updateListing(db, MIA, id, { title: "Call me on 0212345678" }, { env: ON }), { ok: false, code: "not_allowed" });
        assert.deepEqual(await updateListing(db, MIA, id, { title: "Cigarettes" }, { env: ON }), { ok: false, code: "banned_item" });
        assert.deepEqual(await updateListing(db, MIA, id, { photoIds: [await photo(PETE)] }, { env: ON }), { ok: false, code: "photo_not_found" });
        assert.deepEqual(await updateListing(db, MIA, id, { city: "Flat 2, 3 Main Rd" }, { env: ON }), { ok: false, code: "city_invalid" });
        assert.deepEqual(await updateListing(db, MIA, id, { city: "Zаlo" }, { env: ON }), { ok: false, code: "city_invalid" });
        // Someone else, an id nobody has, something that isn't an id: all alike.
        for (const [who, which] of [[PETE, id], [MIA, 99999999], [MIA, "1" as unknown as number], [MIA, -1]] as const) {
          assert.deepEqual(await updateListing(db, who, which, { priceMinor: 1 }, { env: ON }), NOT_FOUND);
          assert.deepEqual(await renewListing(db, who, which, { env: ON }), NOT_FOUND);
          assert.deepEqual(await markSold(db, who, which, { env: ON }), NOT_FOUND);
          assert.deepEqual(await removeListing(db, who, which, { env: ON }), NOT_FOUND);
        }
        assert.deepEqual(await rows(`SELECT status, price_minor, terms_version FROM market_listings`), [{ status: "active", price_minor: 12000, terms_version: 1 }]);
        // Changing the photos lets go of the old ones: they can be used again.
        const old = Number((await rows(`SELECT photo_id FROM market_listing_photos WHERE listing_id = $1`, [id]))[0].photo_id);
        assert.equal((await updateListing(db, MIA, id, { photoIds: [await photo(MIA)] }, { env: ON })).ok, true);
        assert.equal((await createListing(db, MIA, item([old]), { env: ON })).ok, true);
      });

      test("moderation wins: a hidden or moderator-removed listing can't be edited, renewed, sold or removed by its seller, and stays out of sight", async () => {
        await join(MIA);
        const hidden = await list(MIA, { title: "Hidden racket" });
        const removed = await list(MIA, { title: "Removed racket" });
        await admin.query(`UPDATE market_listings SET hidden_at = now() WHERE id = $1`, [hidden]);
        await admin.query(`UPDATE market_listings SET status = 'removed', removed_by_moderation = true WHERE id = $1`, [removed]);
        for (const id of [hidden, removed]) {
          assert.deepEqual(await updateListing(db, MIA, id, { title: "Totally fine racket" }, { env: ON }), NOT_FOUND);
          assert.deepEqual(await renewListing(db, MIA, id, { env: ON }), NOT_FOUND);
          assert.deepEqual(await markSold(db, MIA, id, { env: ON }), NOT_FOUND);
          assert.deepEqual(await removeListing(db, MIA, id, { env: ON }), NOT_FOUND);
          assert.deepEqual(await getListing(db, PETE, id, { env: ON }), NOT_FOUND);
        }
        assert.deepEqual(await rows(`SELECT title, hidden_at IS NOT NULL AS hidden, status FROM market_listings ORDER BY id`), [
          { title: "Hidden racket", hidden: true, status: "active" },
          { title: "Removed racket", hidden: false, status: "removed" },
        ]);
        assert.deepEqual(ids(await look(PETE)), []);
        // The seller sees their hidden listing (as hidden); a moderator's removal is gone for them too.
        const own = await getListing(db, MIA, hidden, { env: ON });
        assert.equal(own.ok && own.value.own?.hidden, true);
        assert.deepEqual(await getListing(db, MIA, removed, { env: ON }), NOT_FOUND);
      });

      test("renewing: up to three times, each 30 days from now; an expired listing comes back; then renewals_used", async () => {
        await join(MIA);
        const id = await list(MIA);
        await admin.query(`UPDATE market_listings SET status = 'expired', expires_at = now() - interval '1 day' WHERE id = $1`, [id]);
        for (let i = 1; i <= MARKET_LIMITS.renewals; i++) {
          const r = await renewListing(db, MIA, id, { env: ON });
          assert.ok(r.ok, JSON.stringify(r));
          assert.deepEqual([r.value.own?.status, r.value.own?.renewals], ["active", i]);
        }
        assert.deepEqual((await rows(`SELECT expires_at > now() + interval '29 days' AS fresh FROM market_listings`))[0], { fresh: true });
        assert.deepEqual(await renewListing(db, MIA, id, { env: ON }), { ok: false, code: "renewals_used" });
        // Sold or removed by the seller: nothing to renew.
        const sold = await list(MIA);
        await markSold(db, MIA, sold, { env: ON });
        assert.deepEqual(await renewListing(db, MIA, sold, { env: ON }), NOT_FOUND);
        // An expired listing coming back counts against the cap of 20 live ones.
        const back = await list(MIA, { title: "Expired racket" });
        await admin.query(`UPDATE market_listings SET status = 'expired', expires_at = now() - interval '1 day' WHERE id = $1`, [back]);
        await admin.query(`UPDATE market_listings SET status = 'expired' WHERE id = $1`, [id]);
        const live = [];
        for (let i = 0; i < MARKET_LIMITS.activePerSeller; i++) live.push(await list(MIA, { title: `Live racket ${i + 1}` }));
        assert.deepEqual(await renewListing(db, MIA, back, { env: ON }), { ok: false, code: "too_many_active" });
        assert.deepEqual((await rows(`SELECT status, renewals FROM market_listings WHERE id = $1`, [back]))[0], { status: "expired", renewals: 0 });
        await markSold(db, MIA, live[0], { env: ON });
        assert.equal((await renewListing(db, MIA, back, { env: ON })).ok, true, "one under the cap again");
      });

      test("expiry: past-date active listings become expired, once; they leave browse", async () => {
        await join(MIA);
        const [old, fresh, committed] = [await list(MIA, { title: "Old shoes" }), await list(MIA, { title: "New shoes" }), await list(MIA, { title: "Kept shoes" })];
        await admin.query(`UPDATE market_listings SET expires_at = now() - interval '1 hour' WHERE id = ANY($1::bigint[])`, [[old, committed]]);
        await admin.query(`UPDATE market_listings SET status = 'committed' WHERE id = $1`, [committed]);
        // Out of browse the moment the date passes, before the job runs.
        assert.deepEqual(ids(await look(PETE)), [fresh]);
        assert.equal(await expireListings(db, new Date()), 1);
        assert.equal(await expireListings(db, new Date()), 0, "idempotent");
        assert.deepEqual(await rows(`SELECT id::int, status FROM market_listings ORDER BY id`), [
          { id: old, status: "expired" },
          { id: fresh, status: "active" },
          { id: committed, status: "committed" },
        ]);
        // With a later clock, the fresh one too.
        assert.equal(await expireListings(db, new Date(Date.now() + 31 * 24 * 3600 * 1000)), 1);
        const own = await getListing(db, MIA, old, { env: ON });
        assert.equal(own.ok && own.value.own?.status, "expired", "the seller still sees their expired listing");
        assert.deepEqual(await getListing(db, PETE, old, { env: ON }), NOT_FOUND);
      });

      test("sold and removed leave browse; the seller still sees them", async () => {
        await join(MIA);
        const [a, b, c] = [await list(MIA, { title: "Racket one" }), await list(MIA, { title: "Racket two" }), await list(MIA, { title: "Racket three" })];
        assert.deepEqual(await markSold(db, MIA, a, { env: ON }), { ok: true, value: null });
        assert.deepEqual(await removeListing(db, MIA, b, { env: ON }), { ok: true, value: null });
        assert.deepEqual(ids(await look(PETE)), [c]);
        const sold = await getListing(db, MIA, a, { env: ON });
        assert.equal(sold.ok && sold.value.own?.status, "sold");
        assert.deepEqual(await markSold(db, MIA, b, { env: ON }), NOT_FOUND, "removed is final for selling");
      });

      test("browse never shows a blocked person's listing (either way), a suspended or deleted seller's, or a hidden one", async () => {
        await join(MIA);
        await join(PETE);
        const mia = await list(MIA, { title: "Mia's racket" });
        const pete = await list(PETE, { title: "Pete's racket" });
        assert.deepEqual(ids(await look(QUINN)), [pete, mia]);
        await admin.query(`INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [QUINN, MIA]);
        assert.deepEqual(ids(await look(QUINN)), [pete]);
        assert.deepEqual(await getListing(db, QUINN, mia, { env: ON }), NOT_FOUND);
        assert.deepEqual(ids(await look(MIA)), [pete, mia], "a block of Quinn hides nothing of Pete's");
        await admin.query(`TRUNCATE user_blocks`);
        await admin.query(`INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [MIA, QUINN]);
        assert.deepEqual(ids(await look(QUINN)), [pete], "the other way too");
        await admin.query(`TRUNCATE user_blocks`);
        // A suspension from Social alone leaves the seller's listings in sight; one from the Marketplace or from everything takes them out.
        await suspend(db, { playerId: PETE, scope: "social", until: null, reasonCode: "spam", actorId: null }, KEYS);
        assert.deepEqual(ids(await look(QUINN)), [pete, mia]);
        await suspend(db, { playerId: MIA, scope: "all", until: null, reasonCode: "scam", actorId: null }, KEYS);
        assert.deepEqual(ids(await look(QUINN)), [pete]);
        assert.deepEqual(await getListing(db, QUINN, mia, { env: ON }), NOT_FOUND);
        await admin.query(`TRUNCATE player_suspensions`);
        await suspend(db, { playerId: PETE, scope: "market", until: null, reasonCode: "scam", actorId: null }, KEYS);
        assert.deepEqual(ids(await look(QUINN)), [mia]);
        assert.deepEqual(await getListing(db, QUINN, pete, { env: ON }), NOT_FOUND);
        await admin.query(`UPDATE players SET deleted_at = now() WHERE id = $1`, [MIA]);
        try {
          assert.deepEqual(ids(await look(QUINN)), []);
          assert.deepEqual(await getListing(db, QUINN, mia, { env: ON }), NOT_FOUND);
        } finally {
          await admin.query(`UPDATE players SET deleted_at = NULL WHERE id = $1`, [MIA]);
        }
        // A seller who left the club: their listings leave with them.
        await admin.query(`UPDATE club_members SET status = 'disabled' WHERE user_id = $1 AND tenant_id = 1`, [MIA]);
        assert.deepEqual(ids(await look(QUINN)), []);
      });

      test("browse: the viewer's Marketplace clubs only, across clubs; filters; paging", async () => {
        await join(MIA);
        await join(PETE);
        const shoes = await list(MIA, { title: "Court shoes, size 42", category: "shoes", sport: "pickleball", city: "Lower Hutt", description: "Worn twice." });
        const racket = await list(PETE, { title: "Vợt Yonex cũ", description: "Còn tốt", city: "Wellington" });
        const hanoi = await abroad(LINH, "Lining Axforce racket");
        const club = await abroad(LINH, "Club shuttles, a tube", { club: true });
        // Club 1's people see club 1's; club 2's see club 2's, with the club listing's badge; someone in both sees all.
        assert.deepEqual(ids(await look(QUINN)), [racket, shoes]);
        assert.deepEqual(ids(await look(LINH)), [club, hanoi]);
        const both = await look(SIONE);
        assert.deepEqual(ids(both), [club, hanoi, racket, shoes]);
        const card = both.listings.find((l) => l.id === club)!;
        assert.deepEqual(card.club, { name: "Hanoi Smash" });
        assert.ok(card.photoUrl?.startsWith(STORE), "another club's photo, read across clubs");
        assert.equal(both.listings.find((l) => l.id === hanoi)!.club, null);
        assert.deepEqual(Object.keys(card).sort(), ["category", "city", "club", "condition", "cover", "createdAt", "currency", "deliveryOptions", "id", "photoCount", "photoUrl", "priceMinor", "seller", "sport", "title"]);
        assert.deepEqual(await look(PETE, {}).then((p) => p.listings.find((l) => l.id === racket)?.currency), "NZD");
        // Nothing for someone with no Marketplace.
        assert.deepEqual(await browse(db, QUINN, {}, { env: {} }), { listings: [], next: null, search: null });
        assert.deepEqual(await getListing(db, QUINN, racket, { env: {} }), NOT_FOUND);
        assert.deepEqual(await getListing(db, QUINN, hanoi, { env: ON }), NOT_FOUND, "another club's market");

        // Filters.
        assert.deepEqual(ids(await look(SIONE, { sport: "pickleball" })), [shoes]);
        assert.deepEqual(ids(await look(SIONE, { category: "shoes" })), [shoes]);
        assert.deepEqual(ids(await look(SIONE, { city: "lower hutt" })), [shoes]);
        assert.deepEqual(ids(await look(SIONE, { text: "SIZE 42" })), [shoes]);
        assert.deepEqual(ids(await look(SIONE, { text: "vot yonex" })), [racket], "folded: no accents needed");
        assert.deepEqual(ids(await look(SIONE, { text: "vợt" })), [racket]);
        assert.deepEqual(ids(await look(SIONE, { text: "racket" })), [hanoi]);
        assert.deepEqual(ids(await look(SIONE, { text: "  " })), [club, hanoi, racket, shoes], "blank text is no filter");
        assert.deepEqual(ids(await look(SIONE, { category: "nope" as never })), []);

        // A search for % or _ matches only a literal one.
        const percent = await list(MIA, { title: "Grips, 50% off" });
        const under = await list(MIA, { title: "Grip_tape pack" });
        assert.deepEqual(ids(await look(QUINN, { text: "50%" })), [percent]);
        assert.deepEqual(ids(await look(QUINN, { text: "p_t" })), [under]);
        assert.deepEqual(ids(await look(QUINN, { text: "p%t" })), []);
        assert.deepEqual(ids(await look(QUINN, { text: "\\\\\\" })), []);
        // A word under 3 characters is left out of the search ("%" alone is then nothing).
        assert.deepEqual(ids(await look(QUINN, { text: "%" })), []);

        // Paging: newest first, a cursor that skips nothing.
        await admin.query(`UPDATE market_listings SET created_at = '2026-11-01T09:00:00.123456Z' WHERE club_id = 1`);
        const all = ids(await look(QUINN));
        assert.equal(all.length, 4);
        const first = await browse(db, QUINN, {}, { env: ON, limit: 3 });
        assert.equal(first.listings.length, 3);
        assert.ok(first.next);
        const second = await browse(db, QUINN, { before: first.next!.before, beforeId: first.next!.beforeId }, { env: ON, limit: 3 });
        assert.deepEqual([...ids(first), ...ids(second)], all);
        assert.equal(second.next, null);
        assert.deepEqual(await look(QUINN, { before: "not a time", beforeId: 1 }), { listings: [], next: null, search: null });
      });

      test("one listing: a seller's name and public id, never their account; the notice for a player's listing; the badge for a club's", async () => {
        await join(MIA, "Smash Queen");
        const id = await list(MIA);
        const seen = await getListing(db, PETE, id, { env: ON });
        assert.ok(seen.ok);
        const text = JSON.stringify(seen.value);
        for (const secret of ["mia.member@golden.test", "Golden3", `"sellerPlayerId"`]) assert.ok(!text.includes(secret), secret);
        assert.equal(seen.value.seller?.displayName, "Smash Queen");
        assert.equal(seen.value.unverified, true);
        assert.equal(seen.value.mine, false);
        assert.equal(seen.value.own, null);
        assert.equal(seen.value.termsVersion, 1);
        const club = await abroad(LINH, "Club shuttles", { club: true });
        const clubSeen = await getListing(db, SIONE, club, { env: ON });
        assert.ok(clubSeen.ok);
        assert.deepEqual([clubSeen.value.club, clubSeen.value.seller, clubSeen.value.unverified], [{ name: "Hanoi Smash" }, null, false]);
      });

      test("market_photo_states answers only for listings the viewer may see, and a waiting file only to the seller", async () => {
        await join(MIA);
        const shown = await list(MIA, { title: "Shown racket" });
        const waiting = await list(MIA, { title: "Waiting racket" }, "needs_review");
        const hidden = await list(MIA, { title: "Hidden racket" });
        const removed = await list(MIA, { title: "Removed racket" });
        const moderated = await list(MIA, { title: "Moderated racket" });
        const sold = await list(MIA, { title: "Sold racket" });
        const hanoi = await abroad(LINH, "Lining racket");
        await admin.query(`UPDATE market_listings SET hidden_at = now() WHERE id = $1`, [hidden]);
        await admin.query(`UPDATE market_listings SET status = 'removed' WHERE id = $1`, [removed]);
        await admin.query(`UPDATE market_listings SET status = 'removed', removed_by_moderation = true WHERE id = $1`, [moderated]);
        await admin.query(`UPDATE market_listings SET status = 'sold' WHERE id = $1`, [sold]);
        await admin.query(`INSERT INTO market_commitments (listing_id, buyer_id, state, terms_version, email_share_consented_at) VALUES ($1, $2, 'confirmed', 1, now())`, [sold, QUINN]);
        const all = [shown, waiting, hidden, removed, moderated, sold, hanoi];
        const states = async (viewer: number) =>
          (await db.query(`SELECT listing_id::int AS id, position, url IS NOT NULL AS file, state FROM market_photo_states($1::bigint[], $2)`, [all, viewer])).rows.map((r) => [r.id, r.file, r.state]);
        assert.deepEqual(await states(PETE), [[shown, true, "approved"], [waiting, false, "waiting"]], "club 1: shown ones; no waiting file; nothing hidden, removed, sold to someone else or abroad");
        assert.deepEqual(await states(QUINN), [[shown, true, "approved"], [waiting, false, "waiting"], [sold, true, "approved"]], "the confirmed buyer of the sold one");
        assert.deepEqual(await states(LINH), [[hanoi, true, "approved"]], "club 2 only");
        assert.deepEqual(await states(SIONE), [[shown, true, "approved"], [waiting, false, "waiting"], [hanoi, true, "approved"]], "both clubs");
        assert.deepEqual(
          await states(MIA),
          [[shown, true, "approved"], [waiting, true, "waiting"], [hidden, true, "approved"], [removed, true, "approved"], [sold, true, "approved"]],
          "the seller: every own listing but a moderator's removal, waiting file included",
        );
        assert.deepEqual(await states(999999), []);
      });

      test("a long Korean description is saved and found; a check the database refuses is `invalid`, never an error", async () => {
        await join(MIA);
        const hangul = "배드민턴라켓".repeat(400).slice(0, 2000);
        const made = await createListing(db, MIA, item([await photo(MIA)], { title: "요넥스 라켓", description: hangul }), { env: ON });
        assert.ok(made.ok, JSON.stringify(made).slice(0, 300));
        assert.deepEqual(ids(await look(PETE, { text: "배드민턴" })), [made.value.id]);
        assert.deepEqual(ids(await look(PETE, { text: "요넥스" })), [made.value.id]);
        const edited = await updateListing(db, MIA, made.value.id, { description: `${"라켓".repeat(999)}!` }, { env: ON });
        assert.ok(edited.ok, JSON.stringify(edited).slice(0, 300));
        // Any check the database refuses (here a stricter one added for the test) comes back as `invalid`, with nothing written.
        await admin.query(`ALTER TABLE market_listings ADD CONSTRAINT zz_test_short_search CHECK (char_length(search_text) < 60) NOT VALID`);
        try {
          const before = await rows(`SELECT count(*)::int AS n FROM market_listings`);
          assert.deepEqual(await createListing(db, MIA, item([await photo(MIA)], { description: "A long enough description to break the test's own check." }), { env: ON }), { ok: false, code: "invalid" });
          assert.deepEqual(await rows(`SELECT count(*)::int AS n FROM market_listings`), before);
          assert.deepEqual(await updateListing(db, MIA, made.value.id, { description: "Also long enough to break the test's own check, again." }, { env: ON }), { ok: false, code: "invalid" });
          assert.deepEqual(
            await createClubListing(db, OLIVIA, 1, { ...item([await photo(OLIVIA)], { description: "A long enough description to break the test's own check." }), clubId: undefined }, { env: ON }),
            { ok: false, code: "invalid" },
          );
        } finally {
          await admin.query(`ALTER TABLE market_listings DROP CONSTRAINT zz_test_short_search`);
        }
      });

      test("search text: at most 100 characters read, words under 3 characters left out; only short words find nothing", async () => {
        await join(MIA);
        const shoes = await list(MIA, { title: "Court shoes, size 42", category: "shoes" });
        assert.deepEqual(ids(await look(PETE, { text: "court" })), [shoes]);
        assert.deepEqual(ids(await look(PETE, { text: "size 42" })), [shoes], "42 is left out; size still searches");
        assert.deepEqual(ids(await look(PETE, { text: "42" })), [], "only short words: nothing, rather than a scan");
        assert.deepEqual(ids(await look(PETE, { text: "zz court" })), [shoes]);
        // Past the first 100 characters nothing is read.
        assert.deepEqual(ids(await look(PETE, { text: `${"ab ".repeat(40)}court` })), []);
        assert.deepEqual(ids(await look(PETE, { text: `court ${"x".repeat(100_000)}` })), [], "a 100-character word that matches nothing");
        assert.deepEqual(ids(await look(PETE, { text: `${"court ".repeat(1000)}` })), [shoes], "long input is cut, not refused");
      });

      test("a club listing needs the club's owner or admin, and the club's Marketplace", async () => {
        const input = async (who: number) => ({ ...item([await photo(who)]), clubId: undefined });
        const made = await createClubListing(db, OLIVIA, 1, await input(OLIVIA), { env: ON });
        assert.ok(made.ok, JSON.stringify(made));
        assert.deepEqual(made.value.club, { name: "Three Wolves Badminton Club" });
        assert.deepEqual(await rows(`SELECT seller_player_id, club_id, seller_club_id FROM market_listings`), [{ seller_player_id: OLIVIA, club_id: 1, seller_club_id: 1 }]);
        assert.equal((await createClubListing(db, ADAM, 1, await input(ADAM), { env: ON })).ok, true, "an admin");
        assert.deepEqual(await createClubListing(db, MIA, 1, await input(MIA), { env: ON }), { ok: false, code: "forbidden" }, "a member");
        assert.deepEqual(await createClubListing(db, OLIVIA, club2, await input(OLIVIA), { env: ON }), { ok: false, code: "forbidden" }, "another club");
        await marketOn(1, false);
        assert.deepEqual(await createClubListing(db, OLIVIA, 1, await input(OLIVIA), { env: ON }), { ok: false, code: "forbidden" }, "the club's Marketplace off");
        await marketOn(1, true);
        assert.deepEqual(await createClubListing(db, OLIVIA, 1, await input(OLIVIA), { env: {} }), { ok: false, code: "forbidden" }, "not on the switch");
        // The club listing is in browse with its badge, for the club's people.
        await join(MIA);
        const card = (await look(MIA)).listings.find((l) => l.id === made.value.id);
        assert.deepEqual(card?.club, { name: "Three Wolves Badminton Club" });
        // The owner's own player path doesn't reach the club's listing.
        assert.deepEqual(await updateListing(db, OLIVIA, made.value.id, { priceMinor: 1 }, { env: ON }), NOT_FOUND);
        // A club's listing is the club's: the creating admin's own suspension, a viewer's block of them, or their leaving don't take it away.
        await suspend(db, { playerId: OLIVIA, scope: "all", until: null, reasonCode: "scam", actorId: null }, KEYS);
        await admin.query(`INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [MIA, OLIVIA]);
        await admin.query(`UPDATE club_members SET status = 'disabled' WHERE user_id = $1 AND tenant_id = 1`, [OLIVIA]);
        assert.ok(ids(await look(MIA)).includes(made.value.id));
        assert.equal((await getListing(db, MIA, made.value.id, { env: ON })).ok, true);
        // The club's own state does: a moderator's hide, or the club's Marketplace off.
        await admin.query(`UPDATE market_listings SET hidden_at = now() WHERE id = $1`, [made.value.id]);
        assert.ok(!ids(await look(MIA)).includes(made.value.id));
        await admin.query(`UPDATE market_listings SET hidden_at = NULL WHERE id = $1`, [made.value.id]);
        await marketOn(1, false);
        assert.deepEqual(await getListing(db, MIA, made.value.id, { env: ON }), NOT_FOUND);
      });
    });
  }
});
