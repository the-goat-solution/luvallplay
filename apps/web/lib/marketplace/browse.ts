// Browsing the Marketplace and reading one listing (Marketplace plan, Task 2).
//
// One rule for who sees a listing, in SQL (visibleSql), used by browse.
// Someone other than the seller sees a listing in browse only while:
// - it is `active`, its date hasn't passed, and no moderator has hidden it
//   (a moderator's removal makes it `removed`). Opening one listing
//   (getListing, and Task 3's deal gate, seenSql) also shows a `committed`
//   one (reserved), and a `sold` one to its confirmed buyer;
// - it was listed from one of the viewer's Marketplace clubs (marketAccess:
//   the club's row and this deployment's switch). A person's market is their
//   clubs' market;
// - its seller is a live account, not suspended from the Marketplace, and in
//   no block with the viewer either way; a player's listing also needs its
//   seller still a member of that club with the Marketplace on (read across
//   clubs through market_clubs_of);
// - it has at least one photo, and every one is approved: still the seller's
//   own listing photo, filed under the listing's club, not deleted (read
//   across clubs through market_photo_states). Checked on every read, so a
//   photo an admin hides later takes the listing out at once.
//
// The seller sees their own listings in every state but one: a moderator's
// removal (removed_by_moderation) is gone for them too, as a removed post is
// for its author. A hidden one shows as hidden, and photos waiting for a
// check show as "Waiting for a photo check" (`own.photoCheck`).
//
// What goes to a person: the listing, its seller's marketplace display name
// and public id (null for a club's listing, which shows the club's name
// instead), never an account id, a real name or an email.
//
// Takes a small `Db`, like lib/juniors/family.ts, so tests and scripts share it.
import { cleanCity, isCategory, type Category, type CommitState, type Condition, type ListingStatus } from "@luvallplay/core/marketplace";
import { foldForSearch, sqlFold } from "@luvallplay/core/text-fold";
import { err, ok, type Result } from "../moderation/result.ts";
import { notBlockedSql } from "../moderation/blocks.ts";
import { notSuspendedSql } from "../moderation/suspensions.ts";
import type { Env } from "../juniors/switch-rule.ts";
import { marketAccess, type Db } from "./members.ts";

export type { Db };

export type Cursor = { before: string; beforeId: number };

/** A listing in a list: price first, then title, then town. `club` is the "Club" badge of a club's own listing. */
export type ListingCard = {
  id: number;
  title: string;
  priceMinor: number;
  currency: string;
  city: string | null;
  sport: string;
  category: Category;
  condition: Condition;
  /** The cover: the first photo. */
  photoUrl: string | null;
  club: { name: string } | null;
  createdAt: string;
};

export type ListingPhoto = {
  /** The photo's id, for the seller of a player's listing only (market.update's photoIds keep it): never anyone else. */
  id?: number;
  position: number;
  /** Null for a photo that can't be shown (refused, hidden, deleted). */
  url: string | null;
  /** Only the seller ever sees anything but "approved". */
  state: "approved" | "waiting" | "gone";
};

/** What only the seller sees of their own listing. */
export type OwnListing = {
  status: ListingStatus;
  renewals: number;
  /** A moderator hid it: out of everyone else's sight until a moderator restores it. */
  hidden: boolean;
  /** "waiting": a photo waits for the image check or an admin ("Waiting for a photo check"); "refused": a photo can't be shown. */
  photoCheck: "approved" | "waiting" | "refused";
  /** The listing's club (its photos are uploaded for it: market.photoUpload, market.photoAdd). */
  clubId: number;
};

export type ListingDetail = ListingCard & {
  description: string;
  photos: ListingPhoto[];
  /** What a buyer commits to (Task 3): a change to the terms makes a new one. */
  termsVersion: number;
  expiresAt: string;
  /** A player's listing: who sells it. Null for a club's listing (`club` names the club). */
  seller: { publicId: string; displayName: string } | null;
  /** A player's listing: the "Luvallplay doesn't check sellers or items" notice is shown. */
  unverified: boolean;
  /** The viewer is the seller. */
  mine: boolean;
  /** Only for the seller; null for everyone else. */
  own: OwnListing | null;
  /** A buyer has been confirmed (or the item is sold to one): no one else can commit. */
  reserved: boolean;
  /** The viewer's own commitment to buy this listing, if they made one (Task 3). Null for the seller. */
  commitment: { id: number; state: CommitState; termsVersion: number } | null;
};

