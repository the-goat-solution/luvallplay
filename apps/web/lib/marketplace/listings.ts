// Listings: making, changing, renewing, selling, removing, and the daily
// expiry (Marketplace plan, Task 2).
//
// - A listing is checked by Task 1's checkListing (the limits, banned items,
//   no contact details) against the club it is listed from: that club's
//   currency and sports. The town goes through cleanCity (no addresses).
// - A player's listing NEVER sets seller_club_id: nothing on this path takes
//   it. A club's own listing ("Club" badge) is made by createClubListing,
//   for the club's owners and admins only (Admin, Task 6, calls it with the
//   session's club).
// - Photos: the seller's own, uploaded for a listing (purpose 'market'),
//   filed under the listing's club, not deleted, approved or waiting for an
//   admin, and in no other listing. Anything else is `photo_not_found`.
// - At most 20 active listings per player (or per club, for a club's own):
//   counted and written behind withPlayerLock, so parallel requests can't
//   pass the cap. Live means `active` with its date still to come, or
//   `committed`.
// - Terms can't change under a buyer. A change to the title, description,
//   price, condition or photos (their order too) makes a new terms_version
//   and withdraws every buyer still waiting (`requested`), with a notice
//   to each (lib/marketplace/notices.ts). While a buyer is
//   confirmed (the listing `committed`) nothing can be edited: `committed`
//   until the seller releases them (Task 3).
// - Moderation wins over the seller: a listing a moderator hid or removed
//   can't be edited, renewed, sold or removed by its seller (`not_found`).
// - Every by-id call answers someone else's listing, a club's listing, an id
//   nobody has and a malformed id alike: `not_found`.
//
// The write paths need a database that can give a connection (the lock's
// transaction): `LockDb`, the app's `sql`. They must not be called inside
// another withPlayerLock.
import {
  MARKET_LIMITS,
  checkListing,
  cleanCity,
  nextTermsVersion,
  termsChanged,
  type CleanListing,
  type ListingError,
  type ListingInput,
} from "@luvallplay/core/marketplace";
import { isClubAdmin, isClubRole } from "@luvallplay/auth";
import { err, ok, type Result } from "../moderation/result.ts";
import { pilotModuleOn, type Env } from "../juniors/switch-rule.ts";
import { withPlayerLock, type LockPool } from "../player-lock.ts";
import { marketAccess, type Db } from "./members.ts";
import { isListingId, sellerView, type ListingDetail } from "./browse.ts";

export type { Db };
/** A `Db` that can also hand out a connection, for the cap's lock and the edits' transaction (the app's `sql` is one). */
export type LockDb = Db & LockPool;

/** A listing as its seller sees it. */
export type Listing = ListingDetail;

type Options = { env?: Env };

const MAX_INT4 = 2_147_483_647;
const isId = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 1 && v <= MAX_INT4;
const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k) && (o as Record<string, unknown>)[k] !== undefined;

/** The fields a seller may change. Anything else in a patch is refused whole (`invalid`). */
export const LISTING_PATCH_FIELDS = ["title", "description", "priceMinor", "category", "condition", "sport", "city", "photoIds"] as const;

const LIVE = `(status = 'committed' OR (status = 'active' AND expires_at > now()))`;
const DAYS = `make_interval(days => ${MARKET_LIMITS.days})`;
// Postgres: unique_violation. The only unique key a listing write can trip is market_listing_photos_photo_id_key.
const UNIQUE = "23505";
// Postgres: check_violation. checkListing and cleanCity keep every value inside the table's checks, so this
// should never happen; if one ever slips through (a rule changed on one side only), the person gets
// `invalid` and nothing is written, never a server error.
const CHECK = "23514";

type Club = { currency: string; sports: string[] };

async function clubTerms(db: Db, clubId: number): Promise<Club | null> {
  const r = (await db.query(`SELECT currency, sports FROM tenants WHERE id = $1`, [clubId])).rows[0];
  return r ? { currency: String(r.currency), sports: Array.isArray(r.sports) ? r.sports.map(String) : [] } : null;
}

/** The town as saved: null when none is given, `false` when what is given isn't a town. */
function town(raw: unknown): string | null | false {
  if (raw === undefined || raw === null || (typeof raw === "string" && raw.trim() === "")) return null;
  return cleanCity(raw) ?? false;
}

