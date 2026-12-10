// Marketplace plan, Task 5: deleting an account deletes its Marketplace data
// (lib/marketplace/data-rights.ts forgetMarket, called by both delete paths
// BEFORE forgetSocial), and "Download my data" includes it (exportMarket).
// Against a real Postgres, with two clubs, once as the database owner
// (TENANT_SCOPE=off) and once as the app's role for one club
// (TENANT_SCOPE=enforce). Made-up people only. The search of every table for
// what is left of a person is tests/social-rights.test.ts's (it reads the
// Marketplace's tables from the migrations too, and its real deletes now
// carry a Marketplace trail).
import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import pg from "pg";
import { MARKET_RULES_VERSION } from "@luvallplay/core/marketplace";
import { migrate } from "../scripts/db/migrate.mjs";
import { activeSuspension, suspend } from "../lib/moderation/suspensions.ts";
import { joinMarket } from "../lib/marketplace/members.ts";
import { createClubListing, createListing, type LockDb } from "../lib/marketplace/listings.ts";
import { browse, getListing } from "../lib/marketplace/browse.ts";
import { answer, ask, listQuestions } from "../lib/marketplace/questions.ts";
import { commit, confirmBuyer, listCommitments } from "../lib/marketplace/commitments.ts";
import { contactFor } from "../lib/marketplace/contact.ts";
import { listNotices } from "../lib/marketplace/notices.ts";
import { exportMarket, forgetMarket } from "../lib/marketplace/data-rights.ts";
import { forgetSocial } from "../lib/social/data-rights.ts";
import { memoryStorage, setPublicStorage, type MemoryStorage } from "../lib/storage.ts";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `market_rights_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");
const STORE = "https://store.example/files";
const key = () => randomBytes(32).toString("base64");
const NOT_FOUND = { ok: false, code: "not_found" } as const;
type TxClient = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; command?: string }>; release(destroy?: Error | boolean): void };
type TestDb = LockDb & { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>; connect: () => Promise<TxClient> };
const MARKET_TABLES = ["market_members", "market_listings", "market_listing_photos", "market_questions", "market_commitments", "market_contact_reveals", "market_notices"];

describe("deleting an account deletes its Marketplace data; the download includes it", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const saved = { ...process.env };
  let admin: pg.Client;
  let database: typeof import("../lib/database.ts");
  let account: typeof import("../lib/app-account.ts");
  let website: typeof import("../app/api/profile/delete/route.ts");
  let auth: typeof import("../lib/player-auth.ts");
  let exporter: typeof import("../lib/player-export.ts");
  let players: typeof import("../lib/player-db.ts");
  let club2 = 0;
  let store: MemoryStorage;
  // Seed accounts in Three Wolves (club 1): 1 Olivia (owner), 2 Adam (admin), 3 Mia, 4 Pete, 5 Quinn, 7 Sione (also in club 2), 8 Tama.
  const OLIVIA = 1;
  const MIA = 3;
  const PETE = 4;
  const QUINN = 5;
  const SIONE = 7;
  const TAMA = 8;
  const KEYS = { MODERATION_KEKS: `m1:${key()}`, CONTACT_INDEX_KEYS: `i1:${key()}` };
  const ON = { MARKET_AVAILABILITY: "available", ...KEYS };
  const opt = { env: ON };
  const rows = async (text: string, params: unknown[] = []) => (await admin.query(text, params)).rows;
  const one = async (text: string, params: unknown[] = []) => (await rows(text, params))[0];
  const count = async (text: string, params: unknown[] = []) => Number((await one(`SELECT count(*)::int AS n FROM ${text}`, params)).n);
  let n = 0;

  /** A new account, a member of the clubs named, signed in. */
  async function person(first: string, last: string, clubs: number[] = [1]) {
    const email = `${first.toLowerCase()}.${++n}@market-rights.test`;
    const id = Number((await one(`INSERT INTO players (email, first_name, last_name) VALUES ($1, $2, $3) RETURNING id`, [email, first, last])).id);
    for (const club of clubs) await admin.query(`INSERT INTO club_members (tenant_id, user_id, role, status) VALUES ($1, $2, 'member', 'active')`, [club, id]);
    const token = `market-rights-token-${n}-${randomBytes(8).toString("hex")}`;
    await admin.query(`INSERT INTO player_sessions (player_id, token_hash, user_agent, expires_at) VALUES ($1, $2, 'test', now() + interval '60 days')`, [id, createHash("sha256").update(token).digest("hex")]);
    return { id, email, firstName: first, lastName: last, token };
  }
  type Person = Awaited<ReturnType<typeof person>>;
  const asPlayer = (p: Person) => p as unknown as Parameters<typeof account.deleteAccount>[0];
  /** A listing photo with its file in the store. */
  async function photo(playerId: number, clubId = 1) {
    const path = `market-photos/${playerId}/${++n}-d.jpg`;
    const url = `${STORE}/${path}`;
    store.objects.set(path, { body: Buffer.from("x"), contentType: "image/jpeg" });
    const r = await one(
      `INSERT INTO player_photos (tenant_id, player_id, purpose, status, original_url, display_url, thumb_url, width, height, bytes)
       VALUES ($1, $2, 'market', 'approved', $3, $3, $3, 1200, 800, 1000) RETURNING id`,
      [clubId, playerId, url],
    );
    return { id: Number(r.id), url, path };
  }
  /** Every row of every Marketplace table, the photos, and the store's files. */
  async function everything() {
    const out: Record<string, unknown> = {};
    for (const t of [...MARKET_TABLES, "social_profiles", "social_posts", "player_suspensions"]) out[t] = await rows(`SELECT to_jsonb(t) AS row FROM ${t} t ORDER BY to_jsonb(t)::text`);
    out.player_photos = await rows(`SELECT to_jsonb(t) AS row FROM player_photos t WHERE id > 10 ORDER BY id`);
    out.files = [...store.objects.keys()].sort();
    return out;
  }
  const accountRow = (id: number) => one(`SELECT email, deleted_at, (SELECT count(*)::int FROM player_sessions s WHERE s.player_id = p.id) AS sessions FROM players p WHERE id = $1`, [id]);
  async function quietly(fn: () => Promise<unknown>): Promise<string[]> {
    const lines: string[] = [];
    const real = console.error;
    console.error = (...args: unknown[]) => void lines.push(args.map(String).join(" "));
    try {
      await fn();
    } finally {
      console.error = real;
    }
    return lines;
  }
  /** A database whose transaction client can fail a statement, and which remembers what was sent. */
  function spying(db: TestDb, fail: (text: string, nth: number) => unknown = () => null) {
    const sent: string[] = [];
    const seen = new Map<string, number>();
    const spy = {
      query: db.query,
      connect: async () => {
        const client = await db.connect();
        return {
          release: (e?: Error | boolean) => client.release(e),
          query: async (text: string, params?: unknown[]) => {
            sent.push(text);
            const nth = (seen.get(text) ?? 0) + 1;
            seen.set(text, nth);
            const error = fail(text, nth);
            if (error) throw error;
            return client.query(text, params);
          },
        };
      },
    } as TestDb;
    return { spy, sent };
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
    await admin.query(`SELECT setval(pg_get_serial_sequence('players', 'id'), 800000)`);
    // A club's listing needs the club's contact address (Task 6).
    await admin.query(`UPDATE tenants SET sports = '{badminton,pickleball}', terms = terms || '{"contact_email": "hello@wolves.test"}'::jsonb WHERE slug = 'three-wolves'`);
    club2 = (
      await admin.query(
        `INSERT INTO tenants (slug, name, status, country, region, timezone, currency, languages, sports, payment_mode, incorporated, stripe_status, bank_details, theme, terms)
         SELECT 'hanoi-smash', 'Hanoi Smash', status, 'VN', 'han', 'Asia/Ho_Chi_Minh', 'VND', languages, '{badminton}', payment_mode, incorporated, 'none', '{}'::jsonb, theme, terms FROM tenants WHERE slug = 'three-wolves' RETURNING id`,
      )
    ).rows[0].id;
    await admin.query(`INSERT INTO club_members (tenant_id, user_id, role, status) VALUES ($1, $2, 'member', 'active')`, [club2, SIONE]);
    process.env.POSTGRES_URL = urlFor(NAME);
    process.env.DATABASE_DRIVER = "postgres";
    process.env.TENANT_SLUG = "three-wolves";
    delete process.env.TENANT_SCOPE;
    delete process.env.APP_DATABASE_URL;
    delete process.env.ARENA_TABLE_PREFIX;
    delete process.env.VERCEL_ENV;
    delete process.env.MARKET_PILOT_TENANTS;
    delete process.env.SOCIAL_PILOT_TENANTS;
    delete process.env.RESEND_API_KEY;
    delete process.env.PII_READS;
    delete process.env.CONTACT_KEKS;
    // The real delete paths read their keys and the switch from the deployment's settings.
    Object.assign(process.env, ON);
    database = await import("../lib/database.ts");
    account = await import("../lib/app-account.ts");
    website = await import("../app/api/profile/delete/route.ts");
    auth = await import("../lib/player-auth.ts");
    exporter = await import("../lib/player-export.ts");
    players = await import("../lib/player-db.ts");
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

  test("the app's role may delete what forgetMarket deletes, and never a reveal", async () => {
    for (const t of ["market_members", "market_listings", "market_listing_photos", "market_questions", "market_commitments", "market_notices"]) {
      assert.equal((await one(`SELECT has_table_privilege('luvallplay_app', $1, 'DELETE') AS ok`, [t])).ok, true, t);
    }
    assert.equal((await one(`SELECT has_table_privilege('luvallplay_app', 'market_contact_reveals', 'DELETE') AS ok`)).ok, false);
    assert.equal((await one(`SELECT has_table_privilege('luvallplay_app', 'market_contact_reveals', 'UPDATE') AS ok`)).ok, false);
    // 0034: the listing photos of another club are deleted by a function that runs as its owner, callable by the app's role only.
    const fn = "market_forget_listing_photos(integer, bigint[])";
    assert.deepEqual(
      await one(`SELECT p.prosecdef AS definer, p.proconfig AS config, has_function_privilege('luvallplay_app', $1, 'EXECUTE') AS app, has_function_privilege('public', $1, 'EXECUTE') AS anyone FROM pg_proc p WHERE p.oid = $1::regprocedure`, [fn]),
      { definer: true, config: ["search_path=public, pg_temp"], app: true, anyone: false },
    );
  });

  for (const mode of ["off", "enforce"] as const) {
    describe(`TENANT_SCOPE=${mode}`, () => {
      let db: TestDb;
      const join = async (playerId: number, displayName: string) => {
        const r = await joinMarket(db, playerId, { adultConfirmed: true, rulesVersion: MARKET_RULES_VERSION, displayName }, opt);
        assert.equal(r.ok, true, JSON.stringify(r));
        return r.ok ? r.value.publicId : "";
      };
      async function list(sellerId: number, title = "Yonex Astrox 88D, 4U", photos = 1) {
        const pics = [];
        for (let i = 0; i < photos; i++) pics.push(await photo(sellerId));
        const r = await createListing(
          db,
          sellerId,
          { clubId: 1, title, description: "Restrung in October.", priceMinor: 12000, category: "racquets", condition: "good", sport: "badminton", city: "Wellington", photoIds: pics.map((p) => p.id) },
          opt,
        );
        assert.equal(r.ok, true, JSON.stringify(r));
        return { id: r.ok ? r.value.id : 0, pics };
      }
      async function committed(buyerId: number, listingId: number) {
        const r = await commit(db, buyerId, listingId, { termsVersion: 1, consentToShareEmail: true }, opt);
        assert.equal(r.ok, true, JSON.stringify(r));
        return r.ok ? r.value.id : 0;
      }
      async function confirmed(sellerId: number, buyerId: number, listingId: number) {
        const c = await committed(buyerId, listingId);
        assert.deepEqual(await confirmBuyer(db, sellerId, c, opt), { ok: true, value: null });
        return c;
      }
      const status = async (id: number) => (await one(`SELECT status FROM market_listings WHERE id = $1`, [id]))?.status;
      const browsed = async (viewer: number) => (await browse(db, viewer, {}, opt)).listings.map((l) => l.id);

      before(async () => {
        await database.closeDatabase();
        process.env.TENANT_SCOPE = mode;
        db = { query: (text: string, params?: unknown[]) => database.sql.query(text, params), connect: () => database.sql.connect() } as unknown as TestDb;
      });
      beforeEach(async () => {
        await admin.query(`TRUNCATE market_notices, market_contact_reveals, market_commitments, market_questions, market_listing_photos, market_listings, market_members, user_blocks, player_suspensions, content_reports, moderation_actions, moderation_evidence CASCADE`);
        await admin.query(`TRUNCATE social_post_photos, social_follows, social_tags, social_kudos, social_comments, social_posts, social_club_bans, social_profiles`);
        await admin.query(`DELETE FROM player_photos WHERE id > 10`);
        await admin.query(`DELETE FROM club_roles WHERE player_id >= 800000 OR (tenant_id = $1)`, [club2]);
        await admin.query(
          `INSERT INTO tenant_modules (tenant_id, module_id, enabled) VALUES (1, 'marketplace', true), ($1, 'marketplace', true), (1, 'social', true), ($1, 'social', true) ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = true`,
          [club2],
        );
        store = memoryStorage(STORE);
        setPublicStorage(store);
        for (const [p, name] of [[MIA, "Mia M"], [PETE, "Pete P"], [QUINN, "Quinn Q"], [SIONE, "Sione S"], [TAMA, "Tama T"]] as const) await join(p, name);
      });

      /**
       * Sam, with one of everything in the Marketplace: two listings (one
       * with two photos, Quinn waiting on it and Pete's answered question;
       * one reserved for Mia, the two having swapped emails), a question and a
       * waiting commitment on Tama's listing, a confirmed commitment on Pete's
       * listing (Sam and Pete swapped emails too), notices, a Social
       * suspension, and a listing photo never put in a listing.
       */
      async function samWithEverything() {
        const sam = await person("Samwise", "Sellington");
        const publicId = await join(sam.id, "Sam the Seller");
        const tamas = await list(TAMA, "Tama's shuttles tube");
        const petes = await list(PETE, "Pete's court shoes 42");
        const first = await list(sam.id, "Samword racquet one", 2);
        const second = await list(sam.id, "Samword racquet two");
        const quinnWaits = await committed(QUINN, first.id);
        const peteAsks = await ask(db, PETE, first.id, "Is the grip original?", opt);
        assert.equal(peteAsks.ok, true);
        const peteQ = peteAsks.ok ? peteAsks.value.id : 0;
        assert.equal((await answer(db, sam.id, peteQ, "Samword yes it is", opt)).ok, true);
        const miaConfirmed = await confirmed(sam.id, MIA, second.id);
        assert.equal((await contactFor(db, MIA, second.id, opt)).ok, true);
        assert.equal((await contactFor(db, sam.id, second.id, opt)).ok, true);
        const samAsks = await ask(db, sam.id, tamas.id, "Samword how many shuttles?", opt);
        assert.equal(samAsks.ok, true);
        const samOnTamas = await committed(sam.id, tamas.id);
        const samOnPetes = await confirmed(PETE, sam.id, petes.id);
        assert.equal((await contactFor(db, sam.id, petes.id, opt)).ok, true);
        const loose = await photo(sam.id);
        assert.equal((await suspend(db, { playerId: sam.id, scope: "social", until: null, reasonCode: "harassment", actorId: OLIVIA }, ON)).ok, true);
        return { sam, publicId, tamas, petes, first, second, quinnWaits, peteQ, miaConfirmed, samQ: samAsks.ok ? samAsks.value.id : 0, samOnTamas, samOnPetes, loose };
      }

      test("the connection is what the mode says", async () => {
        const who = (await db.query(`SELECT current_user AS role, current_setting('app.tenant_id', true) AS club`)).rows[0];
        if (mode === "enforce") assert.deepEqual(who, { role: "luvallplay_app", club: "1" });
        else assert.notEqual(who.role, "luvallplay_app");
      });

      test("forgetMarket: their listings, photos, questions, commitments, notices and membership are deleted; the reveal log keeps ids; the suspension stays", async () => {
        const s = await samWithEverything();
        const sam = s.sam.id;
        const reveals = await rows(`SELECT listing_id::int, viewer_id, other_id, other_club_id FROM market_contact_reveals ORDER BY id`);
        assert.equal(reveals.length, 3);
        assert.equal((await listNotices(db, sam)).length > 0, true);

        const done = await forgetMarket(db, sam);
        assert.deepEqual(done, { listings: 2, questions: 1, commitments: 2, notices: 3, photos: 3, ratingsRemoved: 0, ratingsAnonymised: 0, trades: 0, clubListingsMoved: 0, clubListingsLeft: [], filesLeft: 0 });

        // Deleted, not marked.
        assert.equal(await count(`market_listings WHERE seller_player_id = $1`, [sam]), 0);
        assert.equal(await count(`market_listings WHERE id = ANY($1::bigint[])`, [[s.first.id, s.second.id]]), 0);
        assert.equal(await count(`market_listing_photos WHERE listing_id = ANY($1::bigint[])`, [[s.first.id, s.second.id]]), 0);
        assert.equal(await count(`market_questions WHERE asker_id = $1 OR listing_id = ANY($2::bigint[])`, [sam, [s.first.id, s.second.id]]), 0, "theirs, and others' on their listings");
        assert.equal(await count(`market_commitments WHERE buyer_id = $1 OR listing_id = ANY($2::bigint[])`, [sam, [s.first.id, s.second.id]]), 0, "theirs, and others' on their listings");
        assert.equal(await count(`market_notices WHERE player_id = $1 OR listing_id = ANY($2::bigint[])`, [sam, [s.first.id, s.second.id]]), 0, "theirs, and others' about their listings");
        assert.equal(await count(`market_members WHERE player_id = $1`, [sam]), 0);
        // The listings' photos are gone, rows and files; the photo never listed is forgetSocial's (it sweeps every listing photo).
        assert.deepEqual((await rows(`SELECT id FROM player_photos WHERE player_id = $1`, [sam])).map((r) => r.id), [s.loose.id]);
        for (const p of [...s.first.pics, ...s.second.pics]) assert.ok(!store.objects.has(p.path), p.path);
        assert.ok(store.objects.has(s.loose.path));
        // The reveal log is append only: its rows stay, ids and times only.
        assert.deepEqual(await rows(`SELECT listing_id::int, viewer_id, other_id, other_club_id FROM market_contact_reveals ORDER BY id`), reveals);
        // A suspension outlives the account; the account itself is not this function's.
        assert.equal((await activeSuspension(db, { playerId: sam }, "social", ON))?.reasonCode, "harassment");
        assert.deepEqual([(await accountRow(sam)).deleted_at, (await accountRow(sam)).sessions], [null, 1]);

        // Everyone else's side. Their listings are gone from browse and from the buyer who was confirmed on one.
        for (const viewer of [MIA, PETE, QUINN, TAMA]) {
          const seen = await browsed(viewer);
          assert.ok(!seen.includes(s.first.id) && !seen.includes(s.second.id), String(viewer));
        }
        assert.deepEqual(await getListing(db, MIA, s.second.id, opt), NOT_FOUND, "Mia's reserved listing is removed for her");
        assert.deepEqual(await contactFor(db, MIA, s.second.id, opt), NOT_FOUND);
        assert.deepEqual((await listNotices(db, MIA)).filter((x) => x.listingId === s.second.id), []);
        // Pete's listing, reserved for Sam, is back for everyone; his buyer list is empty; contact is over.
        assert.equal(await status(s.petes.id), "active");
        assert.ok((await browsed(MIA)).includes(s.petes.id));
        const left = await listCommitments(db, PETE, s.petes.id, opt);
        assert.deepEqual(left.ok && left.value, []);
        assert.equal((await commit(db, QUINN, s.petes.id, { termsVersion: 1, consentToShareEmail: true }, opt)).ok, true, "someone else can commit now");
        // Tama's listing: Sam's question and commitment are gone, the listing is as it was.
        assert.equal(await status(s.tamas.id), "active");
        const qs = await listQuestions(db, TAMA, s.tamas.id, opt);
        assert.deepEqual(qs.ok && qs.value, []);
        // Nothing they wrote is found in the Marketplace's tables.
        const text = JSON.stringify(await Promise.all(MARKET_TABLES.map((t) => rows(`SELECT to_jsonb(t) AS row FROM ${t} t`))));
        for (const w of ["Samword", "Sam the Seller", s.publicId]) assert.ok(!text.includes(w), w);

        // Again: nothing to do. And someone who never joined.
        assert.deepEqual(await forgetMarket(db, sam), { listings: 0, questions: 0, commitments: 0, notices: 0, photos: 0, ratingsRemoved: 0, ratingsAnonymised: 0, trades: 0, clubListingsMoved: 0, clubListingsLeft: [], filesLeft: 0 });
        assert.deepEqual(await forgetMarket(db, (await person("Never", "Joined")).id), { listings: 0, questions: 0, commitments: 0, notices: 0, photos: 0, ratingsRemoved: 0, ratingsAnonymised: 0, trades: 0, clubListingsMoved: 0, clubListingsLeft: [], filesLeft: 0 });
        await assert.rejects(() => forgetMarket(db, 0), /account id/);
        await assert.rejects(() => forgetMarket({ query: db.query } as TestDb, sam), /connect\(\)/);
        // forgetSocial, after it, takes the photo never listed.
        await forgetSocial(db, sam);
        assert.equal(await count(`player_photos WHERE player_id = $1`, [sam]), 0);
        assert.ok(!store.objects.has(s.loose.path));
      });

      test("a listing's photo blocks forgetSocial while the listing exists: forgetMarket must go first", async () => {
        const lee = await person("Lee", "Lister");
        await join(lee.id, "Lee L");
        const l = await list(lee.id);
        // In the wrong order, forgetSocial can't delete a photo a listing still uses: it fails and every row is back,
        // but the store had already removed the file, so the live listing has lost its picture.
        const before = await everything();
        // RESTRICT: Postgres 16 says 23503, Postgres 18 (CI) says 23001.
        await assert.rejects(() => forgetSocial(db, lee.id), (e: { code?: string }) => e.code === "23001" || e.code === "23503");
        assert.deepEqual({ ...(await everything()), files: null }, { ...before, files: null });
        assert.ok(!store.objects.has(l.pics[0].path), "the file went first");
        await forgetMarket(db, lee.id);
        await forgetSocial(db, lee.id);
        assert.equal(await count(`market_listings WHERE id = $1`, [l.id]), 0);
        assert.equal(await count(`player_photos WHERE player_id = $1`, [lee.id]), 0);
      });

      test("a club's listing they created stays the club's: it moves to the club's first owner, photos too; with nobody left to run it, it goes", async () => {
        const ada = await person("Ada", "Clubadmin", [1, club2]);
        await admin.query(`INSERT INTO club_roles (tenant_id, player_id, role) VALUES (1, $1, 'admin'), ($2, $1, 'admin')`, [ada.id, club2]);
        const pic = await photo(ada.id);
        const made = await createClubListing(
          db,
          ada.id,
          1,
          { title: "Club demo racquets", description: "From the club's shop.", priceMinor: 5000, category: "racquets", condition: "new", sport: "badminton", city: "Wellington", photoIds: [pic.id] },
          opt,
        );
        assert.equal(made.ok, true, JSON.stringify(made));
        const clubListing = made.ok ? made.value.id : 0;
        // One in the other club, written as Admin would (under `enforce` this connection can't file a photo there).
        const there = await photo(ada.id, club2);
        const elsewhere = Number(
          (
            await one(
              `INSERT INTO market_listings (seller_player_id, club_id, seller_club_id, sport, category, condition, title, search_text, price_minor, currency, expires_at)
               VALUES ($1, $2, $2, 'badminton', 'racquets', 'new', 'Hanoi club racquets', 'hanoi club racquets', 500000, 'VND', now() + interval '30 days') RETURNING id`,
              [ada.id, club2],
            )
          ).id,
        );
        await admin.query(`INSERT INTO market_listing_photos (listing_id, position, photo_id) VALUES ($1, 1, $2)`, [elsewhere, there.id]);
        await admin.query(`INSERT INTO club_roles (tenant_id, player_id, role) VALUES ($1, $2, 'owner')`, [club2, SIONE]);
        // Mia wants it: the club's admins (Ada too) get the notice.
        const mias = await committed(MIA, clubListing);

        let done: Awaited<ReturnType<typeof forgetMarket>> | undefined;
        const lines = await quietly(async () => {
          done = await forgetMarket(db, ada.id);
        });
        const seller = async (id: number) => (await one(`SELECT seller_player_id FROM market_listings WHERE id = $1`, [id]))?.seller_player_id;
        const photoOwner = async (id: number) => (await one(`SELECT player_id FROM player_photos WHERE id = $1`, [id]))?.player_id;
        // Club 1's: to Olivia, its owner, with its photo; Mia's commitment untouched; still in browse.
        assert.equal(await seller(clubListing), OLIVIA);
        assert.equal(await photoOwner(pic.id), OLIVIA);
        assert.ok(store.objects.has(pic.path));
        assert.equal(await count(`market_commitments WHERE id = $1 AND state = 'requested'`, [mias]), 1);
        assert.ok((await browsed(PETE)).includes(clubListing));
        if (mode === "off") {
          assert.deepEqual(done, { listings: 0, questions: 0, commitments: 0, notices: 1, photos: 0, ratingsRemoved: 0, ratingsAnonymised: 0, trades: 0, clubListingsMoved: 2, clubListingsLeft: [], filesLeft: 0 });
          assert.equal(await seller(elsewhere), SIONE);
          assert.equal(await photoOwner(there.id), SIONE);
          assert.deepEqual(lines, []);
        } else {
          // The other club's roles and photos are out of this connection's reach: the listing is left as it is, and said.
          assert.deepEqual(done, { listings: 0, questions: 0, commitments: 0, notices: 1, photos: 0, ratingsRemoved: 0, ratingsAnonymised: 0, trades: 0, clubListingsMoved: 1, clubListingsLeft: [elsewhere], filesLeft: 0 });
          assert.equal(await seller(elsewhere), ada.id);
          assert.equal(await photoOwner(there.id), ada.id);
          assert.deepEqual(lines, [`[market] account deletion: 1 club listing(s) of another club can't be handed to that club's owner from this deployment and still name the account: market_listings ids ${elsewhere}.`]);
        }
        // forgetSocial after it leaves the moved photos alone: they are the owner's now.
        await forgetSocial(db, ada.id);
        assert.ok(store.objects.has(pic.path));
        assert.equal(await photoOwner(pic.id), OLIVIA);

        // A club with no other owner or admin: nobody is left to run the listing, so it goes like their own.
        const bo = await person("Bo", "Lastadmin");
        const roles = await rows(`SELECT tenant_id, player_id, role FROM club_roles WHERE tenant_id = 1 ORDER BY player_id`);
        await admin.query(`DELETE FROM club_roles WHERE tenant_id = 1`);
        await admin.query(`INSERT INTO club_roles (tenant_id, player_id, role) VALUES (1, $1, 'admin')`, [bo.id]);
        try {
          const lone = await photo(bo.id);
          const orphan = Number(
            (
              await one(
                `INSERT INTO market_listings (seller_player_id, club_id, seller_club_id, sport, category, condition, title, search_text, price_minor, currency, expires_at)
                 VALUES ($1, 1, 1, 'badminton', 'racquets', 'new', 'Orphan racquets', 'orphan racquets', 500, 'NZD', now() + interval '30 days') RETURNING id`,
                [bo.id],
              )
            ).id,
          );
          await admin.query(`INSERT INTO market_listing_photos (listing_id, position, photo_id) VALUES ($1, 1, $2)`, [orphan, lone.id]);
          const gone = await forgetMarket(db, bo.id);
          assert.deepEqual([gone.listings, gone.photos, gone.clubListingsMoved], [1, 1, 0]);
          assert.equal(await count(`market_listings WHERE id = $1`, [orphan]), 0);
          assert.ok(!store.objects.has(lone.path));
        } finally {
          await admin.query(`DELETE FROM club_roles WHERE tenant_id = 1`);
          for (const r of roles) await admin.query(`INSERT INTO club_roles (tenant_id, player_id, role) VALUES ($1, $2, $3)`, [r.tenant_id, r.player_id, r.role]);
        }
      });

      test("the app's real delete: Marketplace first, then Social; if the photo store can't delete for now, 500 delete_failed and the account stays; trying again finishes", async () => {
        const s = await samWithEverything();
        const before = await everything();
        setPublicStorage({ ...store, delete: async (urls) => { throw Object.assign(new Error(`the store said no to ${urls.join(", ")}`), { name: "BlobError", code: "store_down" }); } });
        const lines = await quietly(async () => assert.deepEqual(await account.deleteAccount(asPlayer(s.sam)), { ok: false, status: 500, code: "delete_failed" }));
        assert.deepEqual(lines, ["[app-api] account not deleted: its Marketplace data couldn't be removed: BlobError (store_down)"]);
        // The Marketplace's rows were committed before the files were asked for; the files, Social and the account are as they were.
        const after = await everything();
        assert.equal(await count(`market_listings WHERE seller_player_id = $1`, [s.sam.id]), 0);
        assert.deepEqual(after.files, before.files, "every file is still there");
        for (const t of ["social_profiles", "social_posts", "player_suspensions"]) assert.deepEqual(after[t], before[t], t);
        assert.equal((await accountRow(s.sam.id)).deleted_at, null);
        assert.equal((await auth.sessionForToken(s.sam.token))?.player.id, s.sam.id, "still signed in");
        setPublicStorage(store);
        // A listing's photo would stop forgetSocial: this only works because the Marketplace goes first.
        // The listing files left behind are no row's now: Social's pass over their own folders removes them.
        assert.deepEqual(await account.deleteAccount(asPlayer(s.sam)), { ok: true });
        assert.notEqual((await accountRow(s.sam.id)).deleted_at, null);
        assert.equal(await auth.sessionForToken(s.sam.token), null);
        for (const [t, where] of [["market_listings", "seller_player_id"], ["market_questions", "asker_id"], ["market_commitments", "buyer_id"], ["market_notices", "player_id"], ["market_members", "player_id"], ["player_photos", "player_id"]] as const) {
          assert.equal(await count(`${t} WHERE ${where} = $1`, [s.sam.id]), 0, t);
        }
        assert.deepEqual([...store.objects.keys()].filter((k) => k.includes(`/${s.sam.id}/`)), []);
        assert.equal(await status(s.petes.id), "active");
        // The second pass finds nothing more.
        assert.equal((await forgetMarket(db, s.sam.id)).listings, 0);
      });

      test("the website's delete path does the same: 500 delete_failed and the cookie kept when it can't, everything gone when it can", async () => {
        const s = await samWithEverything();
        const before = await everything();
        const request = () => new Request("https://club.test/api/profile/delete", { method: "POST", headers: { cookie: `${auth.PLAYER_COOKIE}=${s.sam.token}`, "content-type": "application/json" }, body: JSON.stringify({ confirm: "DELETE" }) });
        setPublicStorage({ ...store, delete: async () => { throw new Error("the store said no"); } });
        let refused!: Response;
        const lines = await quietly(async () => {
          refused = await website.POST(request());
        });
        assert.deepEqual(lines, ["[profile] account not deleted: its Marketplace data couldn't be removed: Error"]);
        assert.deepEqual([refused.status, await refused.json(), refused.headers.get("set-cookie")], [500, { error: "delete_failed" }, null]);
        assert.deepEqual((await everything()).files, before.files);
        assert.equal((await accountRow(s.sam.id)).deleted_at, null);
        setPublicStorage(store);
        const done = await website.POST(request());
        assert.equal(done.status, 200);
        assert.equal(await count(`market_listings WHERE seller_player_id = $1`, [s.sam.id]), 0);
        assert.equal(await count(`market_members WHERE player_id = $1`, [s.sam.id]), 0);
        assert.notEqual((await accountRow(s.sam.id)).deleted_at, null);
      });

      test("a statement failing half way rolls everything back, files included; a deadlock is tried again, three times in all", async () => {
        const s = await samWithEverything();
        const before = await everything();
        const failing = spying(db, (text) => (/DELETE FROM market_members/.test(text) ? new Error("injected failure") : null));
        await assert.rejects(() => forgetMarket(failing.spy, s.sam.id), /injected failure/);
        assert.deepEqual(await everything(), before);
        // A swallowed error: only the COMMIT's own answer tells.
        const swallowing = {
          query: db.query,
          connect: async () => {
            const client = await db.connect();
            return {
              release: (e?: Error | boolean) => client.release(e),
              query: async (text: string, params?: unknown[]) => {
                if (/DELETE FROM market_notices/.test(text)) return client.query(`SELECT 1 FROM no_such_table_here`).catch(() => ({ rows: [] }));
                return client.query(text, params).catch(() => ({ rows: [] }));
              },
            };
          },
        } as TestDb;
        await assert.rejects(() => forgetMarket(swallowing, s.sam.id, { deleteFiles: async () => {} }), /didn't commit/);
        assert.deepEqual(await everything(), before);
        // The files are asked for only after the COMMIT: a COMMIT that fails, or the last statement losing three
        // deadlocks, leaves every row and every file, so no live listing loses its pictures.
        const commitFails = spying(db, (text) => (text === "COMMIT" ? new Error("connection lost at commit") : null));
        await assert.rejects(() => forgetMarket(commitFails.spy, s.sam.id), /connection lost at commit/);
        assert.deepEqual(await everything(), before);
        const lastLoses = spying(db, (text) => (/DELETE FROM market_members/.test(text) ? Object.assign(new Error("deadlock detected"), { code: "40P01" }) : null));
        await assert.rejects(() => forgetMarket(lastLoses.spy, s.sam.id), (e: { code?: string }) => e.code === "40P01");
        assert.equal(lastLoses.sent.filter((q) => q === "BEGIN").length, 3);
        assert.deepEqual(await everything(), before);

        const deadlock = () => Object.assign(new Error("deadlock detected"), { code: "40P01" });
        const always = spying(db, (text) => (/DELETE FROM market_commitments/.test(text) ? deadlock() : null));
        await assert.rejects(() => forgetMarket(always.spy, s.sam.id), (e: { code?: string }) => e.code === "40P01");
        assert.equal(always.sent.filter((q) => q === "BEGIN").length, 3);
        assert.deepEqual(await everything(), before);
        const twice = spying(db, (text, nth) => (/DELETE FROM market_commitments/.test(text) && nth <= 2 ? deadlock() : null));
        assert.equal((await forgetMarket(twice.spy, s.sam.id)).listings, 2);
        assert.equal(twice.sent.filter((q) => q === "BEGIN").length, 3);
        // Every statement ran on the transaction's connection, after the account's row was locked.
        const at = (re: RegExp) => twice.sent.findIndex((q) => re.test(q));
        assert.ok(at(/FROM players WHERE id = \$1 FOR UPDATE/) > at(/^BEGIN$/));
        assert.ok(at(/FROM players WHERE id = \$1 FOR UPDATE/) < at(/DELETE FROM market_listings/));
        // And the files went once the rows were committed.
        const lee = await person("Lee", "Later");
        await join(lee.id, "Lee L");
        const l = await list(lee.id);
        const order: string[] = [];
        const watched = spying(db);
        await forgetMarket(watched.spy, lee.id, {
          deleteFiles: async (urls) => {
            order.push(watched.sent.includes("COMMIT") ? "files after the commit" : "files before the commit");
            await store.delete(urls);
          },
        });
        assert.deepEqual(order, ["files after the commit"]);
        assert.ok(!store.objects.has(l.pics[0].path));
      });

      test("the export holds what they wrote and chose, and nothing written by others; other people by marketplace name and public id only", async () => {
        const s = await samWithEverything();
        const sam = s.sam.id;
        const out = await exportMarket(db, sam);
        assert.deepEqual(Object.keys(out).sort(), ["answers", "blocked", "commitments", "contacts", "listings", "member", "notices", "questions", "ratingsGiven", "ratingsReceived", "trades"]);
        assert.deepEqual({ ...out.member, adultConfirmedAt: null, joinedAt: null }, { publicId: s.publicId, displayName: "Sam the Seller", rulesVersion: MARKET_RULES_VERSION, adultConfirmedAt: null, joinedAt: null });
        assert.deepEqual(
          out.listings.map((l) => [l.id, l.title, l.status, l.priceMinor, l.currency, l.city, l.photoUrls.length]),
          [
            [s.first.id, "Samword racquet one", "active", 12000, "NZD", "Wellington", 2],
            [s.second.id, "Samword racquet two", "committed", 12000, "NZD", "Wellington", 1],
          ],
        );
        assert.deepEqual(out.listings[0].photoUrls, s.first.pics.map((p) => p.url));
        // Their answer, by question id; not the question (Pete wrote it).
        assert.deepEqual(out.answers.map((a) => [a.listingId, a.questionId, a.answer]), [[s.first.id, s.peteQ, "Samword yes it is"]]);
        // Their question; not the seller's listing words.
        assert.deepEqual(out.questions.map((q) => [q.id, q.listingId, q.state, q.body, q.answered]), [[s.samQ, s.tamas.id, "visible", "Samword how many shuttles?", false]]);
        assert.deepEqual(out.commitments.map((c) => [c.id, c.listingId, c.state]), [[s.samOnTamas, s.tamas.id, "requested"], [s.samOnPetes, s.petes.id, "confirmed"]]);
        assert.ok(out.commitments.every((c) => typeof c.emailShareConsentedAt === "string"));
        // Whose email they were given, and to whom theirs was given: by marketplace name and public id, never the email.
        const pids = Object.fromEntries((await rows(`SELECT player_id, public_id FROM market_members`)).map((r) => [Number(r.player_id), String(r.public_id)]));
        assert.deepEqual(
          out.contacts.map((c) => [c.listingId, c.direction, c.other]),
          [
            [s.second.id, "yours_was_given", { publicId: pids[MIA], displayName: "Mia M" }],
            [s.second.id, "you_were_given", { publicId: pids[MIA], displayName: "Mia M" }],
            [s.petes.id, "you_were_given", { publicId: pids[PETE], displayName: "Pete P" }],
          ],
        );
        assert.deepEqual(out.notices.map((x) => [x.kind, x.listingId]).sort(), [["confirmed", s.petes.id], ["wants_to_buy", s.first.id], ["wants_to_buy", s.second.id]].sort());

        // Nothing anyone else wrote; no real name, email or account id of anyone.
        const text = JSON.stringify(out);
        for (const other of ["Is the grip original?", "Tama's shuttles tube", "Pete's court shoes 42", "Quinn Q", pids[QUINN]]) assert.ok(!text.includes(other), other);
        const people = await rows(`SELECT email, last_name FROM players WHERE id = ANY($1::int[])`, [[MIA, PETE, QUINN, TAMA, sam]]);
        for (const p of people) for (const secret of [p.email, p.last_name]) assert.ok(!text.includes(String(secret)), String(secret));
        const walk = (v: unknown, path: string): void => {
          if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) {
            assert.doesNotMatch(k, /^(player_?id|seller_?player_?id|buyer_?id|asker_?id|viewer_?id|other_?id|first_?name|last_?name|email|phone.*)$/i, `${path}.${k}`);
            walk(x, `${path}.${k}`);
          }
        };
        walk(out, "");
        assert.deepEqual(await exportMarket(db, sam), out, "the same every time");
        // Someone no longer in sight keeps their public id, without a name.
        await admin.query(`INSERT INTO player_suspensions (player_id, scope, reason_code) VALUES ($1, 'market', 'spam')`, [MIA]);
        assert.deepEqual((await exportMarket(db, sam)).contacts[0].other, { publicId: pids[MIA], displayName: null });
        await admin.query(`DELETE FROM player_suspensions WHERE player_id = $1`, [MIA]);
        // A suspension from everything hides the name too; one from Social only doesn't; nor does a lifted one.
        await admin.query(`INSERT INTO player_suspensions (player_id, scope, reason_code) VALUES ($1, 'all', 'spam')`, [MIA]);
        assert.deepEqual((await exportMarket(db, sam)).contacts[0].other, { publicId: pids[MIA], displayName: null });
        await admin.query(`DELETE FROM player_suspensions WHERE player_id = $1`, [MIA]);
        await admin.query(`INSERT INTO player_suspensions (player_id, scope, reason_code) VALUES ($1, 'social', 'spam')`, [MIA]);
        assert.deepEqual((await exportMarket(db, sam)).contacts[0].other, { publicId: pids[MIA], displayName: "Mia M" });
        await admin.query(`DELETE FROM player_suspensions WHERE player_id = $1`, [MIA]);
        // A deleted account: the public id, no name.
        await admin.query(`UPDATE players SET deleted_at = now() WHERE id = $1`, [PETE]);
        try {
          assert.deepEqual((await exportMarket(db, sam)).contacts[2].other, { publicId: pids[PETE], displayName: null });
        } finally {
          await admin.query(`UPDATE players SET deleted_at = NULL WHERE id = $1`, [PETE]);
        }
        // A club's address they were given is named by the club's name, not a person.
        await admin.query(`INSERT INTO market_contact_reveals (listing_id, viewer_id, other_club_id) VALUES ($1, $2, 1)`, [s.tamas.id, sam]);
        const clubName = String((await one(`SELECT name FROM tenants WHERE id = 1`)).name);
        const last = (await exportMarket(db, sam)).contacts.at(-1);
        assert.deepEqual([last?.listingId, last?.direction, last?.other], [s.tamas.id, "you_were_given", { club: clubName }]);
        await admin.query(`DELETE FROM market_contact_reveals WHERE viewer_id = $1 AND other_club_id = 1`, [sam]);
        // Their email read by an admin of a club's listing they committed to: the club is named, never the admin (security review L6).
        await admin.query(`UPDATE market_listings SET seller_club_id = club_id WHERE id = $1`, [s.tamas.id]);
        await admin.query(`INSERT INTO market_contact_reveals (listing_id, viewer_id, other_id) VALUES ($1, $2, $3)`, [s.tamas.id, MIA, sam]);
        const given = (await exportMarket(db, sam)).contacts.at(-1);
        assert.deepEqual([given?.listingId, given?.direction, given?.other], [s.tamas.id, "yours_was_given", { club: clubName }]);
        // The admin's own download still names the buyer whose email they were given.
        assert.deepEqual((await exportMarket(db, MIA)).contacts.at(-1)?.other, { publicId: s.publicId, displayName: "Sam the Seller" });
        await admin.query(`DELETE FROM market_contact_reveals WHERE listing_id = $1 AND viewer_id = $2`, [s.tamas.id, MIA]);
        await admin.query(`UPDATE market_listings SET seller_club_id = NULL WHERE id = $1`, [s.tamas.id]);
        // People they blocked by a Marketplace id, by that id; a block made by a Social id isn't here (it's Social's).
        await admin.query(`INSERT INTO user_blocks (blocker_id, blocked_id, blocked_via) VALUES ($1, $2, 'market'), ($1, $3, 'social')`, [sam, PETE, TAMA]);
        assert.deepEqual((await exportMarket(db, sam)).blocked.map((b) => [b.publicId, b.displayName]), [[pids[PETE], "Pete P"]]);
        await admin.query(`DELETE FROM user_blocks WHERE blocker_id = $1`, [sam]);
        // A club's listing they created is the club's, not theirs: not in their listings.
        await admin.query(`UPDATE market_listings SET seller_club_id = club_id WHERE id = $1`, [s.first.id]);
        assert.deepEqual((await exportMarket(db, sam)).listings.map((l) => l.id), [s.second.id]);
        await admin.query(`UPDATE market_listings SET seller_club_id = NULL WHERE id = $1`, [s.first.id]);

        // "Download my data" carries it.
        const download = await exporter.collectPlayerData((await players.getPlayerById(sam))!);
        assert.deepEqual(download.marketplace, out);
        assert.deepEqual(await exportMarket(db, (await person("Never", "Joined")).id), { member: null, listings: [], answers: [], questions: [], commitments: [], contacts: [], notices: [], trades: [], ratingsGiven: [], ratingsReceived: [], blocked: [] });
      });

      /** A listing photo whose file is somewhere else: another store's host (the store moved), or another folder. */
      async function photoAt(playerId: number, url: string, clubId = 1) {
        const r = await one(
          `INSERT INTO player_photos (tenant_id, player_id, purpose, status, original_url, display_url, thumb_url, width, height, bytes)
           VALUES ($1, $2, 'market', 'approved', $3, $3, $3, 1200, 800, 1000) RETURNING id`,
          [clubId, playerId, url],
        );
        return { id: Number(r.id), url };
      }
      /** A listing written as another request (or Admin) would, with these photos. */
      async function rawListing(sellerId: number, clubId: number, photoIds: number[], club = false) {
        const id = Number(
          (
            await one(
              `INSERT INTO market_listings (seller_player_id, club_id, seller_club_id, sport, category, condition, title, search_text, price_minor, currency, expires_at)
               VALUES ($1, $2, $3, 'badminton', 'racquets', 'new', 'Raw racquets', 'raw racquets', 500, 'NZD', now() + interval '30 days') RETURNING id`,
              [sellerId, clubId, club ? clubId : null],
            )
          ).id,
        );
        for (const [i, p] of photoIds.entries()) await admin.query(`INSERT INTO market_listing_photos (listing_id, position, photo_id) VALUES ($1, $2, $3)`, [id, i + 1, p]);
        return id;
      }

      test("a file the store can never remove (not the store's own, or no store connected) doesn't block the deletion: the rows go, the files are left for an operator, said with ids and counts only", async () => {
        const lee = await person("Lee", "Leftover");
        await join(lee.id, "Lee L");
        const ours = await photo(lee.id);
        const moved = await photoAt(lee.id, `https://old-store.example/files/market-photos/${lee.id}/old-d.jpg`);
        const listing = await rawListing(lee.id, 1, [ours.id, moved.id]);
        const alerts: unknown[] = [];
        let done: Awaited<ReturnType<typeof forgetMarket>> | undefined;
        const lines = await quietly(async () => {
          done = await forgetMarket(db, lee.id, { alert: async (a) => void alerts.push(a) });
        });
        assert.deepEqual(done, { listings: 1, questions: 0, commitments: 0, notices: 0, photos: 2, ratingsRemoved: 0, ratingsAnonymised: 0, trades: 0, clubListingsMoved: 0, clubListingsLeft: [], filesLeft: 1 });
        assert.equal(await count(`market_listings WHERE id = $1`, [listing]), 0);
        assert.equal(await count(`player_photos WHERE id = ANY($1::int[])`, [[ours.id, moved.id]]), 0);
        assert.ok(!store.objects.has(ours.path), "the store's own file went");
        assert.deepEqual(lines, [`[market] account deletion: 1 listing photo file(s) can't be removed by this deployment's photo store (not its own: old-store.example). The rows are gone; the files are left for an operator: player_photos ids ${moved.id}.`]);
        assert.ok(!lines.join("").includes(String(lee.id)), "no account id in the log");
        assert.deepEqual(alerts, [{ area: "market", files: 1, reason: "not_ours" }]);
        // Trying again: nothing left to do, nothing said.
        assert.deepEqual(await quietly(async () => assert.equal((await forgetMarket(db, lee.id, { alert: async (a) => void alerts.push(a) })).filesLeft, 0)), []);

        // No photo store connected at all: the same, and the file stays where it is.
        const kim = await person("Kim", "Nostore");
        await join(kim.id, "Kim K");
        const kims = await list(kim.id);
        setPublicStorage({ ...store, configured: () => false });
        try {
          const said = await quietly(async () => {
            done = await forgetMarket(db, kim.id, { alert: async (a) => void alerts.push(a) });
          });
          assert.deepEqual([done?.listings, done?.photos, done?.filesLeft], [1, 1, 1]);
          assert.deepEqual(said, [`[market] account deletion: 1 listing photo file(s) can't be removed by this deployment's photo store (no photo store is connected; the files are at store.example). The rows are gone; the files are left for an operator: player_photos ids ${kims.pics[0].id}.`]);
          assert.deepEqual(alerts.at(-1), { area: "market", files: 1, reason: "no_store" });
          assert.ok(store.objects.has(kims.pics[0].path));
          // The whole delete goes through, on the app's path too: an alert that can't be sent (no email set up) changes nothing.
          const ned = await person("Ned", "Nostore");
          await join(ned.id, "Ned N");
          await list(ned.id);
          await quietly(async () => assert.deepEqual(await account.deleteAccount(asPlayer(ned)), { ok: true }));
          assert.notEqual((await accountRow(ned.id)).deleted_at, null);
          assert.equal(await count(`market_listings WHERE seller_player_id = $1`, [ned.id]), 0);
        } finally {
          setPublicStorage(store);
        }
      });

      test("a listing of theirs in another club goes with its photos, rows and files, in either mode", async () => {
        const ivy = await person("Ivy", "Twoclubs", [1, club2]);
        await join(ivy.id, "Ivy I");
        const there = await photo(ivy.id, club2);
        const listing = await rawListing(ivy.id, club2, [there.id]);
        const done = await forgetMarket(db, ivy.id);
        assert.deepEqual([done.listings, done.photos, done.filesLeft], [1, 1, 0]);
        assert.equal(await count(`market_listings WHERE id = $1`, [listing]), 0);
        assert.equal(await count(`player_photos WHERE id = $1`, [there.id]), 0, "the other club's row");
        assert.ok(!store.objects.has(there.path), "and its file");
      });

      test("the heir of a club's listing: an owner before an admin, the earliest granted first, a deleted account skipped; another club's listing is never taken for a club with nobody left", async () => {
        const roles = await rows(`SELECT tenant_id, player_id, role, granted_at FROM club_roles WHERE tenant_id = 1 ORDER BY player_id`);
        const [leaver, oldAdmin, goneOwner, firstOwner, laterOwner] = [await person("Lea", "Leaver"), await person("Al", "Oldadmin"), await person("Gus", "Goneowner"), await person("Fay", "Firstowner"), await person("Lou", "Laterowner")];
        await admin.query(`DELETE FROM club_roles WHERE tenant_id = 1`);
        await admin.query(
          `INSERT INTO club_roles (tenant_id, player_id, role, granted_at) VALUES
             (1, $1, 'admin', '2020-01-01'), (1, $2, 'admin', '2019-01-01'), (1, $3, 'owner', '2021-01-01'), (1, $4, 'owner', '2022-01-01'), (1, $5, 'owner', '2023-01-01')`,
          [leaver.id, oldAdmin.id, goneOwner.id, firstOwner.id, laterOwner.id],
        );
        await admin.query(`UPDATE players SET deleted_at = now() WHERE id = $1`, [goneOwner.id]);
        try {
          const pic = await photo(leaver.id);
          const a = await rawListing(leaver.id, 1, [pic.id], true);
          const seller = async (id: number) => (await one(`SELECT seller_player_id FROM market_listings WHERE id = $1`, [id]))?.seller_player_id;
          // Fay: an owner, the earliest granted of the live ones (Gus, earlier, is deleted; Al, earlier still, is an admin).
          assert.equal((await forgetMarket(db, leaver.id)).clubListingsMoved, 1);
          assert.equal(await seller(a), firstOwner.id);
          assert.equal((await one(`SELECT player_id FROM player_photos WHERE id = $1`, [pic.id])).player_id, firstOwner.id);
          // Her download lists her own photos, not the one she was handed.
          const mine = async (p: Person) => ((await exporter.collectPlayerData((await players.getPlayerById(p.id))!)).photos as unknown[]).length;
          assert.equal(await mine(firstOwner), 0);
          assert.equal(await mine(leaver), 0);
          const own = await photo(firstOwner.id);
          assert.equal(await mine(firstOwner), 1, String(own.id));
          // With every owner gone, the earliest admin.
          await admin.query(`DELETE FROM club_roles WHERE tenant_id = 1 AND role = 'owner'`);
          assert.equal(await forgetMarket(db, firstOwner.id).then((d) => d.clubListingsMoved), 1);
          assert.equal(await seller(a), oldAdmin.id);

          // A photo-less club listing of ANOTHER club, which still has someone to run it.
          const b = await rawListing(leaver.id, club2, [], true);
          await admin.query(`INSERT INTO club_roles (tenant_id, player_id, role) VALUES ($1, $2, 'owner'), ($1, $3, 'admin')`, [club2, SIONE, leaver.id]);
          const left = await quietly(async () => {
            const d = await forgetMarket(db, leaver.id);
            assert.deepEqual([d.listings, d.clubListingsMoved, d.clubListingsLeft], mode === "off" ? [0, 1, []] : [0, 0, [b]]);
          });
          assert.equal(await seller(b), mode === "off" ? SIONE : leaver.id, "kept, not deleted");
          assert.equal(left.length, mode === "off" ? 0 : 1);
          // That club with nobody else left: it goes, in either mode.
          await admin.query(`UPDATE market_listings SET seller_player_id = $1 WHERE id = $2`, [leaver.id, b]);
          await admin.query(`DELETE FROM club_roles WHERE tenant_id = $1 AND player_id = $2`, [club2, SIONE]);
          const d = await forgetMarket(db, leaver.id);
          assert.deepEqual([d.listings, d.clubListingsLeft], [1, []]);
          assert.equal(await count(`market_listings WHERE id = $1`, [b]), 0);
        } finally {
          await admin.query(`DELETE FROM club_roles WHERE tenant_id = 1`);
          await admin.query(`UPDATE players SET deleted_at = NULL WHERE id = $1`, [goneOwner.id]);
          for (const r of roles) await admin.query(`INSERT INTO club_roles (tenant_id, player_id, role, granted_at) VALUES ($1, $2, $3, $4)`, [r.tenant_id, r.player_id, r.role, r.granted_at]);
        }
      });

      test("a row held by another request past the lock timeout (55P03): 500 delete_failed, nothing changed", async () => {
        const s = await samWithEverything();
        const before = await everything();
        const holder = new pg.Client({ connectionString: urlFor(NAME) });
        await holder.connect();
        try {
          await holder.query("BEGIN");
          await holder.query(`SELECT id FROM market_listings WHERE id = $1 FOR UPDATE`, [s.first.id]);
          const lines = await quietly(async () => assert.deepEqual(await account.deleteAccount(asPlayer(s.sam)), { ok: false, status: 500, code: "delete_failed" }));
          assert.deepEqual(lines, ["[app-api] account not deleted: its Marketplace data couldn't be removed: error (55P03)"]);
          assert.deepEqual(await everything(), before);
          assert.equal((await auth.sessionForToken(s.sam.token))?.player.id, s.sam.id, "still signed in");
        } finally {
          await holder.query("ROLLBACK");
          await holder.end();
        }
      });

      test("the second pass after the account is deleted takes a listing sent while the deletion was going", async () => {
        const s = await samWithEverything();
        let late = 0;
        setPublicStorage({
          ...store,
          delete: async (urls) => {
            // The first files asked for are the Marketplace's, after its COMMIT: a listing lands now, from a request let in before.
            if (late === 0) late = await rawListing(s.sam.id, 1, []);
            await store.delete(urls);
          },
        });
        try {
          assert.deepEqual(await account.deleteAccount(asPlayer(s.sam)), { ok: true });
        } finally {
          setPublicStorage(store);
        }
        assert.ok(late > 0);
        assert.equal(await count(`market_listings WHERE id = $1 OR seller_player_id = $2`, [late, s.sam.id]), 0);
      });
    });
  }
});
