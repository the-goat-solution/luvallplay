// Marketplace plan, Task 6: a club's own listings in Admin (lib/marketplace/
// club.ts, and the club's side of listings.ts and commitments.ts), listings,
// questions and answers in the review queues (lib/moderation/queue.ts), the
// first place for a prohibited-item or scam report on a listing, and the
// automatic hide when three different people report one (fileReport, the
// listing's report hook in lib/marketplace/visible.ts). Against a real
// Postgres, with two clubs, once as the database owner (TENANT_SCOPE=off)
// and once as the app's role for one club (TENANT_SCOPE=enforce). Made-up
// people only.
import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { randomBytes } from "node:crypto";
import pg from "pg";
import { MARKET_RULES_VERSION } from "@luvallplay/core/marketplace";
import { REPORT_DUE_HOURS } from "@luvallplay/core/social";
import { migrate } from "../scripts/db/migrate.mjs";
import { suspend } from "../lib/moderation/suspensions.ts";
import { fileReport } from "../lib/moderation/reports.ts";
import { moderationSeal } from "../lib/moderation/seal.ts";
import { act, clubQueue, platformQueue } from "../lib/moderation/queue.ts";
import { joinMarket } from "../lib/marketplace/members.ts";
import {
  clubHasContact,
  createClubListing,
  createListing,
  markClubListingSold,
  removeClubListing,
  renewClubListing,
  renewListing,
  updateClubListing,
  updateListing,
  type LockDb,
} from "../lib/marketplace/listings.ts";
import { browse, getListing } from "../lib/marketplace/browse.ts";
import { answer, ask, listQuestions } from "../lib/marketplace/questions.ts";
import { commit, confirmClubBuyer, declineClubBuyer, releaseClubBuyer } from "../lib/marketplace/commitments.ts";
import { contactFor } from "../lib/marketplace/contact.ts";
import { listNotices } from "../lib/marketplace/notices.ts";
import { clubContact, clubListings, marketAuditRecord } from "../lib/marketplace/club.ts";
import { REPORTER_MIN_DAYS, hideAfterReports } from "../lib/marketplace/visible.ts";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `market_admin_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");
const WEB = new URL("..", import.meta.url).pathname;
const key = () => randomBytes(32).toString("base64");
const NOT_FOUND = { ok: false, code: "not_found" } as const;
const FORBIDDEN = { ok: false, code: "forbidden" } as const;
const OK = { ok: true, value: null } as const;
const STORE = "https://teststore.public.blob.vercel-storage.com";
const HOUR = 60 * 60 * 1000;

test("the audit row of a club listing's action names the listing by id, never its words", () => {
  const ok = marketAuditRecord("market.update", 42, { ok: true, value: { title: "Yonex Astrox 88D", description: "Restrung" } });
  assert.deepEqual(ok, { action: "market.update", target: "listing:42", outcome: "ok", meta: { id: 42 } });
  const refused = marketAuditRecord("market.confirm", 42, { ok: false, code: "taken" }, { commitmentId: 7 });
  assert.deepEqual(refused, { action: "market.confirm", target: "listing:42", outcome: "refused", reason: "taken", meta: { id: 42, commitmentId: 7 } });
  const made = marketAuditRecord("market.create", null, { ok: false, code: "banned_item" });
  assert.deepEqual(made, { action: "market.create", target: "listing:new", outcome: "refused", reason: "banned_item", meta: {} });
  // A missing or malformed id on anything but a new listing is audited as invalid, never as a new listing.
  assert.deepEqual(marketAuditRecord("market.renew", null, { ok: false, code: "invalid" }), { action: "market.renew", target: "listing:invalid", outcome: "refused", reason: "invalid", meta: {} });
  assert.ok(!JSON.stringify(ok).includes("Yonex"));
});

test("the Admin page writes only through step-up, the club's library and the audit record (no words in the audit)", () => {
  const page = fs.readFileSync(`${WEB}app/admin/(console)/marketplace/page.tsx`, "utf8");
  const actions = fs.readFileSync(`${WEB}app/admin/(console)/marketplace/act.ts`, "utf8");
  assert.match(actions, /^"use server";/m);
  assert.match(page, /from "\.\/act"/);
  assert.match(actions, /requireFreshAdminActor\(/);
  assert.match(actions, /recordAdminAction\(ctx, marketAuditRecord\(/);
  // Every write in the actions file goes through the step-up first.
  const writes = [...actions.matchAll(/export async function (\w+)/g)].map((m) => m[1]);
  assert.ok(writes.length >= 8, writes.join(","));
  // The words a person types never reach an audit row: the record takes ids only.
  assert.ok(!/recordAdminAction\([^)]*title/.test(actions));
  assert.ok(!/recordAdminAction\([^)]*description/.test(actions));
  // Confirm and decline audit the listing the library answers with (the commitment's), not the form's id.
  for (const name of ["confirmAction", "declineAction"]) {
    const body = actions.slice(actions.indexOf(`export async function ${name}`)).split("\nexport ")[0];
    assert.ok(!/idOf\(formData, "id"\)/.test(body), name);
    assert.match(body, /result\.value\.listingId/, name);
  }
  // The contact address is checked as the library checks it, before any file is uploaded.
  assert.ok(!/includes\("@"\)/.test(page));
  assert.match(page, /clubHasContact|isClubContactEmail/);
  const create = actions.slice(actions.indexOf("export async function createAction")).split("\nexport ")[0];
  assert.ok(create.indexOf("clubHasContact(") > -1 && create.indexOf("clubHasContact(") < create.indexOf("photosOf("), "the address before the upload");
  // Thumbnails are matched to their photo by id, not by position.
  assert.ok(!/photos\[i\]/.test(page));
  // The page's styles use the admin's tokens, no colour of their own.
  const css = fs.readFileSync(`${WEB}app/admin/(console)/marketplace/marketplace.module.css`, "utf8");
  assert.ok(!/#[0-9a-f]{3,8}\b(?![^(]*\))/i.test(css), "no hard-coded colour outside a var() fallback");
});

describe("a club's listings in Admin and listings in the review queue", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const saved = { ...process.env };
  let admin: pg.Client;
  let database: typeof import("../lib/database.ts");
  let club2 = 0;
  // Seed accounts in Three Wolves (club 1): 1 Olivia (owner), 2 Adam (admin), 3 Mia, 4 Pete, 5 Quinn, 7 Sione (also in club 2), 8 Tama (club 2's admin here).
  const OLIVIA = 1;
  const ADAM = 2;
  const MIA = 3;
  const PETE = 4;
  const QUINN = 5;
  const SIONE = 7;
  const TAMA = 8;
  // Three more in club 1, for reports after a restore.
  const RUA = 6;
  const UMA = 9;
  const VIC = 10;
  const KEYS = { CONTACT_INDEX_KEYS: `i1:${key()}`, MODERATION_KEKS: `m1:${key()}` };
  const ON = { MARKET_AVAILABILITY: "available", ...KEYS };
  const opt = { env: ON };
  const seal = moderationSeal(KEYS);
  const rows = async (text: string, params: unknown[] = []) => (await admin.query(text, params)).rows;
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
    await admin.query(`UPDATE tenants SET sports = '{badminton,pickleball}', terms = terms || '{"contact_email": "hello@wolves.test"}'::jsonb WHERE slug = 'three-wolves'`);
    club2 = (
      await admin.query(
        `INSERT INTO tenants (slug, name, status, country, region, timezone, currency, languages, sports, payment_mode, incorporated, stripe_status, bank_details, theme, terms)
         SELECT 'hanoi-smash', 'Hanoi Smash', status, 'VN', 'han', 'Asia/Ho_Chi_Minh', 'VND', languages, '{badminton}', payment_mode, incorporated, 'none', '{}'::jsonb, theme, terms FROM tenants WHERE slug = 'three-wolves' RETURNING id`,
      )
    ).rows[0].id;
    await admin.query(`INSERT INTO club_members (tenant_id, user_id, role, status) VALUES ($1, $2, 'member', 'active'), ($1, $3, 'admin', 'active')`, [club2, SIONE, TAMA]);
    await admin.query(`INSERT INTO club_roles (tenant_id, player_id, role) VALUES ($1, $2, 'admin')`, [club2, TAMA]);
    process.env.POSTGRES_URL = urlFor(NAME);
    process.env.DATABASE_DRIVER = "postgres";
    process.env.TENANT_SLUG = "three-wolves";
    delete process.env.TENANT_SCOPE;
    delete process.env.APP_DATABASE_URL;
    delete process.env.CONTACT_KEKS;
    delete process.env.CONTACT_INDEX_KEYS;
    delete process.env.PII_READS;
    delete process.env.MARKET_PILOT_TENANTS;
    delete process.env.VERCEL_ENV;
    delete process.env.PLAYER_APP_URL;
    // The report loaders read the deployment's own settings (as the endpoint does).
    process.env.MARKET_AVAILABILITY = "available";
    process.env.MODERATION_KEKS = KEYS.MODERATION_KEKS;
    process.env.RESEND_API_KEY = "re_captured_never_sent";
    process.env.EMAIL_FROM = "Club <club@admin.test>";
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
      async function join(playerId: number) {
        const r = await joinMarket(db, playerId, { adultConfirmed: true, rulesVersion: MARKET_RULES_VERSION, displayName: `Person ${playerId}` }, opt);
        assert.equal(r.ok, true, JSON.stringify(r));
      }
      const item = async (owner: number, more: Record<string, unknown> = {}) => ({
        title: "Club shuttles, a tube",
        description: "Unused, from the club's stock.",
        priceMinor: 2500,
        category: "balls_shuttles",
        condition: "new",
        sport: "badminton",
        city: "Wellington",
        photoIds: [await photo(owner)],
        ...more,
      });
      async function clubListing(by = OLIVIA, more: Record<string, unknown> = {}) {
        const r = await createClubListing(db, by, 1, await item(by, more), opt);
        assert.ok(r.ok, JSON.stringify(r));
        return r.value.id;
      }
      async function playerListing(seller = MIA) {
        const r = await createListing(
          db,
          seller,
          { clubId: 1, title: "Yonex Astrox 88D, 4U", description: "Restrung in October.", priceMinor: 12000, category: "racquets", condition: "good", sport: "badminton", city: "Wellington", photoIds: [await photo(seller)] },
          opt,
        );
        assert.ok(r.ok, JSON.stringify(r));
        return r.value.id;
      }
      const yes = { termsVersion: 1, consentToShareEmail: true };
      async function committed(buyer: number, listingId: number) {
        const r = await commit(db, buyer, listingId, yes, opt);
        assert.ok(r.ok, JSON.stringify(r));
        return r.value.id;
      }
      const listing = async (id: number) => (await rows(`SELECT status, hidden_at IS NOT NULL AS hidden, removed_by_moderation AS removed FROM market_listings WHERE id = $1`, [id]))[0];
      const report = (reporterId: number, targetId: unknown, reason: "spam" | "scam" | "prohibited_item" | "other" = "prohibited_item", targetType: "listing" | "question" | "answer" = "listing") =>
        fileReport(db, seal, { reporterId, targetType, targetId, reason });
      const browsed = async (viewer: number) => (await browse(db, viewer, {}, opt)).listings.map((l) => l.id);
      const queueIds = async (viewer = ADAM) => (await clubQueue(db, { tenantId: 1, viewerId: viewer }, { seal })).map((i) => i.reportId);
      const actions = () => rows(`SELECT actor_id, target_type, target_id::int, action, reason, club_id FROM moderation_actions ORDER BY id`);

      before(async () => {
        await database.closeDatabase();
        process.env.TENANT_SCOPE = mode;
        db = { query: (text, params) => database.sql.query(text, params), connect: () => database.sql.connect() } as LockDb;
      });
      beforeEach(async () => {
        await admin.query(
          `TRUNCATE market_notices, market_contact_reveals, market_commitments, market_questions, market_listing_photos, market_listings, market_members, user_blocks, player_suspensions, moderation_evidence, moderation_actions, content_reports CASCADE`,
        );
        await admin.query(`DELETE FROM player_photos WHERE purpose = 'market'`);
        await admin.query(`DELETE FROM tenant_modules WHERE module_id = 'marketplace'`);
        await admin.query(`UPDATE tenants SET terms = terms || '{"contact_email": "hello@wolves.test"}'::jsonb WHERE id = 1`);
        await admin.query(`INSERT INTO club_roles (tenant_id, player_id, role) VALUES (1, $1, 'admin') ON CONFLICT DO NOTHING`, [ADAM]);
        await marketOn(1);
        await marketOn(club2);
        for (const p of [MIA, PETE, QUINN, SIONE, TAMA]) await join(p);
        // Members long enough for their reports to count (REPORTER_MIN_DAYS); a test that needs a new one says so.
        await admin.query(`UPDATE market_members SET created_at = now() - interval '30 days'`);
      });

      test("a club's listing: any of the club's owners and admins edits, renews, sells and removes it; another club's admin, a member and the player paths can't", async () => {
        const id = await clubListing(OLIVIA);
        // Adam (an admin, not the one who listed it) edits: the terms change.
        const edited = await updateClubListing(db, ADAM, 1, id, { priceMinor: 2000 }, opt);
        assert.ok(edited.ok, JSON.stringify(edited));
        assert.deepEqual([edited.value.priceMinor, edited.value.termsVersion, edited.value.club?.name], [2000, 2, "Three Wolves Badminton Club"]);
        // Another club's admin, through their own club or this one; a member; the club's own Marketplace off.
        // Another club's admin acting for their own club finds nothing here (under enforce this connection can't even read their club's roles).
        const otherClub = mode === "off" ? NOT_FOUND : FORBIDDEN;
        assert.deepEqual(await updateClubListing(db, TAMA, club2, id, { priceMinor: 1 }, opt), otherClub, "another club's admin, from their club");
        assert.deepEqual(await updateClubListing(db, TAMA, 1, id, { priceMinor: 1 }, opt), FORBIDDEN, "another club's admin, naming this club");
        assert.deepEqual(await updateClubListing(db, MIA, 1, id, { priceMinor: 1 }, opt), FORBIDDEN, "a member");
        assert.deepEqual(await renewClubListing(db, TAMA, 1, id, opt), FORBIDDEN);
        assert.deepEqual(await removeClubListing(db, TAMA, club2, id, opt), otherClub);
        // The player paths never reach a club's listing, even for the admin who made it.
        assert.deepEqual(await updateListing(db, OLIVIA, id, { priceMinor: 1 }, opt), NOT_FOUND);
        assert.deepEqual(await renewListing(db, OLIVIA, id, opt), NOT_FOUND);
        assert.equal(Number((await rows(`SELECT price_minor FROM market_listings WHERE id = $1`, [id]))[0].price_minor), 2000);
        // Strict patch, as the player's.
        assert.deepEqual(await updateClubListing(db, ADAM, 1, id, { status: "sold" }, opt), { ok: false, code: "invalid" });
        assert.deepEqual(await updateClubListing(db, ADAM, 1, id, { title: "Vape pen, new" }, opt), { ok: false, code: "banned_item" });

        const renewed = await renewClubListing(db, ADAM, 1, id, opt);
        assert.ok(renewed.ok);
        assert.equal(renewed.value.own?.renewals, 1);
        // A suspended admin can't act for the club; demoted, neither.
        await suspend(db, { playerId: ADAM, scope: "market", until: null, reasonCode: "scam", actorId: null }, KEYS);
        assert.deepEqual(await markClubListingSold(db, ADAM, 1, id, opt), FORBIDDEN, "suspended");
        await admin.query(`DELETE FROM player_suspensions`);
        await admin.query(`DELETE FROM club_roles WHERE player_id = $1 AND tenant_id = 1`, [ADAM]);
        assert.deepEqual(await markClubListingSold(db, ADAM, 1, id, opt), FORBIDDEN, "no longer an admin");
        assert.deepEqual(await markClubListingSold(db, OLIVIA, 1, id, opt), OK);
        assert.equal((await listing(id)).status, "sold");
        assert.deepEqual(await removeClubListing(db, OLIVIA, 1, id, opt), OK);
        assert.equal((await listing(id)).status, "removed");
        const shown = await clubListings(db, OLIVIA, 1, opt);
        assert.ok(shown.ok);
        assert.deepEqual(shown.value.map((l) => l.id), [], "removed listings leave the page");
        assert.deepEqual(await clubListings(db, MIA, 1, opt), FORBIDDEN);
      });

      test("a club's listing says how the buyer gets the item (Admin's form: the boxes ticked); none ticked, or a made-up one, is refused", async () => {
        // Left out (the form before this change): pick-up or a public meet-up, as every listing was.
        assert.deepEqual((await rows(`SELECT delivery_options FROM market_listings WHERE id = $1`, [await clubListing()]))[0].delivery_options, ["pickup", "meetup"]);
        const made = await createClubListing(db, OLIVIA, 1, await item(OLIVIA, { deliveryOptions: ["meetup", "delivery"] }), opt);
        assert.ok(made.ok, JSON.stringify(made));
        assert.deepEqual(made.value.deliveryOptions, ["delivery", "meetup"], "in the one order, whatever order was sent");
        assert.deepEqual(await createClubListing(db, OLIVIA, 1, await item(OLIVIA, { deliveryOptions: [] }), opt), { ok: false, code: "delivery_required" });
        assert.deepEqual(await createClubListing(db, OLIVIA, 1, await item(OLIVIA, { deliveryOptions: ["drone"] }), opt), { ok: false, code: "delivery_invalid" });
        const edited = await updateClubListing(db, ADAM, 1, made.value.id, { deliveryOptions: ["pickup"] }, opt);
        assert.ok(edited.ok, JSON.stringify(edited));
        assert.deepEqual(edited.value.deliveryOptions, ["pickup"]);
        assert.deepEqual(await updateClubListing(db, ADAM, 1, made.value.id, { deliveryOptions: [] }, opt), { ok: false, code: "delivery_required" });
        const shown = await clubListings(db, ADAM, 1, opt);
        assert.ok(shown.ok);
        assert.deepEqual(shown.value.find((l) => l.id === made.value.id)?.deliveryOptions, ["pickup"]);
      });

      test("a club's listing needs the club's contact address, and the cap of 20 is the club's", async () => {
        // A club other than the built-in one (which falls back to its built-in address: lib/marketplace/club-contact.ts).
        await admin.query(`UPDATE tenants SET slug = 'wolves-elsewhere', terms = terms - 'contact_email' WHERE id = 1`);
        try {
          assert.equal(await clubHasContact(db, 1), false);
          assert.deepEqual(await createClubListing(db, OLIVIA, 1, await item(OLIVIA), opt), { ok: false, code: "no_contact" });
          await admin.query(`UPDATE tenants SET terms = terms || '{"contact_email": "not an address"}'::jsonb WHERE id = 1`);
          assert.deepEqual(await createClubListing(db, OLIVIA, 1, await item(OLIVIA), opt), { ok: false, code: "no_contact" });
        } finally {
          await admin.query(`UPDATE tenants SET slug = 'three-wolves' WHERE id = 1`);
        }
        // The built-in club with no address of its own (or one that isn't an address): its built-in one counts.
        assert.equal(await clubHasContact(db, 1), true);
        await admin.query(`UPDATE tenants SET terms = terms || '{"contact_email": "hello@wolves.test"}'::jsonb WHERE id = 1`);
        await suspend(db, { playerId: OLIVIA, scope: "all", until: null, reasonCode: "scam", actorId: null }, KEYS);
        assert.deepEqual(await createClubListing(db, OLIVIA, 1, await item(OLIVIA), opt), FORBIDDEN, "a suspended admin");
        assert.ok((await createClubListing(db, ADAM, 1, await item(ADAM), opt)).ok);
      });

      test("an admin's new photo on a club's listing joins the listing's other photos, and the listing stays the club's", async () => {
        const id = await clubListing(OLIVIA);
        const adams = await photo(ADAM);
        const edited = await updateClubListing(db, ADAM, 1, id, { photoIds: [adams] }, opt);
        assert.ok(edited.ok, JSON.stringify(edited));
        assert.equal(edited.value.photos.length, 1);
        assert.equal(edited.value.photos[0].state, "approved");
        assert.deepEqual(await rows(`SELECT player_id FROM player_photos WHERE id = $1`, [adams]), [{ player_id: OLIVIA }]);
        // A member still sees it with its photo.
        assert.deepEqual(await browsed(PETE), [id]);
        // Someone else's photo is not theirs to use.
        assert.deepEqual(await updateClubListing(db, ADAM, 1, id, { photoIds: [await photo(MIA)] }, opt), { ok: false, code: "photo_not_found" });
        // Nor the listing's holder's spare ones (Olivia's, on no listing): only the admin's own, and those already on it.
        const olivias = await photo(OLIVIA);
        assert.deepEqual(await updateClubListing(db, ADAM, 1, id, { photoIds: [adams, olivias] }, opt), { ok: false, code: "photo_not_found" });
        const more = await photo(ADAM);
        const kept = await updateClubListing(db, ADAM, 1, id, { photoIds: [adams, more] }, opt);
        assert.ok(kept.ok, JSON.stringify(kept));
        // Olivia, the holder, may still add her own.
        assert.ok((await updateClubListing(db, OLIVIA, 1, id, { photoIds: [adams, more, olivias] }, opt)).ok);
      });

      test("buyers: the club's admins see them, confirm, decline and release; contact gives the acting admin the buyer's email and logs that admin", async () => {
        const id = await clubListing(OLIVIA);
        const pete = await committed(PETE, id);
        const quinn = await committed(QUINN, id);
        const page = await clubListings(db, ADAM, 1, opt);
        assert.ok(page.ok);
        const shown = page.value.find((l) => l.id === id)!;
        assert.deepEqual(shown.commitments.map((c) => [c.id, c.buyer.displayName, c.state]), [
          [pete, "Person 4", "requested"],
          [quinn, "Person 5", "requested"],
        ]);
        assert.ok(!JSON.stringify(page.value).includes("@"), "no email on the page's data");
        // Not another club's admin, not a member, not before a buyer is confirmed.
        const otherClub = mode === "off" ? NOT_FOUND : FORBIDDEN;
        assert.deepEqual(await confirmClubBuyer(db, TAMA, club2, pete, opt), otherClub);
        assert.deepEqual(await confirmClubBuyer(db, MIA, 1, pete, opt), FORBIDDEN);
        assert.deepEqual(await clubContact(db, ADAM, 1, id, opt), NOT_FOUND, "nobody confirmed yet");
        assert.deepEqual(await declineClubBuyer(db, ADAM, 1, quinn, opt), { ok: true, value: { listingId: id } });
        assert.deepEqual(await confirmClubBuyer(db, ADAM, 1, pete, opt), { ok: true, value: { listingId: id } });
        assert.equal((await listing(id)).status, "committed");
        assert.deepEqual((await listNotices(db, PETE)).map((x) => x.kind), ["confirmed"]);
        // Confirmed: the buyer gets the club's address, the acting admin the buyer's.
        const petesEmail = String((await rows(`SELECT email FROM players WHERE id = $1`, [PETE]))[0].email);
        assert.deepEqual(await clubContact(db, ADAM, 1, id, opt), { ok: true, value: { email: petesEmail, subject: "About my listing: Club shuttles, a tube", name: "Person 4" } });
        assert.deepEqual(await clubContact(db, MIA, 1, id, opt), FORBIDDEN);
        assert.deepEqual(await clubContact(db, TAMA, club2, id, opt), otherClub);
        assert.deepEqual((await contactFor(db, PETE, id, opt)).ok, true);
        assert.deepEqual(await rows(`SELECT viewer_id, other_id, other_club_id FROM market_contact_reveals ORDER BY id`), [
          { viewer_id: ADAM, other_id: PETE, other_club_id: null },
          { viewer_id: PETE, other_id: null, other_club_id: 1 },
        ]);
        // While committed nothing can be edited; release first.
        assert.deepEqual(await updateClubListing(db, ADAM, 1, id, { priceMinor: 1 }, opt), { ok: false, code: "committed" });
        assert.deepEqual(await releaseClubBuyer(db, OLIVIA, 1, id, opt), OK);
        assert.equal((await listing(id)).status, "active");
        assert.deepEqual(await clubContact(db, ADAM, 1, id, opt), NOT_FOUND, "released: nothing more to give");
        assert.equal((await rows(`SELECT count(*)::int AS n FROM market_contact_reveals`))[0].n, 2, "a refusal logs nothing");
      });

      test("one prohibited-item report doesn't hide a listing but puts it first in the club's queue, due in 12 hours", async () => {
        const first = await playerListing(MIA);
        const second = await playerListing(MIA);
        const spam = await report(PETE, first, "spam");
        assert.ok(spam.ok);
        // An older report whose deadline is sooner.
        await admin.query(`UPDATE content_reports SET due_at = now() + interval '1 hour' WHERE id = $1`, [spam.value.id]);
        const filed = Date.now();
        const urgent = await report(PETE, second, "prohibited_item");
        assert.ok(urgent.ok);
        assert.equal((await listing(second)).hidden, false, "one report hides nothing");
        assert.ok((await browsed(QUINN)).includes(second));
        const queue = await clubQueue(db, { tenantId: 1, viewerId: ADAM }, { seal });
        assert.deepEqual(queue.map((i) => i.reportId), [urgent.value.id, spam.value.id], "first, though due later");
        const top = queue[0];
        assert.equal(top.urgent, true);
        assert.equal(queue[1].urgent, false);
        assert.equal(top.severity, "normal");
        assert.ok(Math.abs(new Date(top.dueAt).getTime() - (filed + REPORT_DUE_HOURS.serious * HOUR)) < 60_000, top.dueAt);
        assert.deepEqual([top.target.type, top.target.id, top.target.state], ["listing", second, "visible"]);
        assert.match(top.target.preview ?? "", /Yonex Astrox 88D, 4U/);
        assert.deepEqual(top.target.author, { publicId: top.target.author!.publicId, displayName: "Person 3" });
        // A scam report is first too; a club's own listing goes to the platform, never to the club.
        const scam = await report(QUINN, first, "scam");
        assert.ok(scam.ok);
        assert.equal((await clubQueue(db, { tenantId: 1, viewerId: ADAM }, { seal }))[0].urgent, true);
        const clubs = await clubListing(OLIVIA);
        const aboutClub = await report(PETE, clubs, "prohibited_item");
        assert.ok(aboutClub.ok);
        assert.ok(!(await queueIds()).includes(aboutClub.value.id), "not the club's to judge");
        await admin.query(`DELETE FROM club_roles WHERE player_id = $1 AND tenant_id = 1`, [ADAM]);
        assert.ok(!(await queueIds(OLIVIA)).includes(aboutClub.value.id), "not even once its lister is no longer an admin");
        assert.ok((await platformQueue(db, { viewerId: 999, platform: true }, { seal })).some((i) => i.reportId === aboutClub.value.id));
      });

      test("three different people with the Marketplace reporting a listing within a day hide it; a moderator confirms or restores", async () => {
        const id = await playerListing(MIA);
        assert.ok((await report(PETE, id, "scam")).ok);
        assert.deepEqual(await report(PETE, id, "prohibited_item"), { ok: false, code: "duplicate" }, "the same person twice is one");
        assert.ok((await report(QUINN, id, "spam")).ok);
        assert.equal((await listing(id)).hidden, false, "two people: not yet");
        // A suspended person's report counts for nothing; a report older than a day neither.
        await suspend(db, { playerId: TAMA, scope: "market", until: null, reasonCode: "spam", actorId: null }, KEYS);
        assert.ok((await report(TAMA, id, "other")).ok);
        assert.equal((await listing(id)).hidden, false, "a suspended reporter");
        await admin.query(`UPDATE content_reports SET created_at = now() - interval '25 hours' WHERE reporter_id = $1`, [PETE]);
        const third = await report(SIONE, id, "other");
        assert.ok(third.ok);
        assert.equal((await listing(id)).hidden, false, "Pete's is more than a day old");
        await admin.query(`UPDATE content_reports SET created_at = now() WHERE reporter_id = $1`, [PETE]);
        await admin.query(`DELETE FROM content_reports WHERE reporter_id = $1`, [SIONE]);
        const hidingOne = await report(SIONE, id, "other");
        assert.ok(hidingOne.ok);
        assert.equal((await listing(id)).hidden, true, "three different people");
        assert.deepEqual(await actions(), [{ actor_id: null, target_type: "listing", target_id: id, action: "hide", reason: "three_reports", club_id: null }]);
        assert.ok(!(await browsed(SIONE)).includes(id));
        assert.deepEqual(await getListing(db, QUINN, id, opt), NOT_FOUND);
        const own = await getListing(db, MIA, id, opt);
        assert.ok(own.ok && own.value.own?.hidden === true, "the seller still sees it, hidden");
        // The seller can't touch it while hidden.
        assert.deepEqual(await renewListing(db, MIA, id, opt), NOT_FOUND);
        // The reports stay open for a moderator, who restores it: back in browse, and the reports are closed.
        const queue = await clubQueue(db, { tenantId: 1, viewerId: ADAM }, { seal });
        const mine = queue.filter((i) => i.target.type === "listing" && i.target.id === id);
        assert.equal(mine.length, 4);
        assert.equal(mine[0].target.state, "hidden");
        assert.deepEqual(await act(db, { playerId: ADAM, tenantId: 1, platform: false }, mine[0].reportId, "restore"), { ok: true, value: { status: "dismissed" } });
        assert.equal((await listing(id)).hidden, false);
        assert.ok((await browsed(SIONE)).includes(id));
        assert.deepEqual(await queueIds(), [], "every report about it is closed");
        // A new report after the restore starts again from one.
        await admin.query(`DELETE FROM player_suspensions`);
        assert.ok((await report(TAMA, id, "spam")).ok);
        assert.equal((await listing(id)).hidden, false);
      });

      test("a moderator's hide sets hidden_at and confirms an automatic hide; remove (the platform's) is for good; the audit names ids only", async () => {
        const id = await playerListing(MIA);
        const r = await report(PETE, id, "prohibited_item");
        assert.ok(r.ok);
        assert.deepEqual(await act(db, { playerId: ADAM, tenantId: 1, platform: false }, r.value.id, "hide", { reason: "Rule 3" }), { ok: true, value: { status: "actioned" } });
        assert.deepEqual(await listing(id), { status: "active", hidden: true, removed: false });
        assert.deepEqual((await actions()).at(-1), { actor_id: ADAM, target_type: "listing", target_id: id, action: "hide", reason: "Rule 3", club_id: 1 });
        // A club can't remove; the platform can, and then nothing brings it back.
        const again = await report(QUINN, id, "scam");
        assert.deepEqual(again, NOT_FOUND, "a hidden listing can't be reported");
        await admin.query(`UPDATE market_listings SET hidden_at = NULL WHERE id = $1`, [id]);
        const r2 = await report(QUINN, id, "scam");
        assert.ok(r2.ok);
        assert.deepEqual(await act(db, { playerId: ADAM, tenantId: 1, platform: false }, r2.value.id, "remove"), FORBIDDEN);
        assert.deepEqual(await act(db, { playerId: 999, tenantId: null, platform: true }, r2.value.id, "remove"), { ok: true, value: { status: "actioned" } });
        assert.deepEqual(await listing(id), { status: "removed", hidden: false, removed: true });
        assert.deepEqual(await act(db, { playerId: 999, tenantId: null, platform: true }, r2.value.id, "restore"), { ok: false, code: "invalid" });
        assert.deepEqual(await getListing(db, MIA, id, opt), NOT_FOUND, "gone for its seller too");
        const item = (await platformQueue(db, { viewerId: 999, platform: true }, { seal, handled: true })).find((i) => i.reportId === r2.value.id)!;
        assert.deepEqual([item.target.state, item.target.preview], ["removed", null]);
        // No words in the record.
        assert.ok(!JSON.stringify(await rows(`SELECT * FROM moderation_actions`)).includes("Yonex"));
      });

      test("questions and answers in the queue: shown in place; hiding a question takes it off the listing; hiding an answer takes the answer only", async () => {
        const id = await playerListing(MIA);
        const q = await ask(db, PETE, id, "Is the grip new?", opt);
        assert.ok(q.ok);
        const a = await answer(db, MIA, q.value.id, "Yes, new last month.", opt);
        assert.ok(a.ok);
        const aboutQuestion = await report(QUINN, q.value.id, "spam", "question");
        const aboutAnswer = await report(QUINN, q.value.id, "spam", "answer");
        assert.ok(aboutQuestion.ok && aboutAnswer.ok);
        const queue = await clubQueue(db, { tenantId: 1, viewerId: ADAM }, { seal });
        const byId = new Map(queue.map((i) => [i.reportId, i]));
        const qi = byId.get(aboutQuestion.value.id)!;
        const ai = byId.get(aboutAnswer.value.id)!;
        assert.deepEqual([qi.target.type, qi.target.preview, qi.target.state, qi.target.author?.displayName], ["question", "Is the grip new?", "visible", "Person 4"]);
        assert.deepEqual([ai.target.type, ai.target.preview, ai.target.state, ai.target.author?.displayName], ["answer", "Yes, new last month.", "visible", "Person 3"]);
        const asAdam = { playerId: ADAM, tenantId: 1, platform: false };
        assert.deepEqual(await act(db, asAdam, aboutAnswer.value.id, "hide"), { ok: true, value: { status: "actioned" } });
        let seen = await listQuestions(db, SIONE, id, opt);
        assert.ok(seen.ok);
        assert.deepEqual(seen.value.map((x) => [x.body, x.answer]), [["Is the grip new?", null]], "the answer goes, the question stays");
        assert.deepEqual(await act(db, asAdam, aboutQuestion.value.id, "hide"), { ok: true, value: { status: "actioned" } });
        seen = await listQuestions(db, SIONE, id, opt);
        assert.ok(seen.ok);
        assert.deepEqual(seen.value, []);
        assert.deepEqual(await act(db, asAdam, aboutQuestion.value.id, "restore"), { ok: true, value: { status: "actioned" } });
        seen = await listQuestions(db, SIONE, id, opt);
        assert.ok(seen.ok);
        assert.equal(seen.value.length, 1);
        assert.deepEqual(await act(db, asAdam, aboutAnswer.value.id, "restore"), { ok: false, code: "invalid" }, "an answer taken down has nothing to bring back");
        assert.deepEqual(
          (await actions()).map((x) => [x.target_type, x.action]),
          [
            ["answer", "hide"],
            ["question", "hide"],
            ["question", "restore"],
          ],
        );
      });

      test("after a moderator restores a listing, the people already weighed can't hide it again; three new ones can", async () => {
        const id = await playerListing(MIA);
        for (const p of [PETE, QUINN, SIONE]) assert.ok((await report(p, id, "spam")).ok);
        assert.equal((await listing(id)).hidden, true);
        const r = (await clubQueue(db, { tenantId: 1, viewerId: ADAM }, { seal })).find((i) => i.target.id === id)!;
        assert.deepEqual(await act(db, { playerId: ADAM, tenantId: 1, platform: false }, r.reportId, "restore"), { ok: true, value: { status: "dismissed" } });
        assert.equal((await listing(id)).hidden, false);
        // The same three again: each report is taken (a moderator sees it), but none of them hides anything now.
        for (const p of [PETE, QUINN, SIONE]) assert.ok((await report(p, id, "scam")).ok);
        assert.equal((await listing(id)).hidden, false, "the three a moderator overruled");
        for (const p of [RUA, UMA]) await join(p);
        await admin.query(`UPDATE market_members SET created_at = now() - interval '30 days'`);
        assert.ok((await report(RUA, id, "spam")).ok);
        assert.ok((await report(UMA, id, "spam")).ok);
        assert.equal((await listing(id)).hidden, false, "two new people");
        await join(VIC);
        await admin.query(`UPDATE market_members SET created_at = now() - interval '30 days' WHERE player_id = $1`, [VIC]);
        assert.ok((await report(VIC, id, "spam")).ok);
        assert.equal((await listing(id)).hidden, true, "three people not counted before");
        assert.deepEqual((await actions()).map((a) => [a.actor_id, a.action, a.reason]), [
          [null, "hide", "three_reports"],
          [ADAM, "restore", null],
          [null, "hide", "three_reports"],
        ]);
      });

      test("after a restore, the people already weighed count again once the seller changes the terms (security review L5)", async () => {
        const id = await playerListing(MIA);
        for (const p of [PETE, QUINN, SIONE]) assert.ok((await report(p, id, "spam")).ok);
        const r = (await clubQueue(db, { tenantId: 1, viewerId: ADAM }, { seal })).find((i) => i.target.id === id)!;
        assert.deepEqual(await act(db, { playerId: ADAM, tenantId: 1, platform: false }, r.reportId, "restore"), { ok: true, value: { status: "dismissed" } });
        assert.equal((await listing(id)).hidden, false);
        // A change that isn't to the terms (the town) doesn't bring them back.
        assert.ok((await updateListing(db, MIA, id, { city: "Porirua" }, opt)).ok);
        for (const p of [PETE, QUINN, SIONE]) assert.ok((await report(p, id, "scam")).ok);
        assert.equal((await listing(id)).hidden, false, "the same listing they were overruled on");
        // The seller edits it into something else: what the moderator weighed is gone, so they count again.
        assert.ok((await updateListing(db, MIA, id, { description: "Now a different racquet, restrung last week." }, opt)).ok);
        assert.equal((await rows(`SELECT terms_changed_at IS NOT NULL AS changed FROM market_listings WHERE id = $1`, [id]))[0].changed, true);
        // Their reports are still open; the next report anyone files counts them again (without the change: one).
        await join(RUA);
        await admin.query(`UPDATE market_members SET created_at = now() - interval '30 days'`);
        assert.ok((await report(RUA, id, "spam")).ok);
        assert.equal((await listing(id)).hidden, true, "the three overruled reporters count again after the terms changed");
        assert.deepEqual((await actions()).map((a) => [a.actor_id, a.action, a.reason]), [
          [null, "hide", "three_reports"],
          [ADAM, "restore", null],
          [null, "hide", "three_reports"],
        ]);
      });

      test("a listing's terms_changed_at is set only when its terms change", async () => {
        const id = await playerListing(MIA);
        const at = async () => (await rows(`SELECT terms_changed_at FROM market_listings WHERE id = $1`, [id]))[0].terms_changed_at;
        assert.equal(await at(), null, "never changed since it was listed");
        assert.ok((await updateListing(db, MIA, id, { city: "Porirua" }, opt)).ok);
        assert.equal(await at(), null, "the town isn't part of the terms");
        assert.ok((await updateListing(db, MIA, id, { priceMinor: 9000 }, opt)).ok);
        assert.notEqual(await at(), null);
      });

      test(`a reporter counts only after ${REPORTER_MIN_DAYS} days on the Marketplace and while still in the listing's club with it on`, async () => {
        assert.equal(REPORTER_MIN_DAYS, 7);
        const id = await playerListing(MIA);
        assert.ok((await report(PETE, id, "spam")).ok);
        assert.ok((await report(SIONE, id, "spam")).ok);
        // Sione leaves Three Wolves (still in Hanoi Smash, which has the Marketplace).
        await admin.query(`UPDATE club_members SET status = 'disabled' WHERE tenant_id = 1 AND user_id = $1`, [SIONE]);
        // Rua joined the Marketplace minutes ago.
        await join(RUA);
        assert.ok((await report(RUA, id, "spam")).ok);
        assert.equal((await listing(id)).hidden, false, "a new account and someone who left the club");
        await admin.query(`UPDATE market_members SET created_at = now() - make_interval(days => ${REPORTER_MIN_DAYS - 1}) WHERE player_id = $1`, [RUA]);
        const quinns = await report(QUINN, id, "spam");
        assert.ok(quinns.ok);
        assert.equal((await listing(id)).hidden, false, `${REPORTER_MIN_DAYS - 1} days is not enough`);
        await admin.query(`UPDATE market_members SET created_at = now() - make_interval(days => ${REPORTER_MIN_DAYS + 1}) WHERE player_id = $1`, [RUA]);
        await admin.query(`UPDATE club_members SET status = 'active' WHERE tenant_id = 1 AND user_id = $1`, [SIONE]);
        // The Marketplace off for the listing's club: nobody counts.
        await admin.query(`UPDATE tenant_modules SET enabled = false WHERE tenant_id = 1 AND module_id = 'marketplace'`);
        await hideAfterReports(db, { reportId: quinns.value.id, targetId: id });
        assert.equal((await listing(id)).hidden, false, "nobody is in the listing's club with the Marketplace on");
        await marketOn(1);
        await hideAfterReports(db, { reportId: quinns.value.id, targetId: id });
        assert.equal((await listing(id)).hidden, true, "Pete, Quinn, Rua (now 8 days) and Sione (back)");
      });

      test("a report on a club's listing names no author: no personal suspension; hide and remove still work", async () => {
        const id = await clubListing(OLIVIA);
        const r = await report(PETE, id, "prohibited_item");
        const cs = await report(QUINN, id, "child_safety");
        assert.ok(r.ok && cs.ok);
        const platform = { playerId: 999, tenantId: null, platform: true };
        const items = (await platformQueue(db, { viewerId: 999, platform: true }, { seal })).filter((i) => i.target.id === id);
        assert.equal(items.length, 2);
        for (const i of items) assert.deepEqual([i.authorKnown, i.target.author], [false, null], i.reason);
        assert.deepEqual(await act(db, platform, r.value.id, "suspend", { days: 7 }), { ok: false, code: "invalid" });
        assert.deepEqual(await act(db, platform, cs.value.id, "suspend", { days: null }), { ok: false, code: "invalid" });
        assert.deepEqual(await rows(`SELECT player_id FROM player_suspensions`), [], "the admin who listed it is not touched");
        assert.deepEqual(await act(db, platform, r.value.id, "hide"), { ok: true, value: { status: "actioned" } });
        assert.equal((await listing(id)).hidden, true);
        const again = await report(PETE, await clubListing(ADAM), "scam");
        assert.ok(again.ok);
        assert.deepEqual(await act(db, platform, again.value.id, "remove"), { ok: true, value: { status: "actioned" } });
      });

      test("a club can't hide again what the platform hid (so it can't restore it later); it may confirm the system's hide", async () => {
        const id = await playerListing(MIA);
        const pete = await report(PETE, id, "spam");
        assert.ok(pete.ok);
        // The platform hides it (through a report of its own).
        await admin.query(`UPDATE market_listings SET hidden_at = now() WHERE id = $1`, [id]);
        await admin.query(`INSERT INTO moderation_actions (actor_id, target_type, target_id, action) VALUES (999, 'listing', $1, 'hide')`, [id]);
        const asAdam = { playerId: ADAM, tenantId: 1, platform: false };
        assert.deepEqual(await act(db, asAdam, pete.value.id, "hide"), FORBIDDEN);
        assert.deepEqual(await act(db, asAdam, pete.value.id, "restore"), FORBIDDEN);
        assert.equal((await rows(`SELECT count(*)::int AS n FROM moderation_actions WHERE club_id = 1`))[0].n, 0);
        // The system's hide (three reports) is the club's to confirm.
        const other = await playerListing(MIA);
        for (const p of [PETE, QUINN, SIONE]) assert.ok((await report(p, other, "spam")).ok);
        assert.equal((await listing(other)).hidden, true);
        const first = (await clubQueue(db, { tenantId: 1, viewerId: ADAM }, { seal })).find((i) => i.target.id === other)!;
        assert.deepEqual(await act(db, asAdam, first.reportId, "hide"), { ok: true, value: { status: "actioned" } });
      });

      test("confirm and decline audit the commitment's own listing, whatever id the form sent", async () => {
        const a = await clubListing(OLIVIA);
        const b = await clubListing(OLIVIA);
        const pete = await committed(PETE, b);
        const quinn = await committed(QUINN, b);
        assert.deepEqual(await declineClubBuyer(db, ADAM, 1, quinn, opt), { ok: true, value: { listingId: b } });
        assert.deepEqual(await confirmClubBuyer(db, ADAM, 1, pete, opt), { ok: true, value: { listingId: b } });
        assert.notEqual(a, b);
        assert.deepEqual(await confirmClubBuyer(db, ADAM, 1, 999999, opt), NOT_FOUND);
      });

      test("a moderator's decision in flight is seen by the hide: the third report waits for it, then counts what it left open", async () => {
        const id = await playerListing(MIA);
        assert.ok((await report(PETE, id, "spam")).ok);
        assert.ok((await report(QUINN, id, "spam")).ok);
        // A moderator's transaction (as act does): the listing's row first, then the reports closed and the action written.
        const held = new pg.Client({ connectionString: urlFor(NAME) });
        await held.connect();
        try {
          await held.query("BEGIN");
          await held.query(`SELECT id FROM market_listings WHERE id = $1 FOR UPDATE`, [id]);
          await held.query(`UPDATE content_reports SET status = 'dismissed', handled_by = $2, handled_at = now() WHERE target_type = 'listing' AND target_id = $1 AND status = 'open'`, [id, ADAM]);
          await held.query(`INSERT INTO moderation_actions (actor_id, target_type, target_id, action, club_id) VALUES ($2, 'listing', $1, 'dismiss', 1)`, [id, ADAM]);
          let settled = false;
          const third = report(SIONE, id, "spam").finally(() => {
            settled = true;
          });
          // Wait until the hide is waiting for the row (or, without the lock, has finished).
          for (let i = 0; i < 100 && !settled; i++) {
            const waiting = await rows(`SELECT 1 FROM pg_stat_activity WHERE datname = $1 AND wait_event_type = 'Lock'`, [NAME]);
            if (waiting.length) break;
            await new Promise((r) => setTimeout(r, 20));
          }
          assert.equal(settled, false, "the hide waits for the moderator");
          await held.query("COMMIT");
          assert.ok((await third).ok);
        } finally {
          await held.end();
        }
        assert.equal((await listing(id)).hidden, false, "Pete's and Quinn's were dismissed: one open report hides nothing");
      });
    });
  }
});