/** Whether every one of these photos may go on this listing (see the top of the file). */
async function photosUsable(tx: Db, photoIds: number[], ownerId: number, clubId: number, listingId: number | null): Promise<boolean> {
  if (photoIds.length === 0 || !photoIds.every(isId)) return false;
  const { rows } = await tx.query(
    `SELECT count(*)::int AS n FROM player_photos ph
     WHERE ph.id = ANY($1::int[]) AND ph.player_id = $2 AND ph.tenant_id = $3 AND ph.purpose = 'market'
       AND ph.deleted_at IS NULL AND ph.status IN ('approved', 'needs_review')
       AND NOT EXISTS (SELECT 1 FROM market_listing_photos lp WHERE lp.photo_id = ph.id AND lp.listing_id IS DISTINCT FROM $4::bigint)`,
    [photoIds, ownerId, clubId, listingId],
  );
  return Number(rows[0]?.n) === photoIds.length;
}

async function writePhotos(tx: Db, listingId: number, photoIds: number[]): Promise<void> {
  await tx.query(`DELETE FROM market_listing_photos WHERE listing_id = $1`, [listingId]);
  await tx.query(
    `INSERT INTO market_listing_photos (listing_id, position, photo_id) SELECT $1, p.ord, p.id FROM unnest($2::int[]) WITH ORDINALITY AS p(id, ord)`,
    [listingId, photoIds],
  );
}

const isPhotoClash = (e: unknown) => (e as { code?: string } | null)?.code === UNIQUE;
const isCheckFailure = (e: unknown) => (e as { code?: string } | null)?.code === CHECK;

type NewListing = { ownerId: number; clubId: number; clubListing: boolean; value: CleanListing; city: string | null };

/** Counts, checks the photos and writes, behind the lock of whoever the cap is about. */
async function insertListing(db: LockDb, input: NewListing): Promise<Result<number, "too_many_active" | "photo_not_found" | "invalid">> {
  const { ownerId, clubId, clubListing, value, city } = input;
  const [lockId, scope, countSql] = clubListing
    ? [clubId, "market.club-listings", `SELECT count(*)::int AS n FROM market_listings WHERE seller_club_id = $1 AND ${LIVE}`]
    : [ownerId, "market.listings", `SELECT count(*)::int AS n FROM market_listings WHERE seller_player_id = $1 AND seller_club_id IS NULL AND ${LIVE}`];
  try {
    const made = await withPlayerLock(db, lockId, scope, async (tx) => {
      if (Number((await tx.query(countSql, [lockId])).rows[0]?.n ?? 0) >= MARKET_LIMITS.activePerSeller) return "too_many_active" as const;
      if (!(await photosUsable(tx, value.photoIds, ownerId, clubId, null))) return "photo_not_found" as const;
      const { rows } = await tx.query(
        `INSERT INTO market_listings (seller_player_id, club_id, seller_club_id, sport, category, condition, title, description, search_text, price_minor, currency, city, expires_at)
         VALUES ($1, $2, CASE WHEN $3 THEN $2::int END, $4, $5, $6, $7, $8, $9, $10, $11, $12, now() + ${DAYS}) RETURNING id`,
        [ownerId, clubId, clubListing, value.sport, value.category, value.condition, value.title, value.description, value.searchText, value.priceMinor, value.currency, city],
      );
      const id = Number(rows[0].id);
      await writePhotos(tx, id, value.photoIds);
      return id;
    });
    return typeof made === "number" ? ok(made) : err(made);
  } catch (e) {
    // Two listings racing for one photo: the second insert trips the photo's unique key.
    if (isPhotoClash(e)) return err("photo_not_found");
    if (isCheckFailure(e)) return err("invalid");
    throw e;
  }
}

async function asSeller(db: Db, id: number, sellerId: number): Promise<Listing> {
  const listing = await sellerView(db, id, sellerId);
  if (!listing) throw new Error(`market listing ${id} was just written and can't be read back`);
  return listing;
}

export type CreateError = ListingError | "not_member" | "city_invalid" | "too_many_active" | "photo_not_found" | "invalid";

/**
 * A player lists an item from one of their Marketplace clubs. `not_member`
 * for someone without the Marketplace (no club, suspended), who hasn't
 * joined under the current rules, or a club that isn't one of theirs. Then
 * the listing's own problems (checkListing's first, in form order), the
 * town, the cap, and the photos. Nothing here sets seller_club_id.
 */
