// Marketplace plan, Task 3: public questions (lib/marketplace/questions.ts),
// committing to buy and the seller's answer (commitments.ts), the contact
// button (contact.ts), the deal gate (visible.ts) and the in-app notices
// (notices.ts, migration 0032_market_notices). Against a real Postgres,
// with two clubs, once as the database owner (TENANT_SCOPE=off) and once as
// the app's role for one club (TENANT_SCOPE=enforce). Made-up people only.
import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { randomBytes } from "node:crypto";
import pg from "pg";
import { MARKET_LIMITS, MARKET_RULES_VERSION, contactMailto } from "@luvallplay/core/marketplace";
import { migrate } from "../scripts/db/migrate.mjs";
import { suspend } from "../lib/moderation/suspensions.ts";
import { fileReport } from "../lib/moderation/reports.ts";
import { moderationSeal } from "../lib/moderation/seal.ts";
import { capturedOutbox, clearCapturedOutbox } from "../lib/side-effects.ts";
import { joinMarket } from "../lib/marketplace/members.ts";
import { createClubListing, createListing, expireListings, markSold, removeListing, updateListing, type LockDb } from "../lib/marketplace/listings.ts";
import { browse, getListing } from "../lib/marketplace/browse.ts";
import { answer, ask, listQuestions } from "../lib/marketplace/questions.ts";
import { OPEN_COMMITMENTS_MAX, commit, confirmBuyer, declineBuyer, listCommitments, releaseBuyer, withdraw } from "../lib/marketplace/commitments.ts";
import { contactFor } from "../lib/marketplace/contact.ts";
import { BUILT_IN_CONTACT } from "../lib/marketplace/club-contact.ts";
import { listNotices, markNoticeRead } from "../lib/marketplace/notices.ts";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `market_deals_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");
const key = () => randomBytes(32).toString("base64");
const NOT_FOUND = { ok: false, code: "not_found" } as const;
const OK = { ok: true, value: null } as const;
const STORE = "https://teststore.public.blob.vercel-storage.com";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("the Marketplace's questions, commitments and contact button", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const saved = { ...process.env };
  let admin: pg.Client;
  let database: typeof import("../lib/database.ts");
  let club2 = 0;
  // Seed accounts in Three Wolves (club 1): 1 Olivia (owner), 2 Adam (admin), 3 Mia, 4 Pete, 5 Quinn, 7 Sione (also in club 2), 8 Tama.
  const OLIVIA = 1;
  const ADAM = 2;
  const MIA = 3;
  const PETE = 4;
  const QUINN = 5;
  const SIONE = 7;
  const TAMA = 8;
  const KEYS = { CONTACT_INDEX_KEYS: `i1:${key()}` };
  const ON = { MARKET_AVAILABILITY: "available", ...KEYS };
  const opt = { env: ON };
  const rows = async (text: string, params: unknown[] = []) => (await admin.query(text, params)).rows;
  const emailOf = async (id: number) => String((await rows(`SELECT email FROM players WHERE id = $1`, [id]))[0].email);
  const marketOn = (clubId: number) =>
    admin.query(`INSERT INTO tenant_modules (tenant_id, module_id, enabled) VALUES ($1, 'marketplace', true) ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = true`, [clubId]);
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
  /** A pg client outside the app's pool, in its own transaction: to hold a listing's row while another call waits on it. */
  async function holding<T>(work: (db: { query: pg.Client["query"] }) => Promise<T>) {
    const c = new pg.Client({ connectionString: urlFor(NAME) });
    await c.connect();
    await c.query("BEGIN");
    const value = await work({ query: (text: string, params?: unknown[]) => c.query(text, params) } as never);
    return {
      value,
      commit: async () => {
        await c.query("COMMIT");
        await c.end();
      },
    };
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
    delete process.env.VERCEL_ENV;
    delete process.env.MODERATION_KEKS;
    // Emails would be captured, never sent (lib/side-effects.ts): the Marketplace must send none.
    process.env.RESEND_API_KEY = "re_captured_never_sent";
    process.env.EMAIL_FROM = "Club <club@deals.test>";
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

  test("0032: market_notices is a platform table (no tenant_id, no row-level security) the app's role can use", async () => {
    const t = (await rows(`SELECT c.relrowsecurity AS rls, EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'tenant_id') AS tenant FROM pg_class c WHERE c.relname = 'market_notices'`))[0];
    assert.deepEqual(t, { rls: false, tenant: false });
    for (const p of ["SELECT", "INSERT", "DELETE"]) assert.equal((await rows(`SELECT has_table_privilege('luvallplay_app', 'market_notices', $1) AS ok`, [p]))[0].ok, true, p);
    // 0033: a notice is read, never rewritten: UPDATE of read_at only.
    assert.equal((await rows(`SELECT has_table_privilege('luvallplay_app', 'market_notices', 'UPDATE') AS ok`))[0].ok, false);
    const column = async (c: string) => (await rows(`SELECT has_column_privilege('luvallplay_app', 'market_notices', $1, 'UPDATE') AS ok`, [c]))[0].ok;
    assert.deepEqual([await column("read_at"), await column("kind"), await column("player_id"), await column("listing_id")], [true, false, false, false]);
    await assert.rejects(admin.query(`INSERT INTO market_notices (player_id, kind, listing_id) VALUES (3, 'email_me', 1)`), /market_notices_kind_check|market_notices_listing_id_fkey/);
  });

  test("the Marketplace's libraries never email anyone: no import of the mailers or message-notify", () => {
    const dir = new URL("../lib/marketplace/", import.meta.url);
    for (const file of fs.readdirSync(dir)) {
      const text = fs.readFileSync(new URL(file, dir), "utf8");
      for (const banned of ["player-email", "message-notify", "sendAdminAlertEmail", "sendPlayerNoticeEmail", "resend", "push"]) {
        assert.ok(!new RegExp(`from "[^"]*${banned}`, "i").test(text), `${file} imports ${banned}`);
      }
    }
  });

  for (const mode of ["off", "enforce"] as const) {
    describe(`TENANT_SCOPE=${mode}`, () => {
      let db: LockDb;
      async function join(playerId: number, displayName = `Person ${playerId}`) {
        const r = await joinMarket(db, playerId, { adultConfirmed: true, rulesVersion: MARKET_RULES_VERSION, displayName }, opt);
        assert.equal(r.ok, true, JSON.stringify(r));
      }
      async function list(sellerId: number, more: Record<string, unknown> = {}) {
        const r = await createListing(
          db,
          sellerId,
          { clubId: 1, title: "Yonex Astrox 88D, 4U", description: "Restrung in October.", priceMinor: 12000, category: "racquets", condition: "good", sport: "badminton", city: "Wellington", photoIds: [await photo(sellerId)], ...more },
          opt,
        );
        assert.equal(r.ok, true, JSON.stringify(r));
        return r.ok ? r.value.id : 0;
      }
      const yes = { termsVersion: 1, consentToShareEmail: true };
      async function committed(buyerId: number, listingId: number, terms = 1) {
        const r = await commit(db, buyerId, listingId, { termsVersion: terms, consentToShareEmail: true }, opt);
        assert.equal(r.ok, true, JSON.stringify(r));
        return r.ok ? r.value.id : 0;
      }
      const state = async (id: number) => (await rows(`SELECT state FROM market_commitments WHERE id = $1`, [id]))[0]?.state;
      const status = async (id: number) => (await rows(`SELECT status FROM market_listings WHERE id = $1`, [id]))[0]?.status;
      const reveals = async () => rows(`SELECT listing_id::int, viewer_id, other_id FROM market_contact_reveals ORDER BY id`);
      /** A seller's or a club's confirmed buyer, written as Task 6's admin confirm would leave it. */
      const confirmedDirectly = async (listingId: number, commitmentId: number) => {
        await admin.query(`UPDATE market_commitments SET state = 'confirmed' WHERE id = $1`, [commitmentId]);
        await admin.query(`UPDATE market_listings SET status = 'committed' WHERE id = $1`, [listingId]);
      };

      before(async () => {
        await database.closeDatabase();
        process.env.TENANT_SCOPE = mode;
        db = { query: (text, params) => database.sql.query(text, params), connect: () => database.sql.connect() } as LockDb;
      });
      beforeEach(async () => {
        await admin.query(
          `TRUNCATE market_notices, market_contact_reveals, market_commitments, market_questions, market_listing_photos, market_listings, market_members, user_blocks, player_suspensions, content_reports CASCADE`,
        );
        await admin.query(`DELETE FROM player_photos WHERE purpose = 'market'`);
        await admin.query(`DELETE FROM tenant_modules WHERE module_id = 'marketplace'`);
        await admin.query(`UPDATE players SET deleted_at = NULL WHERE id IN (3, 4, 5, 7, 8)`);
        await marketOn(1);
        await marketOn(club2);
        for (const p of [MIA, PETE, QUINN, SIONE, TAMA]) await join(p);
        clearCapturedOutbox();
      });

      test("questions: public, screened, never on your own listing; a held one only its asker sees; answered once by the seller, who is told nothing by email", async () => {
        const id = await list(MIA);
        assert.deepEqual(await ask(db, MIA, id, "Is it still for sale?", opt), { ok: false, code: "own_listing" });
        assert.deepEqual(await ask(db, PETE, id, "   ", opt), { ok: false, code: "required" });
        assert.deepEqual(await ask(db, PETE, id, "x".repeat(MARKET_LIMITS.question + 1), opt), { ok: false, code: "too_long" });
        for (const body of ["Call me on 0912 345 678", "email pete@example.com", "zalo me"]) assert.deepEqual(await ask(db, PETE, id, body, opt), { ok: false, code: "not_allowed" }, body);
        assert.deepEqual(await ask(db, PETE, 999999, "Is it still for sale?", opt), NOT_FOUND);
        assert.deepEqual(await ask(db, PETE, "1" as never, "Is it still for sale?", opt), NOT_FOUND);
        await admin.query(`DELETE FROM market_members WHERE player_id = $1`, [TAMA]);
        assert.deepEqual(await ask(db, TAMA, id, "Is it still for sale?", opt), { ok: false, code: "not_member" });

        const asked = await ask(db, PETE, id, "  Is the   grip new? ", opt);
        assert.ok(asked.ok, JSON.stringify(asked));
        assert.deepEqual([asked.value.body, asked.value.state, asked.value.mine, asked.value.answer], ["Is the grip new?", "visible", true, null]);
        assert.deepEqual(Object.keys(asked.value.asker).sort(), ["displayName", "publicId"]);
        // A question the screen would hold: saved held, seen by its asker alone, no notice.
        const held = await ask(db, QUINN, id, "Can I pay with bitcoin?", opt);
        assert.ok(held.ok);
        assert.equal(held.value.state, "held");
        const seen = async (viewer: number) => {
          const r = await listQuestions(db, viewer, id, opt);
          assert.ok(r.ok);
          return r.value.map((q) => q.body);
        };
        assert.deepEqual(await seen(MIA), ["Is the grip new?"]);
        assert.deepEqual(await seen(SIONE), ["Is the grip new?"]);
        assert.deepEqual(await seen(QUINN), ["Is the grip new?", "Can I pay with bitcoin?"]);
        const text = JSON.stringify((await listQuestions(db, SIONE, id, opt)) as unknown);
        for (const secret of [await emailOf(PETE), "Golden4", `"askerId"`]) assert.ok(!text.includes(secret), secret);

        // Answering: the seller only, once, screened (a held answer is refused), and the asker is told in the app.
        assert.deepEqual(await answer(db, QUINN, asked.value.id, "Yes", opt), NOT_FOUND, "not the seller");
        assert.deepEqual(await answer(db, MIA, held.value.id, "Yes", opt), NOT_FOUND, "a held question");
        assert.deepEqual(await answer(db, MIA, asked.value.id, "Text me 0912 345 678", opt), { ok: false, code: "not_allowed" });
        assert.deepEqual(await answer(db, MIA, asked.value.id, "Bitcoin only, sorry", opt), { ok: false, code: "not_allowed" }, "an answer the screen would hold");
        assert.deepEqual(await answer(db, MIA, asked.value.id, "x".repeat(MARKET_LIMITS.answer + 1), opt), { ok: false, code: "too_long" });
        const answered = await answer(db, MIA, asked.value.id, "Yes, new last month.", opt);
        assert.ok(answered.ok, JSON.stringify(answered));
        assert.equal(answered.value.answer, "Yes, new last month.");
        assert.deepEqual(await answer(db, MIA, asked.value.id, "Again", opt), { ok: false, code: "already_answered" });
        assert.deepEqual(
          (await listNotices(db, PETE)).map((x) => [x.kind, x.listingId, x.title]),
          [["answered", id, "Yonex Astrox 88D, 4U"]],
        );
        assert.deepEqual(await listNotices(db, QUINN), [], "no notice for a held question");
        assert.deepEqual(capturedOutbox(), []);
      });

      test("questions: 20 a day per asker; a block hides them both ways and stops asking; a seller's block takes a question off the listing for everyone", async () => {
        const id = await list(MIA);
        await admin.query(
          `INSERT INTO market_questions (listing_id, asker_id, body, created_at) SELECT $1, $2, 'Old question ' || g, now() - interval '23 hours' FROM generate_series(1, $3::int) g`,
          [id, PETE, MARKET_LIMITS.questionsPerDay],
        );
        assert.deepEqual(await ask(db, PETE, id, "One more?", opt), { ok: false, code: "rate_limited" });
        await admin.query(`UPDATE market_questions SET created_at = now() - interval '25 hours'`);
        assert.equal((await ask(db, PETE, id, "One more?", opt)).ok, true);

        await admin.query(`TRUNCATE market_questions`);
        const q = await ask(db, QUINN, id, "What size grip?", opt);
        assert.ok(q.ok);
        // Pete blocks Quinn: Pete no longer sees Quinn's question; others do.
        await admin.query(`INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [PETE, QUINN]);
        const bodies = async (viewer: number) => {
          const r = await listQuestions(db, viewer, id, opt);
          return r.ok ? r.value.map((x) => x.body) : r.code;
        };
        assert.deepEqual(await bodies(PETE), []);
        assert.deepEqual(await bodies(SIONE), ["What size grip?"]);
        // Quinn suspended from the Marketplace: the question leaves the listing while it lasts.
        await suspend(db, { playerId: QUINN, scope: "market", until: null, reasonCode: "scam", actorId: null }, KEYS);
        assert.deepEqual(await bodies(SIONE), []);
        await admin.query(`TRUNCATE player_suspensions`);
        assert.deepEqual(await bodies(SIONE), ["What size grip?"]);
        // The seller blocks Quinn: gone for everyone, and neither can deal with the other.
        await admin.query(`INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [MIA, QUINN]);
        assert.deepEqual(await bodies(SIONE), []);
        assert.deepEqual(await bodies(QUINN), "not_found");
        assert.deepEqual(await ask(db, QUINN, id, "Hello?", opt), NOT_FOUND);
        assert.deepEqual(await answer(db, MIA, q.value.id, "Small", opt), NOT_FOUND);
        assert.deepEqual(await commit(db, QUINN, id, yes, opt), NOT_FOUND);
      });

      test("committing: consent to share the email, stored with its time; on the current terms; never your own; once ever; at most 10 open", async () => {
        const id = await list(MIA);
        assert.deepEqual(await commit(db, MIA, id, yes, opt), { ok: false, code: "own_listing" });
        for (const consent of [false, undefined, "true", 1]) assert.deepEqual(await commit(db, PETE, id, { termsVersion: 1, consentToShareEmail: consent }, opt), { ok: false, code: "consent_required" }, String(consent));
        for (const termsVersion of [2, 0, "1", undefined]) assert.deepEqual(await commit(db, PETE, id, { termsVersion, consentToShareEmail: true }, opt), { ok: false, code: "terms_changed" }, String(termsVersion));
        assert.deepEqual(await commit(db, PETE, 999999, yes, opt), NOT_FOUND);
        assert.deepEqual(await rows(`SELECT * FROM market_commitments`), [], "refusals write nothing");

        const made = await commit(db, PETE, id, yes, opt);
        assert.ok(made.ok, JSON.stringify(made));
        assert.deepEqual([made.value.state, made.value.termsVersion, made.value.listingId], ["requested", 1, id]);
        const row = (await rows(`SELECT buyer_id, email_share_consented_at > now() - interval '1 minute' AS consented FROM market_commitments`))[0];
        assert.deepEqual(row, { buyer_id: PETE, consented: true });
        assert.deepEqual((await listNotices(db, MIA)).map((x) => x.kind), ["wants_to_buy"]);
        assert.deepEqual(await commit(db, PETE, id, yes, opt), { ok: false, code: "already" });
        // Once ever: withdrawing doesn't let them commit again.
        assert.deepEqual(await withdraw(db, PETE, made.value.id), OK);
        assert.deepEqual(await commit(db, PETE, id, yes, opt), { ok: false, code: "already" });
        // The seller sees it in their listing; the buyer sees their own commitment on the listing.
        const detail = await getListing(db, PETE, id, opt);
        assert.ok(detail.ok);
        assert.deepEqual(detail.value.commitment, { id: made.value.id, state: "withdrawn", termsVersion: 1 });

        // At most 10 open (requested or confirmed).
        const others = [];
        for (let i = 0; i < OPEN_COMMITMENTS_MAX; i++) others.push(await list(SIONE, { title: `Shuttle tube ${i + 1}` }));
        for (const other of others) await committed(QUINN, other);
        const eleventh = await list(SIONE, { title: "Shuttle tube eleven" });
        assert.deepEqual(await commit(db, QUINN, eleventh, yes, opt), { ok: false, code: "too_many_open" });
        assert.deepEqual(await commit(db, QUINN, id, yes, opt), { ok: false, code: "too_many_open" });
      });

      test("a commitment to a committed listing is not_active; releasing puts the listing back in browse", async () => {
        const id = await list(MIA);
        const pete = await committed(PETE, id);
        assert.deepEqual(await confirmBuyer(db, MIA, pete, opt), OK);
        assert.equal(await status(id), "committed");
        assert.deepEqual(await commit(db, QUINN, id, yes, opt), { ok: false, code: "not_active" });
        const reserved = await getListing(db, QUINN, id, opt);
        assert.ok(reserved.ok);
        assert.equal(reserved.value.reserved, true);
        assert.deepEqual((await browse(db, QUINN, {}, opt)).listings, []);
        assert.deepEqual(await releaseBuyer(db, MIA, id, opt), OK);
        assert.deepEqual([await status(id), await state(pete)], ["active", "released"]);
        assert.deepEqual((await browse(db, QUINN, {}, opt)).listings.map((l) => l.id), [id]);
        // A confirmed buyer withdrawing does the same.
        const quinn = await committed(QUINN, id);
        assert.deepEqual(await confirmBuyer(db, MIA, quinn, opt), OK);
        assert.deepEqual(await withdraw(db, QUINN, quinn), OK);
        assert.deepEqual([await status(id), await state(quinn)], ["active", "withdrawn"]);
        // A sold listing stays sold when its buyer backs out.
        const sione = await committed(SIONE, id);
        assert.deepEqual(await confirmBuyer(db, MIA, sione, opt), OK);
        assert.deepEqual(await markSold(db, MIA, id, opt), OK);
        assert.deepEqual(await withdraw(db, SIONE, sione), OK);
        assert.deepEqual([await status(id), await state(sione)], ["sold", "withdrawn"]);
        assert.deepEqual(await withdraw(db, SIONE, sione), NOT_FOUND, "nothing repeats");
      });

      test("Review Focus 1: two buyers, and the seller taps confirm on both at the same moment: exactly one is confirmed, the other declined, the listing committed", async () => {
        const id = await list(MIA);
        const [pete, quinn] = [await committed(PETE, id), await committed(QUINN, id)];
        const results = await Promise.all([confirmBuyer(db, MIA, pete, opt), confirmBuyer(db, MIA, quinn, opt)]);
        assert.equal(results.filter((r) => r.ok).length, 1, JSON.stringify(results));
        assert.deepEqual(results.find((r) => !r.ok), { ok: false, code: "taken" });
        const winner = results[0].ok ? pete : quinn;
        assert.deepEqual(await rows(`SELECT id::int, state FROM market_commitments ORDER BY id`), [
          { id: pete, state: winner === pete ? "confirmed" : "declined" },
          { id: quinn, state: winner === quinn ? "confirmed" : "declined" },
        ]);
        assert.equal(await status(id), "committed");
        const winnerId = winner === pete ? PETE : QUINN;
        assert.deepEqual((await listNotices(db, winnerId)).map((x) => x.kind), ["confirmed"]);
        assert.deepEqual(await listNotices(db, winnerId === PETE ? QUINN : PETE), []);
        // The seller's view of who wants it: the confirmed buyer, by name, on the current terms.
        const mine = await listCommitments(db, MIA, id, opt);
        assert.ok(mine.ok);
        assert.deepEqual(mine.value.map((c) => [c.state, c.buyer.displayName, c.currentTerms]), [["confirmed", `Person ${winnerId}`, true]]);
        assert.deepEqual(await listCommitments(db, PETE, id, opt), NOT_FOUND);
      });

      test("Review Focus 6: the seller changes the price after a buyer commits: the buyer is withdrawn and told why; confirming the stale commitment is terms_changed", async () => {
        const id = await list(MIA);
        const pete = await committed(PETE, id);
        const edited = await updateListing(db, MIA, id, { priceMinor: 15000 }, opt);
        assert.ok(edited.ok);
        assert.equal(await state(pete), "withdrawn");
        assert.deepEqual((await listNotices(db, PETE)).map((x) => [x.kind, x.listingId]), [["terms_changed", id]]);
        assert.deepEqual(await confirmBuyer(db, MIA, pete, opt), { ok: false, code: "terms_changed" });
        assert.equal(await status(id), "active");
        // A buyer who commits to the new terms can be confirmed.
        const quinn = await committed(QUINN, id, 2);
        assert.deepEqual(await confirmBuyer(db, MIA, quinn, opt), OK);
      });

      test("Task 7a follow-up: the seller's listing gives each photo's id (so the app's edit keeps them and can reorder); nobody else ever gets one", async () => {
        const id = await list(MIA);
        const second = await photo(MIA);
        const first = Number((await rows(`SELECT photo_id FROM market_listing_photos WHERE listing_id = $1`, [id]))[0].photo_id);
        const own = await getListing(db, MIA, id, opt);
        assert.ok(own.ok);
        assert.deepEqual(own.value.photos.map((p) => [p.id, p.position]), [[first, 1]]);
        const theirs = await getListing(db, PETE, id, opt);
        assert.ok(theirs.ok);
        assert.deepEqual(theirs.value.photos.map((p) => "id" in p), [false], "a buyer never sees a photo id");
        // A photo added and put first: the listing has the new order (and so new terms), with both ids.
        const edited = await updateListing(db, MIA, id, { photoIds: [second, first] }, opt);
        assert.ok(edited.ok, JSON.stringify(edited));
        const after = await getListing(db, MIA, id, opt);
        assert.ok(after.ok);
        assert.deepEqual(after.value.photos.map((p) => p.id), [second, first]);
        assert.equal(after.value.termsVersion, 2);
      });

      test("a confirm racing an edit of the terms: either the buyer is confirmed on what they saw and the edit is refused, or the edit wins and the confirm is terms_changed", async () => {
        for (let round = 0; round < 3; round++) {
          await admin.query(`TRUNCATE market_notices, market_commitments, market_listing_photos, market_listings CASCADE`);
          const id = await list(MIA);
          const pete = await committed(PETE, id);
          const [confirmed, edited] = await Promise.all([confirmBuyer(db, MIA, pete, opt), updateListing(db, MIA, id, { priceMinor: 9000 }, opt)]);
          const listing = (await rows(`SELECT status, price_minor, terms_version FROM market_listings WHERE id = $1`, [id]))[0];
          if (confirmed.ok) {
            assert.deepEqual(edited, { ok: false, code: "committed" });
            assert.deepEqual(listing, { status: "committed", price_minor: 12000, terms_version: 1 });
            assert.equal(await state(pete), "confirmed");
          } else {
            assert.deepEqual(confirmed, { ok: false, code: "terms_changed" });
            assert.equal(edited.ok, true);
            assert.deepEqual(listing, { status: "active", price_minor: 9000, terms_version: 2 });
            assert.equal(await state(pete), "withdrawn");
          }
        }
      });

      test("a confirm racing markSold or the expiry job loses: it waits on the listing's row and then sees it gone", async () => {
        const id = await list(MIA);
        const pete = await committed(PETE, id);
        const sale = await holding((tx) => markSold(tx as never, MIA, id, opt));
        assert.deepEqual(sale.value, OK);
        const confirming = confirmBuyer(db, MIA, pete, opt);
        await sleep(300);
        await sale.commit();
        assert.deepEqual(await confirming, { ok: false, code: "taken" });
        assert.deepEqual([await status(id), await state(pete)], ["sold", "declined"]);

        const later = await list(MIA, { title: "Court shoes, size 42" });
        const quinn = await committed(QUINN, later);
        const job = await holding((tx) => expireListings(tx as never, new Date(Date.now() + 31 * 86_400_000)));
        assert.ok(job.value >= 1);
        const racing = confirmBuyer(db, MIA, quinn, opt);
        await sleep(300);
        await job.commit();
        assert.deepEqual(await racing, { ok: false, code: "taken" });
        assert.deepEqual([await status(later), await state(quinn)], ["expired", "declined"]);
        assert.deepEqual(await rows(`SELECT * FROM market_commitments WHERE state = 'confirmed'`), []);
        // Past its date before the job has run: still `active` in the table, but nobody can be confirmed.
        const stale = await list(MIA, { title: "Shuttle tube" });
        const sione = await committed(SIONE, stale);
        await admin.query(`UPDATE market_listings SET expires_at = now() - interval '1 minute' WHERE id = $1`, [stale]);
        assert.deepEqual(await confirmBuyer(db, MIA, sione, opt), { ok: false, code: "taken" });
        assert.deepEqual([await status(stale), await state(sione)], ["active", "requested"]);
      });

      test("the wrong person gets not_found from confirm, decline, withdraw, answer and release, and nothing changes", async () => {
        const id = await list(MIA);
        const pete = await committed(PETE, id);
        const q = await ask(db, PETE, id, "Does it come with a cover?", opt);
        assert.ok(q.ok);
        for (const who of [QUINN, PETE]) {
          assert.deepEqual(await confirmBuyer(db, who, pete, opt), NOT_FOUND, `confirm by ${who}`);
          assert.deepEqual(await declineBuyer(db, who, pete, opt), NOT_FOUND, `decline by ${who}`);
          assert.deepEqual(await releaseBuyer(db, who, id, opt), NOT_FOUND, `release by ${who}`);
        }
        assert.deepEqual(await withdraw(db, QUINN, pete), NOT_FOUND);
        assert.deepEqual(await withdraw(db, MIA, pete), NOT_FOUND, "the seller can't withdraw the buyer");
        assert.deepEqual(await answer(db, QUINN, q.value.id, "Yes", opt), NOT_FOUND);
        assert.deepEqual(await answer(db, PETE, q.value.id, "Yes", opt), NOT_FOUND, "the asker can't answer");
        for (const bad of [0, -1, 1.5, "1", 99999999]) {
          assert.deepEqual(await confirmBuyer(db, MIA, bad as never, opt), NOT_FOUND, String(bad));
          assert.deepEqual(await withdraw(db, PETE, bad as never), NOT_FOUND, String(bad));
        }
        assert.deepEqual(await releaseBuyer(db, MIA, id, opt), NOT_FOUND, "nobody confirmed yet");
        assert.deepEqual([await status(id), await state(pete)], ["active", "requested"]);
        assert.deepEqual((await rows(`SELECT answer FROM market_questions`))[0], { answer: null });
        // The seller declines: final.
        assert.deepEqual(await declineBuyer(db, MIA, pete, opt), OK);
        assert.deepEqual(await declineBuyer(db, MIA, pete, opt), NOT_FOUND);
        assert.deepEqual(await confirmBuyer(db, MIA, pete, opt), { ok: false, code: "taken" });
        // Moderation wins: on a hidden listing the seller can't confirm, decline or release.
        const other = await list(MIA, { title: "Court shoes, size 42" });
        const quinn = await committed(QUINN, other);
        await admin.query(`UPDATE market_listings SET hidden_at = now() WHERE id = $1`, [other]);
        assert.deepEqual(await confirmBuyer(db, MIA, quinn, opt), NOT_FOUND);
        assert.deepEqual(await declineBuyer(db, MIA, quinn, opt), NOT_FOUND);
        assert.deepEqual(await withdraw(db, QUINN, quinn), OK, "the buyer can always back out");
      });

      test("confirming re-checks the buyer: a suspended, deleted or blocked buyer can't be confirmed", async () => {
        const id = await list(MIA);
        const [pete, quinn, sione] = [await committed(PETE, id), await committed(QUINN, id), await committed(SIONE, id)];
        await suspend(db, { playerId: PETE, scope: "market", until: null, reasonCode: "scam", actorId: null }, KEYS);
        assert.deepEqual(await confirmBuyer(db, MIA, pete, opt), NOT_FOUND);
        await admin.query(`UPDATE players SET deleted_at = now() WHERE id = $1`, [QUINN]);
        assert.deepEqual(await confirmBuyer(db, MIA, quinn, opt), NOT_FOUND);
        await admin.query(`INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [SIONE, MIA]);
        assert.deepEqual(await confirmBuyer(db, MIA, sione, opt), NOT_FOUND);
        assert.equal(await status(id), "active");
      });

      test("Review Focus 3: contact is for the seller and the confirmed buyer only; anyone else gets not_found and nothing is logged; every reveal is logged", async () => {
        const id = await list(MIA);
        const [pete, quinn] = [await committed(PETE, id), await committed(QUINN, id)];
        assert.deepEqual(await contactFor(db, MIA, id, opt), NOT_FOUND, "no buyer confirmed yet");
        assert.deepEqual(await contactFor(db, PETE, id, opt), NOT_FOUND, "a waiting buyer");
        assert.deepEqual(await confirmBuyer(db, MIA, pete, opt), OK);
        assert.equal(await state(quinn), "declined");

        const toBuyer = await contactFor(db, MIA, id, opt);
        assert.deepEqual(toBuyer, { ok: true, value: { email: await emailOf(PETE), subject: "About my listing: Yonex Astrox 88D, 4U", name: `Person ${PETE}` } });
        const toSeller = await contactFor(db, PETE, id, opt);
        assert.deepEqual(toSeller, { ok: true, value: { email: await emailOf(MIA), subject: "About your listing: Yonex Astrox 88D, 4U", name: `Person ${MIA}` } });
        assert.deepEqual(await reveals(), [
          { listing_id: id, viewer_id: MIA, other_id: PETE },
          { listing_id: id, viewer_id: PETE, other_id: MIA },
        ]);
        // Everyone else: a third person, the declined buyer, ids that aren't listings.
        for (const [who, listing] of [[SIONE, id], [QUINN, id], [TAMA, id], [PETE, 999999], [PETE, "1"]] as const) {
          assert.deepEqual(await contactFor(db, who, listing as never, opt), NOT_FOUND, `${who} on ${listing}`);
        }
        // A block, either way.
        await admin.query(`INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [PETE, MIA]);
        assert.deepEqual(await contactFor(db, MIA, id, opt), NOT_FOUND);
        assert.deepEqual(await contactFor(db, PETE, id, opt), NOT_FOUND);
        await admin.query(`DELETE FROM user_blocks`);
        // The other person suspended from the Marketplace.
        await suspend(db, { playerId: PETE, scope: "market", until: null, reasonCode: "scam", actorId: null }, KEYS);
        assert.deepEqual(await contactFor(db, MIA, id, opt), NOT_FOUND);
        await admin.query(`TRUNCATE player_suspensions`);
        // The seller after deleting their account; then the buyer asking for a deleted seller.
        await admin.query(`UPDATE players SET deleted_at = now() WHERE id = $1`, [MIA]);
        assert.deepEqual(await contactFor(db, MIA, id, opt), NOT_FOUND);
        assert.deepEqual(await contactFor(db, PETE, id, opt), NOT_FOUND);
        await admin.query(`UPDATE players SET deleted_at = NULL WHERE id = $1`, [MIA]);
        // Sold: the two can still reach each other.
        assert.deepEqual(await markSold(db, MIA, id, opt), OK);
        assert.equal((await contactFor(db, PETE, id, opt)).ok, true);
        // A moderator hides it: moderation wins.
        await admin.query(`UPDATE market_listings SET hidden_at = now() WHERE id = $1`, [id]);
        assert.deepEqual(await contactFor(db, PETE, id, opt), NOT_FOUND);
        assert.deepEqual(await contactFor(db, MIA, id, opt), NOT_FOUND);
        assert.equal((await reveals()).length, 3, "one row per answer given, none per refusal");
        // The app's role can't change or remove a reveal.
        if (mode === "enforce") {
          await assert.rejects(db.query(`DELETE FROM market_contact_reveals`), /permission denied/);
          await assert.rejects(db.query(`UPDATE market_contact_reveals SET viewer_id = 1`), /permission denied/);
        }
        assert.deepEqual(capturedOutbox(), []);
      });

      test("the cap of 10 open commitments counts only deals still open: ten bought and sold leave room for an eleventh", async () => {
        const bought = [];
        for (let i = 0; i < OPEN_COMMITMENTS_MAX; i++) {
          const listing = await list(SIONE, { title: `Shuttle tube ${i + 1}` });
          const c = await committed(QUINN, listing);
          assert.deepEqual(await confirmBuyer(db, SIONE, c, opt), OK);
          bought.push(listing);
        }
        const eleventh = await list(SIONE, { title: "Shuttle tube eleven" });
        assert.deepEqual(await commit(db, QUINN, eleventh, yes, opt), { ok: false, code: "too_many_open" }, "ten confirmed and not yet sold are ten open");
        for (const listing of bought) assert.deepEqual(await markSold(db, SIONE, listing, opt), OK);
        const ok11 = await commit(db, QUINN, eleventh, yes, opt);
        assert.equal(ok11.ok, true, JSON.stringify(ok11));
      });

      test("a club's listing is the club's: buyers' notices go to its current owners and admins, and its buyer gets the club's contact address, never an admin's own", async () => {
        await admin.query(`UPDATE tenants SET terms = terms || '{"contact_email": "hello@wolves.test"}'::jsonb WHERE id = 1`);
        try {
          const input = async (more: Record<string, unknown> = {}) => ({ title: "Club shuttles, a tube", description: "Unused.", priceMinor: 2500, category: "balls_shuttles", condition: "new", sport: "badminton", city: "Wellington", photoIds: [await photo(OLIVIA)], ...more });
          const made = await createClubListing(db, OLIVIA, 1, await input(), opt);
          assert.ok(made.ok, JSON.stringify(made));
          const id = made.value.id;
          // Nobody can answer a club's listing in public yet: a question is refused (the app points to the club's inbox), and nothing is written.
          assert.deepEqual(await ask(db, PETE, id, "Are these the 77 speed?", opt), { ok: false, code: "club_listing" });
          assert.deepEqual(await rows(`SELECT id FROM market_questions WHERE listing_id = $1`, [id]), []);
          const pete = await committed(PETE, id);
          assert.deepEqual(await rows(`SELECT player_id FROM market_notices WHERE kind = 'wants_to_buy' ORDER BY player_id`), [{ player_id: OLIVIA }, { player_id: ADAM }]);
          // Adam is no longer an admin: the next buyer's notice doesn't reach him.
          await admin.query(`DELETE FROM club_roles WHERE player_id = $1`, [ADAM]);
          try {
            const second = await createClubListing(db, OLIVIA, 1, await input({ title: "Club grips, a box" }), opt);
            assert.ok(second.ok);
            await committed(QUINN, second.value.id);
            assert.deepEqual(await rows(`SELECT player_id FROM market_notices WHERE kind = 'wants_to_buy' AND listing_id = $1`, [second.value.id]), [{ player_id: OLIVIA }]);
          } finally {
            await admin.query(`INSERT INTO club_roles (player_id, role, tenant_id) VALUES ($1, 'admin', 1)`, [ADAM]);
          }
          assert.deepEqual(await contactFor(db, PETE, id, opt), NOT_FOUND, "not confirmed yet");
          await confirmedDirectly(id, pete);
          const club = { ok: true, value: { email: "hello@wolves.test", subject: "About your listing: Club shuttles, a tube", name: "Three Wolves Badminton Club" } };
          assert.deepEqual(await contactFor(db, PETE, id, opt), club);
          assert.deepEqual(await rows(`SELECT viewer_id, other_id, other_club_id FROM market_contact_reveals`), [{ viewer_id: PETE, other_id: null, other_club_id: 1 }]);
          // The admin who listed it: suspended, blocked by the buyer, gone from the club; it is still the club's, and their email never shows.
          await suspend(db, { playerId: OLIVIA, scope: "all", until: null, reasonCode: "scam", actorId: null }, KEYS);
          await admin.query(`INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [PETE, OLIVIA]);
          assert.deepEqual(await contactFor(db, PETE, id, opt), club);
          assert.ok(!JSON.stringify(await contactFor(db, PETE, id, opt)).includes(await emailOf(OLIVIA)));
          // The seller's side of a club listing is Task 6's: not through the player path.
          assert.deepEqual(await contactFor(db, OLIVIA, id, opt), NOT_FOUND);
          // No stored address: the built-in club (Three Wolves) gives its built-in one, the address its emails use
          // (lib/marketplace/club-contact.ts); an address that isn't one counts as none.
          for (const terms of [`terms - 'contact_email'`, `terms || '{"contact_email": "not an address"}'::jsonb`]) {
            await admin.query(`UPDATE tenants SET terms = ${terms} WHERE id = 1`);
            assert.deepEqual(await contactFor(db, PETE, id, opt), { ok: true, value: { ...club.value, email: BUILT_IN_CONTACT.email } });
          }
          // Any other club with none: nothing to give, nothing logged.
          await admin.query(`UPDATE tenants SET slug = 'wolves-elsewhere', terms = terms - 'contact_email' WHERE id = 1`);
          const before = (await reveals()).length;
          assert.deepEqual(await contactFor(db, PETE, id, opt), NOT_FOUND);
          assert.equal((await reveals()).length, before);
          assert.deepEqual(capturedOutbox(), []);
        } finally {
          await admin.query(`UPDATE tenants SET slug = 'three-wolves', terms = terms - 'contact_email' WHERE id = 1`);
        }
      });

      test("the other person must still be in the listing's club: a buyer who left can't be confirmed, and neither side's email is given once one has left", async () => {
        const id = await list(MIA);
        const pete = await committed(PETE, id);
        const leave = (who: number) => admin.query(`UPDATE club_members SET status = 'disabled' WHERE user_id = $1 AND tenant_id = 1`, [who]);
        try {
          await leave(PETE);
          assert.deepEqual(await confirmBuyer(db, MIA, pete, opt), NOT_FOUND);
          assert.equal(await state(pete), "requested");
          await admin.query(`UPDATE club_members SET status = 'active'`);
          assert.deepEqual(await confirmBuyer(db, MIA, pete, opt), OK);
          await leave(PETE);
          assert.deepEqual(await contactFor(db, MIA, id, opt), NOT_FOUND, "the buyer left: the seller gets nothing");
          await admin.query(`UPDATE club_members SET status = 'active'`);
          await leave(MIA);
          assert.deepEqual(await contactFor(db, PETE, id, opt), NOT_FOUND, "the seller left");
          assert.deepEqual(await reveals(), []);
        } finally {
          await admin.query(`UPDATE club_members SET status = 'active'`);
        }
      });

      test("contact ends with the deal: after the confirmed buyer withdraws, after a release, and on a listing the seller removed while committed", async () => {
        const a = await list(MIA, { title: "Racket one" });
        const pa = await committed(PETE, a);
        assert.deepEqual(await confirmBuyer(db, MIA, pa, opt), OK);
        assert.equal((await contactFor(db, PETE, a, opt)).ok, true);
        assert.deepEqual(await withdraw(db, PETE, pa), OK);
        assert.deepEqual([await contactFor(db, PETE, a, opt), await contactFor(db, MIA, a, opt)], [NOT_FOUND, NOT_FOUND]);

        const b = await list(MIA, { title: "Racket two" });
        const qb = await committed(QUINN, b);
        assert.deepEqual(await confirmBuyer(db, MIA, qb, opt), OK);
        assert.deepEqual(await releaseBuyer(db, MIA, b, opt), OK);
        assert.deepEqual([await contactFor(db, QUINN, b, opt), await contactFor(db, MIA, b, opt)], [NOT_FOUND, NOT_FOUND]);

        const c = await list(MIA, { title: "Racket three" });
        const sc = await committed(SIONE, c);
        assert.deepEqual(await confirmBuyer(db, MIA, sc, opt), OK);
        assert.deepEqual(await removeListing(db, MIA, c, opt), OK);
        assert.deepEqual([await contactFor(db, SIONE, c, opt), await contactFor(db, MIA, c, opt)], [NOT_FOUND, NOT_FOUND]);
        assert.equal((await reveals()).length, 1, "only the one given before the withdrawal");
      });

      test("a moderator's hide racing a confirm or an answer wins: each waits on the listing's row, then sees it hidden", async () => {
        const id = await list(MIA);
        const pete = await committed(PETE, id);
        const q = await ask(db, QUINN, id, "Is the grip new?", opt);
        assert.ok(q.ok);
        const hide = await holding((tx) => tx.query(`UPDATE market_listings SET hidden_at = now() WHERE id = $1`, [id]));
        const confirming = confirmBuyer(db, MIA, pete, opt);
        const answering = answer(db, MIA, q.value.id, "Yes, new last month.", opt);
        await sleep(300);
        await hide.commit();
        assert.deepEqual(await confirming, NOT_FOUND);
        assert.deepEqual(await answering, NOT_FOUND);
        assert.deepEqual([await state(pete), await status(id)], ["requested", "active"]);
        assert.deepEqual(await rows(`SELECT answer FROM market_questions WHERE id = $1`, [q.value.id]), [{ answer: null }]);
        assert.deepEqual(await rows(`SELECT * FROM market_notices WHERE kind IN ('confirmed', 'answered')`), []);
      });

      test("questions and answers with contact details written around the check are refused", async () => {
        const id = await list(MIA);
        const asked = await ask(db, PETE, id, "Is the grip new?", opt);
        assert.ok(asked.ok);
        for (const body of ["pete (at) gmail (dot) com", "z a l o 0912.345.678", "call O912 345 678", "ig: pete_smash", "my number is 0 9 1 2 3 4 5 6 7 8", "t.me/petesmash"]) {
          assert.deepEqual(await ask(db, QUINN, id, body, opt), { ok: false, code: "not_allowed" }, `ask: ${body}`);
          assert.deepEqual(await answer(db, MIA, asked.value.id, body, opt), { ok: false, code: "not_allowed" }, `answer: ${body}`);
        }
        assert.deepEqual(await rows(`SELECT count(*)::int AS n FROM market_questions`), [{ n: 1 }]);
      });

      test("notices leave out the title once the two are in a block, or the seller has left the club", async () => {
        const id = await list(MIA);
        await committed(PETE, id);
        const q = await ask(db, PETE, id, "Is the grip new?", opt);
        assert.ok(q.ok);
        assert.ok((await answer(db, MIA, q.value.id, "Yes.", opt)).ok);
        const titles = async (who: number) => (await listNotices(db, who)).map((x) => x.title);
        assert.deepEqual(await titles(PETE), ["Yonex Astrox 88D, 4U"]);
        await admin.query(`INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [MIA, PETE]);
        assert.deepEqual(await titles(PETE), [null]);
        assert.deepEqual(await titles(MIA), ["Yonex Astrox 88D, 4U"], "the seller's own listing is still theirs to name");
        await admin.query(`DELETE FROM user_blocks`);
        await admin.query(`UPDATE club_members SET status = 'disabled' WHERE user_id = $1 AND tenant_id = 1`, [MIA]);
        try {
          assert.deepEqual(await titles(PETE), [null]);
        } finally {
          await admin.query(`UPDATE club_members SET status = 'active'`);
        }
      });

      test("Review Focus 7: a title with &cc=, %0d%0a or ?body= reaches the app as data, and the mailto link the app builds carries one recipient and the subject only", async () => {
        const title = "Racket &cc=x %0d%0a ?body=hi";
        const id = await list(MIA);
        await admin.query(`UPDATE market_listings SET title = $2 WHERE id = $1`, [id, title]);
        const pete = await committed(PETE, id);
        assert.deepEqual(await confirmBuyer(db, MIA, pete, opt), OK);
        const r = await contactFor(db, PETE, id, opt);
        assert.ok(r.ok);
        assert.equal(r.value.subject, `About your listing: ${title}`);
        const link = new URL(contactMailto(r.value.email, r.value.subject));
        assert.equal(link.protocol, "mailto:");
        assert.equal(decodeURIComponent(link.pathname), await emailOf(MIA));
        assert.deepEqual([...link.searchParams.keys()], ["subject"]);
        assert.equal(link.searchParams.get("subject"), `About your listing: ${title}`);
        assert.ok(!/[\r\n]/.test(contactMailto(r.value.email, `${title}\r\nBcc: x@y.z`)));
      });

      test("the listing a buyer sees: reserved once someone is confirmed, still there for the confirmed buyer once sold, with their commitment", async () => {
        const id = await list(MIA);
        const pete = await committed(PETE, id);
        assert.deepEqual(await confirmBuyer(db, MIA, pete, opt), OK);
        assert.deepEqual(await markSold(db, MIA, id, opt), OK);
        const buyer = await getListing(db, PETE, id, opt);
        assert.ok(buyer.ok);
        assert.deepEqual([buyer.value.reserved, buyer.value.commitment], [true, { id: pete, state: "confirmed", termsVersion: 1 }]);
        assert.deepEqual(await getListing(db, QUINN, id, opt), NOT_FOUND, "sold, to someone else");
        assert.deepEqual(await listQuestions(db, QUINN, id, opt), NOT_FOUND);
        const seller = await getListing(db, MIA, id, opt);
        assert.ok(seller.ok);
        assert.equal(seller.value.commitment, null);
      });

      test("notices: the person's own, newest first, without the title once a moderator hides the listing; marked read by their owner only", async () => {
        const id = await list(MIA);
        await committed(PETE, id);
        await committed(QUINN, id);
        const notices = await listNotices(db, MIA);
        assert.deepEqual(notices.map((x) => [x.kind, x.read, x.title]), [
          ["wants_to_buy", false, "Yonex Astrox 88D, 4U"],
          ["wants_to_buy", false, "Yonex Astrox 88D, 4U"],
        ]);
        assert.ok(!JSON.stringify(notices).includes("Person"), "no names");
        assert.deepEqual(await markNoticeRead(db, PETE, notices[0].id), NOT_FOUND);
        assert.deepEqual(await markNoticeRead(db, MIA, notices[0].id), OK);
        assert.deepEqual(await markNoticeRead(db, MIA, notices[0].id), OK);
        assert.deepEqual((await listNotices(db, MIA)).map((x) => x.read), [true, false]);
        await admin.query(`UPDATE market_listings SET hidden_at = now() WHERE id = $1`, [id]);
        assert.deepEqual((await listNotices(db, MIA)).map((x) => x.title), [null, null]);
      });

      test("reports on a listing or a question go through the same gate: what the reporter can see, a block made later included", async () => {
        process.env.MARKET_AVAILABILITY = "available";
        try {
          const seal = moderationSeal({});
          const id = await list(MIA);
          const q = await ask(db, PETE, id, "Is it real?", opt);
          assert.ok(q.ok);
          const report = (reporterId: number, targetType: "listing" | "question" | "answer", targetId: unknown) => fileReport(db, seal, { reporterId, targetType, targetId, reason: "scam" });
          assert.equal((await report(QUINN, "listing", id)).ok, true);
          assert.equal((await report(QUINN, "question", q.value.id)).ok, true);
          assert.deepEqual(await rows(`SELECT target_type, target_id::int, club_id FROM content_reports ORDER BY id`), [
            { target_type: "listing", target_id: id, club_id: 1 },
            { target_type: "question", target_id: q.value.id, club_id: 1 },
          ]);
          assert.deepEqual(await report(MIA, "listing", id), NOT_FOUND, "your own");
          assert.deepEqual(await report(QUINN, "listing", 999999), NOT_FOUND);
          // Blocked after the listing was made: still reportable by the person who saw it.
          await admin.query(`INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [MIA, SIONE]);
          assert.equal((await report(SIONE, "listing", id)).ok, true);
          // An answer is reported on its own, against the seller who wrote it, never the asker.
          assert.deepEqual(await report(QUINN, "answer", q.value.id), NOT_FOUND, "not answered yet");
          assert.ok((await answer(db, MIA, q.value.id, "Yes, it is.", opt)).ok);
          assert.equal((await report(PETE, "answer", q.value.id)).ok, true, "the asker can report the answer they got");
          assert.deepEqual(await report(MIA, "answer", q.value.id), NOT_FOUND, "the seller's own answer");
          assert.deepEqual(await report(PETE, "question", q.value.id), NOT_FOUND, "the asker's own question");
          assert.deepEqual((await rows(`SELECT target_type, target_id::int, club_id FROM content_reports WHERE target_type = 'answer'`)), [{ target_type: "answer", target_id: q.value.id, club_id: 1 }]);
          // A hidden listing can't be reported (a moderator has it already).
          await admin.query(`UPDATE market_listings SET hidden_at = now() WHERE id = $1`, [id]);
          assert.deepEqual(await report(TAMA, "listing", id), NOT_FOUND);
        } finally {
          delete process.env.MARKET_AVAILABILITY;
        }
      });
    });
  }
});