/**
 * What every viewer but the seller needs of a listing, whatever its status:
 * not hidden by a moderator, listed from one of the viewer's Marketplace
 * clubs, and every photo approved; for a player's listing also its seller a
 * live account, not suspended, in no block with the viewer, and a member of
 * that club. A club's listing is the club's (Task 2 after review): the
 * personal account of the admin who created it (blocked, suspended,
 * deleted, demoted, gone from the club) doesn't hide it; only the club's
 * own state (its Marketplace, a moderator) does. `$1`-style `viewer` is the
 * viewer, `clubs` the viewer's Marketplace clubs (int[]).
 *
 * `report` (for filing a report, and nothing else): a block between the two
 * hides only a listing made after it, so a blocked person can still report
 * what they saw and reporting can't tell them whether the other has listed
 * anything since.
 */
const baseSql = (viewer: string, clubs: string, { report = false }: { report?: boolean } = {}) => `l.hidden_at IS NULL
    AND l.club_id = ANY(${clubs}::int[])
    AND (l.seller_club_id IS NOT NULL OR (
          sp.deleted_at IS NULL
      AND ${notSuspendedSql("l.seller_player_id", "market")}
      AND ${
        report
          ? `NOT EXISTS (SELECT 1 FROM user_blocks rb WHERE ((rb.blocker_id = ${viewer} AND rb.blocked_id = l.seller_player_id) OR (rb.blocker_id = l.seller_player_id AND rb.blocked_id = ${viewer})) AND rb.created_at <= l.created_at)`
          : notBlockedSql(viewer, "l.seller_player_id")
      }
      AND EXISTS (SELECT 1 FROM market_clubs_of(l.seller_player_id) mc(club_id) WHERE mc.club_id = l.club_id)))
    AND (SELECT bool_and(ps.state = 'approved') FROM market_photo_states(ARRAY[l.id], ${viewer}::int) ps) IS TRUE`;

/** A listing in browse: active, its date to come, and baseSql. */
export const visibleSql = (viewer: string, clubs: string) => `l.status = 'active' AND l.expires_at > now() AND ${baseSql(viewer, clubs)}`;

/**
 * A listing one viewer (not its seller) may open (getListing, and the deal
 * gate loadVisibleListing): baseSql, and either in browse, or `committed`
 * (reserved: a buyer was confirmed; it shows as such), or `sold` to this
 * viewer (their commitment confirmed, so the two can still reach each other).
 */
export const seenSql = (viewer: string, clubs: string, options: { report?: boolean } = {}) => `${baseSql(viewer, clubs, options)}
    AND ((l.status = 'active' AND l.expires_at > now()) OR l.status = 'committed'
      OR (l.status = 'sold' AND EXISTS (SELECT 1 FROM market_commitments dc WHERE dc.listing_id = l.id AND dc.buyer_id = ${viewer} AND dc.state = 'confirmed')))`;

/** The seller's own listing: every state but a moderator's removal. A club's listing is the club's, not the person's (Admin, Task 6). */
export const ownSql = (viewer: string) => `(l.seller_player_id = ${viewer} AND l.seller_club_id IS NULL AND NOT l.removed_by_moderation)`;

export const COLUMNS = `l.id, l.club_id, l.title, l.description, l.price_minor, l.currency, l.city, l.sport, l.category, l.condition, l.status, l.renewals,
  l.terms_version, l.hidden_at, l.seller_club_id, l.seller_player_id, l.created_at, l.expires_at,
  to_char(l.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_at,
  t.name AS club_name, mm.public_id AS seller_public_id, mm.display_name AS seller_name`;
export const FROM = `FROM market_listings l
  JOIN players sp ON sp.id = l.seller_player_id
  LEFT JOIN tenants t ON t.id = l.seller_club_id
  LEFT JOIN market_members mm ON mm.player_id = l.seller_player_id AND l.seller_club_id IS NULL`;

/** A listing id: a positive whole number (bigserial, read as a safe integer). */
export const isListingId = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 1;
const iso = (v: unknown) => new Date(v as string | Date).toISOString();