export async function createListing(
  db: LockDb,
  sellerId: number,
  input: ListingInput & { clubId: unknown; photoIds: unknown; city?: unknown },
  { env = process.env }: Options = {},
): Promise<Result<Listing, CreateError>> {
  const access = await marketAccess(db, sellerId, env);
  if (!access.ok || !access.member || !access.rulesCurrent) return err("not_member");
  const clubId = input?.clubId;
  if (!isId(clubId) || !access.clubIds.includes(clubId)) return err("not_member");
  const club = await clubTerms(db, clubId);
  if (!club) return err("not_member");
  const checked = checkListing(input, club);
  if (!checked.ok) return err(checked.errors[0]);
  const city = town(input.city);
  if (city === false) return err("city_invalid");
  const made = await insertListing(db, { ownerId: sellerId, clubId, clubListing: false, value: checked.value, city });
  if (!made.ok) return made;
  return ok(await asSeller(db, made.value, sellerId));
}

/** Whether this person is an owner or admin of this club (packages/auth's rule), as this connection reads club_roles. */
async function clubAdmin(db: Db, playerId: number, clubId: number): Promise<boolean> {
  const { rows } = await db.query(
    `SELECT r.role FROM club_roles r JOIN players p ON p.id = r.player_id AND p.deleted_at IS NULL WHERE r.player_id = $1 AND r.tenant_id = $2`,
    [playerId, clubId],
  );
  const role = rows[0]?.role;
  return isClubRole(role) && isClubAdmin({ role, platformAdmin: false });
}

/** Whether the club has the Marketplace on: its own row, an active club, and this deployment's switch. */
async function clubHasMarket(db: Db, clubId: number, env: Env): Promise<boolean> {
  if (!pilotModuleOn("marketplace", clubId, env)) return false;
  const { rows } = await db.query(
    `SELECT 1 FROM tenant_modules m JOIN tenants t ON t.id = m.tenant_id AND t.status = 'active' WHERE m.tenant_id = $1 AND m.module_id = 'marketplace' AND m.enabled`,
    [clubId],
  );
  return rows.length > 0;
}

/**
 * A club's own listing (the "Club" badge), made by one of the club's owners
 * or admins: `forbidden` for anyone else, for another club, and while the
 * club doesn't have the Marketplace. The photos are the person's own,
 * filed under the club. The cap of 20 is the club's.
 */
export async function createClubListing(
  db: LockDb,
  actorId: number,
  clubId: number,
  input: ListingInput & { photoIds: unknown; city?: unknown },
  { env = process.env }: Options = {},
): Promise<Result<Listing, ListingError | "forbidden" | "city_invalid" | "too_many_active" | "photo_not_found" | "invalid">> {
  if (!isId(actorId) || !isId(clubId)) return err("forbidden");
  if (!(await clubAdmin(db, actorId, clubId)) || !(await clubHasMarket(db, clubId, env))) return err("forbidden");
  const club = await clubTerms(db, clubId);
  if (!club) return err("forbidden");
  const checked = checkListing(input, club);
  if (!checked.ok) return err(checked.errors[0]);
  const city = town(input?.city);
  if (city === false) return err("city_invalid");
  const made = await insertListing(db, { ownerId: actorId, clubId, clubListing: true, value: checked.value, city });
  if (!made.ok) return made;
  return ok(await asSeller(db, made.value, actorId));
}

type Row = Record<string, unknown>;

/**
 * The seller's own player listing, locked for this transaction, while the
 * seller may still act on it: not a club's, not hidden or removed by a
 * moderator, and listed from one of their Marketplace clubs. Null otherwise.
 */
async function lockOwn(tx: Db, sellerId: number, id: number, clubIds: number[]): Promise<Row | null> {
  const { rows } = await tx.query(
    `SELECT * FROM market_listings
     WHERE id = $1 AND seller_player_id = $2 AND seller_club_id IS NULL AND hidden_at IS NULL AND NOT removed_by_moderation AND club_id = ANY($3::int[])
     FOR UPDATE`,
    [id, sellerId, clubIds],
  );
  return rows[0] ?? null;
}

