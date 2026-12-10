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
// - Delivery options (0069): how the item gets to its buyer, any of delivery,
//   pick-up and a public meet-up, at least one. A request that doesn't send
//   them (an app from before the choice) lists with pick-up and meet-up.
// - Marking a listing sold while a buyer is confirmed (`committed`) opens a
//   TRADE with that buyer, in the same statement (market_trades, 0069): what
//   the two later rate each other on (lib/marketplace/trades.ts). Sold with
//   no confirmed buyer, and a club's own listing, open none.
// - Terms can't change under a buyer. A change to the title, description,
//   price, condition or photos (their order too), or taking a delivery
//   option away, makes a new terms_version
//   and withdraws every buyer still waiting (`requested`), with a notice
//   to each (lib/marketplace/notices.ts). While a buyer is
//   confirmed (the listing `committed`) nothing can be edited: `committed`
//   until the seller releases them (Task 3).
// - Moderation wins over the seller: a listing a moderator hid or removed
//   can't be edited, renewed, sold or removed by its seller (`not_found`).
// - Every by-id call answers someone else's listing, a club's listing, an id
//   nobody has and a malformed id alike: `not_found`.
// - A club's own listing is the club's (Task 2 after review; Admin, Task 6):
//   its edits, renewals, sale and removal (updateClubListing,
//   renewClubListing, markClubListingSold, removeClubListing) are for
//   whoever is the club's owner or admin NOW (club_roles), not suspended
//   from the Marketplace, while the club has the Marketplace (`forbidden`
//   otherwise), never by who listed it. Another club's listing, or a
//   player's, is `not_found`. The same rules as a player's listing
//   otherwise, behind the club's lock (the cap's). Its photos are the
//   rows of whoever holds the listing (seller_player_id): an admin's new
//   photo joins them (its row moves to that account), as market_photo_states
//   reads a listing's photos from that account only.
// - A club's listing needs the club's contact address (terms.contact_email):
//   its buyer is given it (lib/marketplace/contact.ts). None: `no_contact`.
//
// The write paths need a database that can give a connection (the lock's
// transaction): `LockDb`, the app's `sql`. They must not be called inside
// another withPlayerLock.
import {
  MARKET_LIMITS,
  TRADE_LIMITS,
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
import { notSuspendedSql } from "../moderation/suspensions.ts";
import { withPlayerLock, type LockPool } from "../player-lock.ts";
import { marketAccess, type Db } from "./members.ts";
import { isListingId, sellerView, type ListingDetail } from "./browse.ts";
import { clubContactOf } from "./club-contact.ts";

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
export const LISTING_PATCH_FIELDS = ["title", "description", "priceMinor", "category", "condition", "sport", "city", "photoIds", "deliveryOptions"] as const;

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
async function photosUsable(tx: Db, photoIds: number[], ownerIds: number[], clubId: number, listingId: number | null): Promise<boolean> {
  if (photoIds.length === 0 || !photoIds.every(isId)) return false;
  const { rows } = await tx.query(
    `SELECT count(*)::int AS n FROM player_photos ph
     WHERE ph.id = ANY($1::int[]) AND ph.player_id = ANY($2::int[]) AND ph.tenant_id = $3 AND ph.purpose = 'market'
       AND ph.deleted_at IS NULL AND ph.status IN ('approved', 'needs_review')
       AND NOT EXISTS (SELECT 1 FROM market_listing_photos lp WHERE lp.photo_id = ph.id AND lp.listing_id IS DISTINCT FROM $4::bigint)`,
    [photoIds, ownerIds, clubId, listingId],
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
      if (!(await photosUsable(tx, value.photoIds, [ownerId], clubId, null))) return "photo_not_found" as const;
      const { rows } = await tx.query(
        `INSERT INTO market_listings (seller_player_id, club_id, seller_club_id, sport, category, condition, title, description, search_text, price_minor, currency, city, delivery_options, expires_at)
         VALUES ($1, $2, CASE WHEN $3 THEN $2::int END, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::text[], now() + ${DAYS}) RETURNING id`,
        [ownerId, clubId, clubListing, value.sport, value.category, value.condition, value.title, value.description, value.searchText, value.priceMinor, value.currency, city, value.deliveryOptions],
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
  input: ListingInput & { clubId: unknown; photoIds: unknown; city?: unknown; deliveryOptions?: unknown },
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
export async function clubAdmin(db: Db, playerId: number, clubId: number): Promise<boolean> {
  const { rows } = await db.query(
    `SELECT r.role FROM club_roles r JOIN players p ON p.id = r.player_id AND p.deleted_at IS NULL WHERE r.player_id = $1 AND r.tenant_id = $2`,
    [playerId, clubId],
  );
  const role = rows[0]?.role;
  return isClubRole(role) && isClubAdmin({ role, platformAdmin: false });
}

/** Whether the club has the Marketplace on: its own row, an active club, and this deployment's switch. */
export async function clubHasMarket(db: Db, clubId: number, env: Env): Promise<boolean> {
  if (!pilotModuleOn("marketplace", clubId, env)) return false;
  const { rows } = await db.query(
    `SELECT 1 FROM tenant_modules m JOIN tenants t ON t.id = m.tenant_id AND t.status = 'active' WHERE m.tenant_id = $1 AND m.module_id = 'marketplace' AND m.enabled`,
    [clubId],
  );
  return rows.length > 0;
}

/**
 * Whether the club has a contact address a club listing can give its buyers (what createClubListing requires; the
 * Admin page asks the same): its own, or the built-in club's built-in one (lib/marketplace/club-contact.ts).
 */
export async function clubHasContact(db: Db, clubId: number): Promise<boolean> {
  if (!isId(clubId)) return false;
  return clubContactOf((await db.query(`SELECT slug, terms FROM tenants WHERE id = $1`, [clubId])).rows[0]) !== null;
}

/**
 * Whether this person may act for this club's own listings now: an owner or
 * admin of the club (club_roles, a live account), not suspended from the
 * Marketplace, and the club has the Marketplace. Checked on every write.
 */
export async function clubSeller(db: Db, actorId: number, clubId: number, env: Env = process.env): Promise<boolean> {
  if (!isId(actorId) || !isId(clubId)) return false;
  if (!(await clubAdmin(db, actorId, clubId)) || !(await clubHasMarket(db, clubId, env))) return false;
  const { rows } = await db.query(`SELECT 1 FROM players p WHERE p.id = $1 AND ${notSuspendedSql("p.id", "market")}`, [actorId]);
  return rows.length > 0;
}

/**
 * A club's own listing (the "Club" badge), made by one of the club's owners
 * or admins: `forbidden` for anyone else, a suspended admin, another club,
 * and while the club doesn't have the Marketplace; `no_contact` until the
 * club has a contact address. The photos are the person's own, filed under
 * the club. The cap of 20 is the club's.
 */
export async function createClubListing(
  db: LockDb,
  actorId: number,
  clubId: number,
  input: ListingInput & { photoIds: unknown; city?: unknown },
  { env = process.env }: Options = {},
): Promise<Result<Listing, ListingError | "forbidden" | "no_contact" | "city_invalid" | "too_many_active" | "photo_not_found" | "invalid">> {
  if (!(await clubSeller(db, actorId, clubId, env))) return err("forbidden");
  if (!(await clubHasContact(db, clubId))) return err("no_contact");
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
 * Who acts on a listing: a player on their own player listing (from one of
 * their Marketplace clubs), or one of a club's owners and admins on the
 * club's own listing (already checked with clubSeller).
 */
type Holder = { kind: "player"; sellerId: number; clubIds: number[] } | { kind: "club"; actorId: number; clubId: number };

/** The lock each holder's writes take: the player's edits' lock, or the club's (the cap's). */
const lockOf = (h: Holder): [number, string] => (h.kind === "player" ? [h.sellerId, "market.listings"] : [h.clubId, "market.club-listings"]);
/** Whose view of the listing is answered (a club's: the admin acting, one of market_club_admins). */
const viewerOf = (h: Holder): number => (h.kind === "player" ? h.sellerId : h.actorId);

/**
 * The holder's listing, locked for this transaction, while they may still
 * act on it: not hidden or removed by a moderator; for a player, their own
 * player listing from one of their Marketplace clubs; for a club, its own.
 * Null otherwise.
 */
async function lockHeld(tx: Db, h: Holder, id: number): Promise<Row | null> {
  const { rows } =
    h.kind === "player"
      ? await tx.query(
          `SELECT * FROM market_listings
           WHERE id = $1 AND seller_player_id = $2 AND seller_club_id IS NULL AND hidden_at IS NULL AND NOT removed_by_moderation AND club_id = ANY($3::int[])
           FOR UPDATE`,
          [id, h.sellerId, h.clubIds],
        )
      : await tx.query(`SELECT * FROM market_listings WHERE id = $1 AND seller_club_id = $2 AND hidden_at IS NULL AND NOT removed_by_moderation FOR UPDATE`, [id, h.clubId]);
  return rows[0] ?? null;
}

/** The SQL condition, on `market_listings`, that it is the holder's (params from $2: the player and their clubs, or the club). */
const heldSql = (h: Holder) =>
  h.kind === "player" ? `seller_player_id = $2 AND seller_club_id IS NULL AND club_id = ANY($4::int[])` : `seller_club_id = $2 AND $4::int[] IS NULL`;

/** The seller may act (access, a well-formed id): the clubs to look in, or null for `not_found`. */
async function sellerClubs(db: Db, sellerId: number, id: unknown, env: Env): Promise<number[] | null> {
  if (!isListingId(id)) return null;
  const access = await marketAccess(db, sellerId, env);
  return access.ok ? access.clubIds : null;
}

export type UpdateError = ListingError | "invalid" | "not_found" | "committed" | "city_invalid" | "photo_not_found";

/** Whether a patch names only LISTING_PATCH_FIELDS. */
function patchShape(patch: unknown): patch is Record<string, unknown> {
  if (patch === null || typeof patch !== "object" || Array.isArray(patch)) return false;
  return Object.keys(patch).every((k) => (LISTING_PATCH_FIELDS as readonly string[]).includes(k));
}

/** The edit itself, for either holder (see updateListing). */
async function edit(db: LockDb, h: Holder, listingId: number, patch: Record<string, unknown>): Promise<Result<Listing, UpdateError>> {
  const [lockId, scope] = lockOf(h);
  try {
    const done = await withPlayerLock(db, lockId, scope, async (tx): Promise<UpdateError | null> => {
      const row = await lockHeld(tx, h, listingId);
      if (!row || (row.status !== "active" && row.status !== "expired" && row.status !== "committed")) return "not_found";
      if (row.status === "committed") return "committed";
      const photoIds = (await tx.query(`SELECT photo_id FROM market_listing_photos WHERE listing_id = $1 ORDER BY position`, [listingId])).rows.map((r) => Number(r.photo_id));
      const club = await clubTerms(tx, Number(row.club_id));
      if (!club) return "not_found";
      const deliveryWas = Array.isArray(row.delivery_options) ? row.delivery_options.map(String) : [];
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
          deliveryOptions: pick("deliveryOptions", deliveryWas),
        },
        club,
      );
      if (!checked.ok) return checked.errors[0];
      const city = has(patch, "city") ? town(patch.city) : ((row.city as string | null) ?? null);
      if (city === false) return "city_invalid";
      const value = checked.value;
      const before = { title: String(row.title), description: String(row.description), priceMinor: Number(row.price_minor), condition: String(row.condition), photoIds, deliveryOptions: deliveryWas };
      const photosMoved = value.photoIds.length !== photoIds.length || value.photoIds.some((p, i) => p !== photoIds[i]);
      // The listing's photos are its holder's rows. A club's admin may keep those already on it and bring their
      // own, which then join them; never the holder's other photos (the holder's spare ones are the holder's to use).
      const holderId = Number(row.seller_player_id);
      const joining = h.kind === "club" && h.actorId !== holderId;
      if (photosMoved) {
        const kept = value.photoIds.filter((p) => photoIds.includes(p));
        const added = value.photoIds.filter((p) => !photoIds.includes(p));
        const clubId = Number(row.club_id);
        const usable =
          (kept.length === 0 || (await photosUsable(tx, kept, [holderId], clubId, listingId))) &&
          (added.length === 0 || (await photosUsable(tx, added, [joining ? h.actorId : holderId], clubId, listingId)));
        if (!usable) return "photo_not_found";
      }
      const changed = termsChanged(before, {
        title: value.title,
        description: value.description,
        priceMinor: value.priceMinor,
        condition: value.condition,
        photoIds: value.photoIds,
        deliveryOptions: value.deliveryOptions,
      });
      await tx.query(
        `UPDATE market_listings SET title = $2, description = $3, search_text = $4, price_minor = $5, category = $6, condition = $7, sport = $8, city = $9,
           terms_version = $10, delivery_options = $11::text[], updated_at = now(),
           -- When the terms last changed: after a moderator's restore, the reporters they overruled count again (visible.ts).
           terms_changed_at = CASE WHEN $10 <> terms_version THEN now() ELSE terms_changed_at END
         WHERE id = $1`,
        [listingId, value.title, value.description, value.searchText, value.priceMinor, value.category, value.condition, value.sport, city, nextTermsVersion(Number(row.terms_version), changed), value.deliveryOptions],
      );
      if (photosMoved) {
        if (joining) await tx.query(`UPDATE player_photos SET player_id = $1 WHERE id = ANY($2::int[]) AND player_id <> $1`, [holderId, value.photoIds]);
        await writePhotos(tx, listingId, value.photoIds);
      }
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
  return ok(await asSeller(db, listingId, viewerOf(h)));
}

/**
 * Changes the seller's own listing. The patch may hold only
 * LISTING_PATCH_FIELDS (anything else, a status or a club included, is
 * `invalid` and nothing changes). The result is checked as a new listing
 * is. A change to the terms makes a new terms_version and withdraws every
 * waiting buyer; while a buyer is confirmed, nothing changes (`committed`).
 * An active or expired listing can be edited; a sold or removed one can't.
 */
export async function updateListing(db: LockDb, sellerId: number, id: unknown, patch: Record<string, unknown>, { env = process.env }: Options = {}): Promise<Result<Listing, UpdateError>> {
  if (!patchShape(patch)) return err("invalid");
  const clubs = await sellerClubs(db, sellerId, id, env);
  if (!clubs) return err("not_found");
  return edit(db, { kind: "player", sellerId, clubIds: clubs }, id as number, patch);
}

/** updateListing, for a club's own listing, by one of its owners or admins now (`forbidden` for anyone else). */
export async function updateClubListing(
  db: LockDb,
  actorId: number,
  clubId: number,
  id: unknown,
  patch: Record<string, unknown>,
  { env = process.env }: Options = {},
): Promise<Result<Listing, UpdateError | "forbidden">> {
  if (!(await clubSeller(db, actorId, clubId, env))) return err("forbidden");
  if (!patchShape(patch)) return err("invalid");
  if (!isListingId(id)) return err("not_found");
  return edit(db, { kind: "club", actorId, clubId }, id, patch);
}

/** The renewal itself, for either holder (see renewListing). */
async function renew(db: LockDb, h: Holder, listingId: number): Promise<Result<Listing, "not_found" | "renewals_used" | "too_many_active">> {
  const [lockId, scope] = lockOf(h);
  const done = await withPlayerLock(db, lockId, scope, async (tx) => {
    const row = await lockHeld(tx, h, listingId);
    if (!row || (row.status !== "active" && row.status !== "expired")) return "not_found" as const;
    if (Number(row.renewals) >= MARKET_LIMITS.renewals) return "renewals_used" as const;
    const live = row.status === "active" && new Date(row.expires_at as string | Date).getTime() > Date.now();
    if (!live) {
      const others =
        h.kind === "player"
          ? `SELECT count(*)::int AS n FROM market_listings WHERE seller_player_id = $1 AND seller_club_id IS NULL AND id <> $2 AND ${LIVE}`
          : `SELECT count(*)::int AS n FROM market_listings WHERE seller_club_id = $1 AND id <> $2 AND ${LIVE}`;
      const n = Number((await tx.query(others, [lockId, listingId])).rows[0]?.n ?? 0);
      if (n >= MARKET_LIMITS.activePerSeller) return "too_many_active" as const;
    }
    await tx.query(`UPDATE market_listings SET status = 'active', renewals = renewals + 1, expires_at = now() + ${DAYS}, updated_at = now() WHERE id = $1`, [listingId]);
    return null;
  });
  if (done) return err(done);
  return ok(await asSeller(db, listingId, viewerOf(h)));
}

/**
 * Another 30 days from now, up to three times (`renewals_used` after). An
 * active listing or an expired one (which comes back, if the seller is
 * under the cap of live listings); nothing else.
 */
export async function renewListing(db: LockDb, sellerId: number, id: unknown, { env = process.env }: Options = {}): Promise<Result<Listing, "not_found" | "renewals_used" | "too_many_active">> {
  const clubs = await sellerClubs(db, sellerId, id, env);
  if (!clubs) return err("not_found");
  return renew(db, { kind: "player", sellerId, clubIds: clubs }, id as number);
}

/** renewListing, for a club's own listing, by one of its owners or admins now. The cap is the club's. */
export async function renewClubListing(
  db: LockDb,
  actorId: number,
  clubId: number,
  id: unknown,
  { env = process.env }: Options = {},
): Promise<Result<Listing, "forbidden" | "not_found" | "renewals_used" | "too_many_active">> {
  if (!(await clubSeller(db, actorId, clubId, env))) return err("forbidden");
  if (!isListingId(id)) return err("not_found");
  return renew(db, { kind: "club", actorId, clubId }, id);
}

/**
 * Ends a listing (`sold` or `removed`) and declines every buyer still
 * waiting: one statement. Sold while a buyer is confirmed, a player's listing
 * also opens its trade with that buyer (market_trades; one per listing, ever),
 * to be confirmed by the buyer within TRADE_LIMITS.confirmDays.
 */
async function end(db: Db, h: Holder, id: number, to: "sold" | "removed", from: string[]): Promise<Result<null, "not_found">> {
  const { rows } = await db.query(
    `WITH ended AS (
       UPDATE market_listings SET status = $3, updated_at = now()
       WHERE id = $1 AND ${heldSql(h)} AND hidden_at IS NULL AND NOT removed_by_moderation AND status = ANY($5::text[])
       RETURNING id, seller_player_id, seller_club_id, club_id
     ), declined AS (
       UPDATE market_commitments SET state = 'declined', updated_at = now() WHERE listing_id IN (SELECT id FROM ended) AND state = 'requested'
     ), trade AS (
       INSERT INTO market_trades (listing_id, seller_id, buyer_id, club_id, confirm_by)
       SELECT e.id, e.seller_player_id, c.buyer_id, e.club_id, now() + make_interval(days => ${TRADE_LIMITS.confirmDays})
       FROM ended e JOIN market_commitments c ON c.listing_id = e.id AND c.state = 'confirmed'
       WHERE $3 = 'sold' AND e.seller_club_id IS NULL AND c.buyer_id <> e.seller_player_id
       ON CONFLICT (listing_id) DO NOTHING
     )
     SELECT id FROM ended`,
    [id, h.kind === "player" ? h.sellerId : h.clubId, to, h.kind === "player" ? h.clubIds : null, from],
  );
  return rows.length > 0 ? ok(null) : err("not_found");
}

const SOLD_FROM = ["active", "committed"];
const REMOVED_FROM = ["active", "committed", "expired", "sold"];

async function endOwn(db: Db, sellerId: number, id: unknown, to: "sold" | "removed", env: Env): Promise<Result<null, "not_found">> {
  const clubs = await sellerClubs(db, sellerId, id, env);
  if (!clubs) return err("not_found");
  return end(db, { kind: "player", sellerId, clubIds: clubs }, id as number, to, to === "sold" ? SOLD_FROM : REMOVED_FROM);
}

async function endClubs(db: Db, actorId: number, clubId: number, id: unknown, to: "sold" | "removed", env: Env): Promise<Result<null, "forbidden" | "not_found">> {
  if (!(await clubSeller(db, actorId, clubId, env))) return err("forbidden");
  if (!isListingId(id)) return err("not_found");
  return end(db, { kind: "club", actorId, clubId }, id, to, to === "sold" ? SOLD_FROM : REMOVED_FROM);
}

/** The seller marks their active or committed listing sold. */
export function markSold(db: Db, sellerId: number, id: unknown, { env = process.env }: Options = {}): Promise<Result<null, "not_found">> {
  return endOwn(db, sellerId, id, "sold", env);
}

/** The seller takes their listing down (from any state but `removed`). */
export function removeListing(db: Db, sellerId: number, id: unknown, { env = process.env }: Options = {}): Promise<Result<null, "not_found">> {
  return endOwn(db, sellerId, id, "removed", env);
}

/** markSold, for a club's own listing, by one of its owners or admins now. */
export function markClubListingSold(db: Db, actorId: number, clubId: number, id: unknown, { env = process.env }: Options = {}): Promise<Result<null, "forbidden" | "not_found">> {
  return endClubs(db, actorId, clubId, id, "sold", env);
}

/** removeListing, for a club's own listing, by one of its owners or admins now. */
export function removeClubListing(db: Db, actorId: number, clubId: number, id: unknown, { env = process.env }: Options = {}): Promise<Result<null, "forbidden" | "not_found">> {
  return endClubs(db, actorId, clubId, id, "removed", env);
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