type PhotoRow = { listingId: number; position: number; url: string | null; state: ListingPhoto["state"]; photoId?: number };

/**
 * The photos of these listings, read across clubs (market_photo_states), by
 * listing. The function answers only for listings this viewer may see at
 * all, and gives a waiting photo's file to the seller only; the callers'
 * own filters still apply on top.
 */
async function photoStates(db: Db, ids: number[], viewerId: number): Promise<Map<number, PhotoRow[]>> {
  const out = new Map<number, PhotoRow[]>();
  if (ids.length === 0) return out;
  const { rows } = await db.query(`SELECT listing_id, position, url, state FROM market_photo_states($1::bigint[], $2::int)`, [ids, viewerId]);
  for (const r of rows) {
    const id = Number(r.listing_id);
    const state = r.state === "approved" || r.state === "waiting" ? r.state : "gone";
    const list = out.get(id) ?? [];
    list.push({ listingId: id, position: Number(r.position), url: state === "gone" ? null : (r.url as string | null), state });
    out.set(id, list);
  }
  return out;
}

/**
 * The seller's own photos with their ids (so the app can edit the listing and
 * keep them): the rows of this player's own listing, by position. Rows of
 * anyone else's listing are never read.
 */
async function withPhotoIds(db: Db, listingId: number, sellerId: number, photos: PhotoRow[]): Promise<PhotoRow[]> {
  const { rows } = await db.query(
    `SELECT lp.position, lp.photo_id FROM market_listing_photos lp JOIN market_listings l ON l.id = lp.listing_id
     WHERE lp.listing_id = $1 AND l.seller_player_id = $2 AND l.seller_club_id IS NULL`,
    [listingId, sellerId],
  );
  const ids = new Map(rows.map((r) => [Number(r.position), Number(r.photo_id)]));
  return photos.map((p) => (ids.has(p.position) ? { ...p, photoId: ids.get(p.position) } : p));
}

function card(r: Record<string, unknown>, photos: PhotoRow[]): ListingCard {
  const cover = photos.find((p) => p.state === "approved") ?? null;
  return {
    id: Number(r.id),
    title: String(r.title),
    priceMinor: Number(r.price_minor),
    currency: String(r.currency),
    city: r.city === null || r.city === undefined ? null : String(r.city),
    sport: String(r.sport),
    category: r.category as Category,
    condition: r.condition as Condition,
    photoUrl: cover?.url ?? null,
    club: r.seller_club_id === null || r.seller_club_id === undefined ? null : { name: String(r.club_name) },
    createdAt: iso(r.created_at),
  };
}

function detail(r: Record<string, unknown>, photos: PhotoRow[], asSeller: boolean): ListingDetail {
  const commitment =
    r.commitment_id === null || r.commitment_id === undefined
      ? null
      : { id: Number(r.commitment_id), state: r.commitment_state as CommitState, termsVersion: Number(r.commitment_terms) };
  const clubListing = r.seller_club_id !== null && r.seller_club_id !== undefined;
  const shown = asSeller ? photos : photos.filter((p) => p.state === "approved");
  const check: OwnListing["photoCheck"] =
    photos.length === 0 || photos.some((p) => p.state === "gone") ? "refused" : photos.some((p) => p.state === "waiting") ? "waiting" : "approved";
  return {
    ...card(r, photos),
    description: String(r.description ?? ""),
    photos: shown.map(({ position, url, state, photoId }) => (asSeller && photoId !== undefined ? { id: photoId, position, url, state } : { position, url, state })),
    termsVersion: Number(r.terms_version),
    expiresAt: iso(r.expires_at),
    seller: clubListing || !r.seller_public_id ? null : { publicId: String(r.seller_public_id), displayName: String(r.seller_name) },
    unverified: !clubListing,
    mine: asSeller,
    own: asSeller
      ? { status: r.status as ListingStatus, renewals: Number(r.renewals), hidden: r.hidden_at !== null && r.hidden_at !== undefined, photoCheck: check, clubId: Number(r.club_id) }
      : null,
    reserved: r.status === "committed" || r.status === "sold",
    commitment: asSeller ? null : commitment,
  };
}

/**
 * One listing as its seller (`sellerId`: the player, or for a club's
 * listing the admin acting) sees it, whatever its state (for the write
 * paths in listings.ts, which have already checked that the caller may).
 * Null when there is no such listing.
 */