/** The seller may act (access, a well-formed id): the clubs to look in, or null for `not_found`. */
async function sellerClubs(db: Db, sellerId: number, id: unknown, env: Env): Promise<number[] | null> {
  if (!isListingId(id)) return null;
  const access = await marketAccess(db, sellerId, env);
  return access.ok ? access.clubIds : null;
}

export type UpdateError = ListingError | "invalid" | "not_found" | "committed" | "city_invalid" | "photo_not_found";

/**
 * Changes the seller's own listing. The patch may hold only
 * LISTING_PATCH_FIELDS (anything else, a status or a club included, is
 * `invalid` and nothing changes). The result is checked as a new listing
 * is. A change to the terms makes a new terms_version and withdraws every
 * waiting buyer; while a buyer is confirmed, nothing changes (`committed`).
 * An active or expired listing can be edited; a sold or removed one can't.
 */
export async function updateListing(db: LockDb, sellerId: number, id: unknown, patch: Record<string, unknown>, { env = process.env }: Options = {}): Promise<Result<Listing, UpdateError>> {
  if (patch === null || typeof patch !== "object" || Array.isArray(patch)) return err("invalid");
  if (Object.keys(patch).some((k) => !(LISTING_PATCH_FIELDS as readonly string[]).includes(k))) return err("invalid");
  const clubs = await sellerClubs(db, sellerId, id, env);
  if (!clubs) return err("not_found");
  const listingId = id as number;
  try {
    const done = await withPlayerLock(db, sellerId, "market.listings", async (tx): Promise<UpdateError | null> => {
      const row = await lockOwn(tx, sellerId, listingId, clubs);
      if (!row || (row.status !== "active" && row.status !== "expired" && row.status !== "committed")) return "not_found";
      if (row.status === "committed") return "committed";
      const photoIds = (await tx.query(`SELECT photo_id FROM market_listing_photos WHERE listing_id = $1 ORDER BY position`, [listingId])).rows.map((r) => Number(r.photo_id));
      const club = await clubTerms(tx, Number(row.club_id));
      if (!club) return "not_found";
      const pick = (field: string, current: unknown) => (has(patch, field) ? patch[field] : current);
      const checked = checkListing(
        {
          title: pick("title", row.title),
          description: pick("description", row.description),
          priceMinor: pick("priceMinor", Number(row.price_minor)),
          category: pick("category", row.category),
          condition: pick("condition", row.condition),
          sport: pick("sport", row.sport),
          photoIds: pick("photoIds", photoIds),
        },
        club,
      );
      if (!checked.ok) return checked.errors[0];
      const city = has(patch, "city") ? town(patch.city) : ((row.city as string | null) ?? null);
      if (city === false) return "city_invalid";
      const value = checked.value;
      const before = { title: String(row.title), description: String(row.description), priceMinor: Number(row.price_minor), condition: String(row.condition), photoIds };
      const photosMoved = value.photoIds.length !== photoIds.length || value.photoIds.some((p, i) => p !== photoIds[i]);
      if (photosMoved && !(await photosUsable(tx, value.photoIds, sellerId, Number(row.club_id), listingId))) return "photo_not_found";
      const changed = termsChanged(before, {
        title: value.title,
        description: value.description,
        priceMinor: value.priceMinor,
        condition: value.condition,
        photoIds: value.photoIds,
      });
      await tx.query(
        `UPDATE market_listings SET title = $2, description = $3, search_text = $4, price_minor = $5, category = $6, condition = $7, sport = $8, city = $9,
           terms_version = $10, updated_at = now()
         WHERE id = $1`,
        [listingId, value.title, value.description, value.searchText, value.priceMinor, value.category, value.condition, value.sport, city, nextTermsVersion(Number(row.terms_version), changed)],
      );
      if (photosMoved) await writePhotos(tx, listingId, value.photoIds);
      // Buyers still waiting committed to the old terms: they are withdrawn, and told why (market_notices), in one statement.
      if (changed) {
        await tx.query(
          `WITH withdrawn AS (
             UPDATE market_commitments SET state = 'withdrawn', updated_at = now() WHERE listing_id = $1 AND state = 'requested' RETURNING buyer_id
           )
           INSERT INTO market_notices (player_id, kind, listing_id) SELECT buyer_id, 'terms_changed', $1 FROM withdrawn`,
          [listingId],
        );
      }
      return null;
    });
    if (done) return err(done);
  } catch (e) {
    if (isPhotoClash(e)) return err("photo_not_found");
    if (isCheckFailure(e)) return err("invalid");
    throw e;
  }
  return ok(await asSeller(db, listingId, sellerId));
}