export async function sellerView(db: Db, id: number, sellerId: number): Promise<ListingDetail | null> {
  const { rows } = await db.query(`SELECT ${COLUMNS} ${FROM} WHERE l.id = $1`, [id]);
  if (!rows[0]) return null;
  return detail(rows[0], await withPhotoIds(db, id, sellerId, (await photoStates(db, [id], sellerId)).get(id) ?? []), true);
}

/**
 * One listing, for this viewer: someone else's while seenSql allows it
 * (in browse, reserved, or sold to them), their own in every state but a
 * moderator's removal. Anything else, a malformed id included, is
 * `not_found`, the same answer as an id nobody has. A viewer without the
 * Marketplace sees nothing.
 */
export async function getListing(db: Db, viewerId: number, id: unknown, { env = process.env }: { env?: Env } = {}): Promise<Result<ListingDetail, "not_found">> {
  if (!isListingId(id)) return err("not_found");
  const access = await marketAccess(db, viewerId, env);
  if (!access.ok) return err("not_found");
  const { rows } = await db.query(
    `SELECT ${COLUMNS}, ${ownSql("$1")} AS mine, vc.id AS commitment_id, vc.state AS commitment_state, vc.terms_version AS commitment_terms ${FROM}
     LEFT JOIN market_commitments vc ON vc.listing_id = l.id AND vc.buyer_id = $1
     WHERE l.id = $3 AND (${ownSql("$1")} OR (${seenSql("$1", "$2")}))`,
    [viewerId, access.clubIds, id],
  );
  const r = rows[0];
  if (!r) return err("not_found");
  const photos = (await photoStates(db, [id], viewerId)).get(id) ?? [];
  return ok(detail(r, r.mine === true ? await withPhotoIds(db, id, viewerId, photos) : photos, r.mine === true));
}

export type BrowseQuery = { sport?: string; category?: Category; text?: string; city?: string; before?: string; beforeId?: number };

/** The page size: 20 unless the caller says (1 to 50). */
export const BROWSE_PAGE = 20;
const MAX_WORDS = 8;
/** How much of what was typed is read (code points); the rest is ignored. */
export const SEARCH_INPUT_MAX = 100;
/** A word shorter than this is left out: the trigram index can't serve it, so it would scan every listing. */
export const SEARCH_WORD_MIN = 3;
// A cursor's time as the query hands it out: microseconds, UTC.
const CURSOR_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$/;

/** `\`, `%` and `_` stand for themselves in a LIKE pattern (ESCAPE '\'). */
const likeEscape = (word: string) => word.replace(/[\\%_]/g, (c) => `\\${c}`);

const EMPTY = { listings: [] as ListingCard[], next: null as Cursor | null };

/**
 * Active listings this viewer may see (visibleSql), newest first, a page at
 * a time. Filters: a sport, a category, a town (any case, accents or not),
 * and words: every word typed must be in the title or description (folded,
 * so "vot" finds "vợt"; `%`, `_` and `\` match only themselves). Only the
 * first SEARCH_INPUT_MAX characters are read, at most 8 words, and words
 * under SEARCH_WORD_MIN characters are left out ("size 42" searches
 * "size"); text with only short words gives an empty page. A cursor
 * is the last card's `next`. Anything that can't be read (an unknown
 * category, a town that isn't one, a broken cursor) gives an empty page.
 */