/**
 * Another 30 days from now, up to three times (`renewals_used` after). An
 * active listing or an expired one (which comes back, if the seller is
 * under the cap of live listings); nothing else.
 */
export async function renewListing(db: LockDb, sellerId: number, id: unknown, { env = process.env }: Options = {}): Promise<Result<Listing, "not_found" | "renewals_used" | "too_many_active">> {
  const clubs = await sellerClubs(db, sellerId, id, env);
  if (!clubs) return err("not_found");
  const listingId = id as number;
  const done = await withPlayerLock(db, sellerId, "market.listings", async (tx) => {
    const row = await lockOwn(tx, sellerId, listingId, clubs);
    if (!row || (row.status !== "active" && row.status !== "expired")) return "not_found" as const;
    if (Number(row.renewals) >= MARKET_LIMITS.renewals) return "renewals_used" as const;
    const live = row.status === "active" && new Date(row.expires_at as string | Date).getTime() > Date.now();
    if (!live) {
      const n = Number((await tx.query(`SELECT count(*)::int AS n FROM market_listings WHERE seller_player_id = $1 AND seller_club_id IS NULL AND id <> $2 AND ${LIVE}`, [sellerId, listingId])).rows[0]?.n ?? 0);
      if (n >= MARKET_LIMITS.activePerSeller) return "too_many_active" as const;
    }
    await tx.query(`UPDATE market_listings SET status = 'active', renewals = renewals + 1, expires_at = now() + ${DAYS}, updated_at = now() WHERE id = $1`, [listingId]);
    return null;
  });
  if (done) return err(done);
  return ok(await asSeller(db, listingId, sellerId));
}

/** Ends a listing (`sold` or `removed`) and declines every buyer still waiting: one statement. */
async function end(db: Db, sellerId: number, id: unknown, to: "sold" | "removed", from: string[], env: Env): Promise<Result<null, "not_found">> {
  const clubs = await sellerClubs(db, sellerId, id, env);
  if (!clubs) return err("not_found");
  const { rows } = await db.query(
    `WITH ended AS (
       UPDATE market_listings SET status = $3, updated_at = now()
       WHERE id = $1 AND seller_player_id = $2 AND seller_club_id IS NULL AND hidden_at IS NULL AND NOT removed_by_moderation
         AND club_id = ANY($4::int[]) AND status = ANY($5::text[])
       RETURNING id
     ), declined AS (
       UPDATE market_commitments SET state = 'declined', updated_at = now() WHERE listing_id IN (SELECT id FROM ended) AND state = 'requested'
     )
     SELECT id FROM ended`,
    [id, sellerId, to, clubs, from],
  );
  return rows.length > 0 ? ok(null) : err("not_found");
}

/** The seller marks their active or committed listing sold. */
export function markSold(db: Db, sellerId: number, id: unknown, { env = process.env }: Options = {}): Promise<Result<null, "not_found">> {
  return end(db, sellerId, id, "sold", ["active", "committed"], env);
}

/** The seller takes their listing down (from any state but `removed`). */
export function removeListing(db: Db, sellerId: number, id: unknown, { env = process.env }: Options = {}): Promise<Result<null, "not_found">> {
  return end(db, sellerId, id, "removed", ["active", "committed", "expired", "sold"], env);
}

/**
 * The daily job: every active listing whose date is at or before `now`
 * becomes `expired`, and its waiting buyers are declined. A committed
 * listing (a buyer confirmed) is left to its seller. Running it again
 * changes nothing. Returns how many listings expired.
 */
export async function expireListings(db: Db, now: Date = new Date()): Promise<number> {
  const { rows } = await db.query(
    `WITH gone AS (
       UPDATE market_listings SET status = 'expired', updated_at = now() WHERE status = 'active' AND expires_at <= $1 RETURNING id
     ), declined AS (
       UPDATE market_commitments SET state = 'declined', updated_at = now() WHERE listing_id IN (SELECT id FROM gone) AND state = 'requested'
     )
     SELECT count(*)::int AS n FROM gone`,
    [now],
  );
  return Number(rows[0]?.n ?? 0);
}