export async function browse(
  db: Db,
  viewerId: number,
  q: BrowseQuery = {},
  { env = process.env, limit = BROWSE_PAGE }: { env?: Env; limit?: number } = {},
): Promise<{ listings: ListingCard[]; next: Cursor | null }> {
  const access = await marketAccess(db, viewerId, env);
  if (!access.ok) return EMPTY;
  const size = Number.isInteger(limit) ? Math.min(Math.max(limit, 1), 50) : BROWSE_PAGE;
  const params: unknown[] = [viewerId, access.clubIds];
  const where: string[] = [];
  const add = (value: unknown) => `$${params.push(value)}`;

  if (q.sport !== undefined) {
    if (typeof q.sport !== "string") return EMPTY;
    where.push(`l.sport = ${add(q.sport)}`);
  }
  if (q.category !== undefined) {
    if (!isCategory(q.category)) return EMPTY;
    where.push(`l.category = ${add(q.category)}`);
  }
  if (q.city !== undefined) {
    const city = cleanCity(q.city);
    if (city === null) return EMPTY;
    where.push(`${sqlFold("l.city")} = ${add(foldForSearch(city))}`);
  }
  if (q.text !== undefined) {
    if (typeof q.text !== "string") return EMPTY;
    const typed = foldForSearch(Array.from(q.text).slice(0, SEARCH_INPUT_MAX).join(""));
    const all = typed.split(" ").filter(Boolean);
    const words = all.filter((w) => Array.from(w).length >= SEARCH_WORD_MIN).slice(0, MAX_WORDS);
    // Something was typed, but only short words: nothing matches (rather than every listing, or a scan).
    if (all.length > 0 && words.length === 0) return EMPTY;
    for (const word of words) where.push(`l.search_text ILIKE '%' || ${add(likeEscape(word))} || '%' ESCAPE '\\'`);
  }
  if (q.before !== undefined || q.beforeId !== undefined) {
    if (typeof q.before !== "string" || !CURSOR_TIME.test(q.before) || Number.isNaN(Date.parse(q.before)) || !isListingId(q.beforeId)) return EMPTY;
    where.push(`(l.created_at, l.id) < (${add(q.before)}::timestamptz, ${add(q.beforeId)}::bigint)`);
  }
  const { rows } = await db.query(
    `SELECT ${COLUMNS} ${FROM}
     WHERE ${visibleSql("$1", "$2")}${where.map((w) => `\n       AND ${w}`).join("")}
     ORDER BY l.created_at DESC, l.id DESC
     LIMIT ${size + 1}`,
    params,
  );
  const page = rows.slice(0, size);
  const photos = await photoStates(db, page.map((r) => Number(r.id)), viewerId);
  const listings = page.map((r) => card(r, photos.get(Number(r.id)) ?? []));
  const last = page[page.length - 1];
  const next = rows.length > size && last ? { before: String(last.cursor_at), beforeId: Number(last.id) } : null;
  return { listings, next };
}


/** The most of their own listings one read gives the seller, newest first. */
export const OWN_LISTINGS_SHOWN = 100;

/**
 * The seller's own player listings (ownSql), newest first, at most
 * OWN_LISTINGS_SHOWN, leaving out those they removed themselves: "My
 * listings". As the seller sees each (own.status, photos waiting for a
 * check). Empty for someone without the Marketplace.
 */
export async function ownListings(db: Db, sellerId: number, { env = process.env }: { env?: Env } = {}): Promise<ListingDetail[]> {
  const access = await marketAccess(db, sellerId, env);
  if (!access.ok) return [];
  const { rows } = await db.query(
    `SELECT ${COLUMNS} ${FROM}
     WHERE ${ownSql("$1")} AND l.status <> 'removed'
     ORDER BY l.created_at DESC, l.id DESC
     LIMIT ${OWN_LISTINGS_SHOWN}`,
    [sellerId],
  );
  const photos = await photoStates(db, rows.map((r) => Number(r.id)), sellerId);
  return rows.map((r) => detail(r, photos.get(Number(r.id)) ?? [], true));
}

/**
 * A club's own listings (Admin, Task 6), newest first, at most
 * OWN_LISTINGS_SHOWN, as its seller sees each (own.status, own.hidden,
 * photos waiting for a check), for `viewerId`, one of the club's owners or
 * admins (the caller has checked: lib/marketplace/club.ts). Leaves out those
 * the club removed itself and those a moderator removed.
 */
export async function clubOwnListings(db: Db, clubId: number, viewerId: number): Promise<ListingDetail[]> {
  const { rows } = await db.query(
    `SELECT ${COLUMNS} ${FROM}
     WHERE l.seller_club_id = $1 AND NOT l.removed_by_moderation AND l.status <> 'removed'
     ORDER BY l.created_at DESC, l.id DESC
     LIMIT ${OWN_LISTINGS_SHOWN}`,
    [clubId],
  );
  const photos = await photoStates(db, rows.map((r) => Number(r.id)), viewerId);
  return rows.map((r) => detail(r, photos.get(Number(r.id)) ?? [], true));
}
