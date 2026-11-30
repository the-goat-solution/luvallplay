// Committing to buy, and the seller's answer (Marketplace plan, Task 3).
//
// A buyer taps "I want to buy" (commit), having agreed that if the seller
// accepts, the two get each other's email address (the time is stored). The
// seller confirms one buyer (confirmBuyer) or declines one (declineBuyer); a
// confirmed buyer can be released by the seller (releaseBuyer) or withdraw
// (withdraw). Only then, for those two, does the contact button work
// (lib/marketplace/contact.ts).
//
// The rules:
// - One commitment per buyer per listing, ever (`already`; the table's
//   unique key is the backstop), and at most 10 open per buyer, counted
//   behind the buyer's lock (withPlayerLock). Open means requested or
//   confirmed on a listing that is still `active` or `committed`: a deal
//   whose listing was sold, removed or expired is over, whatever its
//   commitment's state, so ten finished purchases don't block an eleventh.
// - A buyer commits to a terms_version: the one they saw. A seller can only
//   confirm a buyer whose version is the listing's current one
//   (`terms_changed`); an edit of the terms withdraws every waiting buyer
//   anyway (listings.ts, with a notice).
// - Every commitment event changes the listing's status only through
//   listingAfterCommitEvent (@luvallplay/core/marketplace): confirm takes an
//   `active` listing to `committed`; a confirmed buyer withdrawing or being
//   released takes a `committed` listing back to `active`, never a `sold`
//   one.
// - Races. Every write here locks the listing's row (SELECT … FOR UPDATE)
//   first, then the commitments, in that order, as listings.ts's edits,
//   markSold, removeListing and the expiry job do (one UPDATE of the listing,
//   then its commitments). The seller's confirm, decline and release also
//   run behind the seller's "market.listings" lock, the one their edits take.
//   So of two confirms at once, the second sees the listing `committed`
//   (`taken`); a confirm that waits behind an edit of the terms sees the new
//   version (`terms_changed`); one that waits behind markSold or the expiry
//   job sees the listing gone (`taken`). The partial unique index (one
//   confirmed per listing) is the backstop.
// - Confirming re-checks, under the lock: the listing is active, its date to
//   come, not hidden or removed by a moderator; the commitment is still
//   requested, on the current terms; the buyer is a live account, not
//   suspended from the Marketplace, and in no block with the seller. Every
//   other waiting buyer is declined in the same transaction.
// - Moderation wins: the seller can't confirm, decline or release on a
//   listing a moderator hid or removed (`not_found`). A buyer can always
//   withdraw their own.
// - The wrong person, a club's listing (Admin, Task 6), and an id nobody has
//   are all `not_found`.
// - Notices (market_notices, in-app only): the seller is told someone wants
//   to buy (for a club's listing, the club's current owners and admins,
//   market_club_admins, never the admin who happened to create it); the
//   buyer that they were confirmed. Nothing is emailed.
// - Confirming also needs the buyer still a member of the listing's club
//   with the Marketplace on (market_clubs_of), as the seller must be.
//
// Takes a `LockDb` (the app's `sql`): the writes need a transaction. They
// must not be called inside another withPlayerLock.
import { listingAfterCommitEvent, type CommitEvent, type CommitState, type ListingStatus } from "@luvallplay/core/marketplace";
import { notBlockedSql } from "../moderation/blocks.ts";
import { err, ok, type Result } from "../moderation/result.ts";
import { notSuspendedSql } from "../moderation/suspensions.ts";
import type { Env } from "../juniors/switch-rule.ts";
import { withPlayerLock } from "../player-lock.ts";
import { isListingId } from "./browse.ts";
import type { LockDb } from "./listings.ts";
import { marketAccess, type Db } from "./members.ts";
import { addClubNotice, addNotice } from "./notices.ts";
import { loadVisibleListing } from "./visible.ts";

/** Open commitments (requested or confirmed, on a listing still active or committed) one buyer may hold at once. */
export const OPEN_COMMITMENTS_MAX = 10;

export type Commitment = { id: number; listingId: number; state: CommitState; termsVersion: number; createdAt: string };

/** A buyer as the seller sees them: by marketplace name and public id only. */
export type Buyer = { publicId: string; displayName: string };

/** A commitment on the seller's own listing. */
export type SellerCommitment = Commitment & { buyer: Buyer; currentTerms: boolean };

type Options = { env?: Env };

const isRowId = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 1;
const iso = (v: unknown) => new Date(v as string | Date).toISOString();
// Postgres: unique_violation, foreign_key_violation.
const UNIQUE = "23505";
const NO_ROW = "23503";

function commitment(r: Record<string, unknown>): Commitment {
  return { id: Number(r.id), listingId: Number(r.listing_id), state: r.state as CommitState, termsVersion: Number(r.terms_version), createdAt: iso(r.created_at) };
}

export type CommitError = "not_member" | "consent_required" | "not_found" | "own_listing" | "not_active" | "terms_changed" | "already" | "too_many_open";

/**
 * "I want to buy": a commitment to this listing on the terms the buyer saw
 * (`termsVersion`), with their consent to share their email with the seller
 * if the seller accepts (`consentToShareEmail`, exactly `true`). See the top
 * of the file for the rules.
 */
export async function commit(
  db: LockDb,
  buyerId: number,
  listingId: unknown,
  input: { termsVersion: unknown; consentToShareEmail: unknown },
  { env = process.env }: Options = {},
): Promise<Result<Commitment, CommitError>> {
  const access = await marketAccess(db, buyerId, env);
  if (!access.ok) return err("not_found");
  if (!access.member || !access.rulesCurrent) return err("not_member");
  if (input?.consentToShareEmail !== true) return err("consent_required");
  const listing = await loadVisibleListing(db, buyerId, listingId, { env });
  if (!listing) return err("not_found");
  if (listing.role === "seller" || listing.sellerId === buyerId) return err("own_listing");
  if (listing.commitment) return err("already");
  try {
    const made = await withPlayerLock(db, buyerId, "market.commitments", async (tx): Promise<Commitment | CommitError> => {
      // The listing as it is now, locked against an edit, a confirm, a sale or the expiry job.
      const l = (await tx.query(`SELECT status, expires_at > now() AS live, hidden_at IS NULL AS shown, terms_version FROM market_listings WHERE id = $1 FOR UPDATE`, [listing.id])).rows[0];
      if (!l || l.shown !== true) return "not_found";
      if (l.status !== "active" || l.live !== true) return "not_active";
      if (input.termsVersion !== Number(l.terms_version)) return "terms_changed";
      if ((await tx.query(`SELECT 1 FROM market_commitments WHERE listing_id = $1 AND buyer_id = $2`, [listing.id, buyerId])).rows[0]) return "already";
      const open = await tx.query(
        `SELECT count(*)::int AS n FROM market_commitments c JOIN market_listings ol ON ol.id = c.listing_id AND ol.status IN ('active', 'committed')
         WHERE c.buyer_id = $1 AND c.state IN ('requested', 'confirmed')`,
        [buyerId],
      );
      if (Number(open.rows[0]?.n ?? 0) >= OPEN_COMMITMENTS_MAX) return "too_many_open";
      const { rows } = await tx.query(
        `INSERT INTO market_commitments (listing_id, buyer_id, state, terms_version, email_share_consented_at) VALUES ($1, $2, 'requested', $3, now()) RETURNING *`,
        [listing.id, buyerId, Number(l.terms_version)],
      );
      if (listing.clubListing) await addClubNotice(tx, listing.clubId, "wants_to_buy", listing.id);
      else await addNotice(tx, listing.sellerId, "wants_to_buy", listing.id);
      return commitment(rows[0]);
    });
    return typeof made === "string" ? err(made) : ok(made);
  } catch (e) {
    const code = (e as { code?: string } | null)?.code;
    if (code === UNIQUE) return err("already");
    if (code === NO_ROW) return err("not_found");
    throw e;
  }
}

type Locked = { listing: Record<string, unknown>; commitment: Record<string, unknown> };

/**
 * Applies one commitment event in the caller's transaction: the listing's
 * new status (listingAfterCommitEvent) and the commitment's. Null when the
 * event isn't allowed from where they are.
 */
async function apply(tx: Db, { listing, commitment: c }: Locked, event: CommitEvent): Promise<boolean> {
  const from = c.state as CommitState;
  const status = listingAfterCommitEvent(listing.status as ListingStatus, from, event);
  if (status === null) return false;
  const next = { confirm: "confirmed", decline: "declined", withdraw: "withdrawn", release: "released" }[event];
  await tx.query(`UPDATE market_commitments SET state = $2, updated_at = now() WHERE id = $1`, [c.id, next]);
  if (status !== listing.status) await tx.query(`UPDATE market_listings SET status = $2, updated_at = now() WHERE id = $1`, [listing.id, status]);
  return true;
}

/**
 * The seller's own player listing behind this commitment, and the
 * commitment, both locked (listing first). Null when either isn't there for
 * the seller: someone else's, a club's, hidden or removed by a moderator, or
 * a listing outside the seller's Marketplace clubs.
 */
async function lockForSeller(tx: Db, sellerId: number, commitmentId: number, clubIds: number[]): Promise<Locked | null> {
  const found = (await tx.query(`SELECT listing_id FROM market_commitments WHERE id = $1`, [commitmentId])).rows[0];
  if (!found) return null;
  const listing = (
    await tx.query(
      `SELECT id, club_id, status, terms_version, expires_at > now() AS live FROM market_listings
       WHERE id = $1 AND seller_player_id = $2 AND seller_club_id IS NULL AND hidden_at IS NULL AND NOT removed_by_moderation AND club_id = ANY($3::int[])
       FOR UPDATE`,
      [found.listing_id, sellerId, clubIds],
    )
  ).rows[0];
  if (!listing) return null;
  const c = (await tx.query(`SELECT * FROM market_commitments WHERE id = $1 AND listing_id = $2 FOR UPDATE`, [commitmentId, listing.id])).rows[0];
  return c ? { listing, commitment: c } : null;
}

async function sellerClubs(db: Db, sellerId: number, env: Env): Promise<number[] | null> {
  const access = await marketAccess(db, sellerId, env);
  return access.ok ? access.clubIds : null;
}

/**
 * The seller accepts this buyer: one transaction, behind the listing's row
 * lock (see the top of the file). The buyer's commitment becomes
 * `confirmed`, every other waiting one `declined`, the listing `committed`.
 */
export async function confirmBuyer(db: LockDb, sellerId: number, commitmentId: unknown, { env = process.env }: Options = {}): Promise<Result<null, "not_found" | "taken" | "terms_changed">> {
  if (!isRowId(commitmentId)) return err("not_found");
  const clubs = await sellerClubs(db, sellerId, env);
  if (!clubs) return err("not_found");
  try {
    const done = await withPlayerLock(db, sellerId, "market.listings", async (tx): Promise<"not_found" | "taken" | "terms_changed" | null> => {
      const locked = await lockForSeller(tx, sellerId, commitmentId, clubs);
      if (!locked) return "not_found";
      const { listing, commitment: c } = locked;
      const buyerId = Number(c.buyer_id);
      // The buyer: a live account, not suspended, in no block with the seller, still in the listing's club.
      const buyer = await tx.query(
        `SELECT 1 FROM players b WHERE b.id = $2 AND b.deleted_at IS NULL AND ${notSuspendedSql("b.id", "market")} AND ${notBlockedSql("$1", "b.id")}
           AND EXISTS (SELECT 1 FROM market_clubs_of(b.id) mc(club_id) WHERE mc.club_id = $3)`,
        [sellerId, buyerId, Number(listing.club_id)],
      );
      if (!buyer.rows[0]) return "not_found";
      if (Number(c.terms_version) !== Number(listing.terms_version)) return "terms_changed";
      if (c.state !== "requested" || listing.status !== "active" || listing.live !== true) return "taken";
      if (!(await apply(tx, locked, "confirm"))) return "taken";
      await tx.query(`UPDATE market_commitments SET state = 'declined', updated_at = now() WHERE listing_id = $1 AND state = 'requested' AND id <> $2`, [listing.id, c.id]);
      await addNotice(tx, buyerId, "confirmed", Number(listing.id));
      return null;
    });
    return done ? err(done) : ok(null);
  } catch (e) {
    // The backstop: another transaction confirmed a buyer on this listing first.
    if ((e as { code?: string } | null)?.code === UNIQUE) return err("taken");
    throw e;
  }
}

/** The seller turns down a waiting buyer. Only a `requested` commitment on their own listing. */
export async function declineBuyer(db: LockDb, sellerId: number, commitmentId: unknown, { env = process.env }: Options = {}): Promise<Result<null, "not_found">> {
  if (!isRowId(commitmentId)) return err("not_found");
  const clubs = await sellerClubs(db, sellerId, env);
  if (!clubs) return err("not_found");
  const done = await withPlayerLock(db, sellerId, "market.listings", async (tx) => {
    const locked = await lockForSeller(tx, sellerId, commitmentId, clubs);
    return locked !== null && locked.commitment.state === "requested" && (await apply(tx, locked, "decline"));
  });
  return done ? ok(null) : err("not_found");
}

/** The seller lets go of the buyer they confirmed: the listing goes back to `active` (from `committed` only). */
export async function releaseBuyer(db: LockDb, sellerId: number, listingId: unknown, { env = process.env }: Options = {}): Promise<Result<null, "not_found">> {
  if (!isListingId(listingId)) return err("not_found");
  const clubs = await sellerClubs(db, sellerId, env);
  if (!clubs) return err("not_found");
  const done = await withPlayerLock(db, sellerId, "market.listings", async (tx) => {
    const confirmed = (await tx.query(`SELECT id FROM market_commitments WHERE listing_id = $1 AND state = 'confirmed'`, [listingId])).rows[0];
    if (!confirmed) return false;
    const locked = await lockForSeller(tx, sellerId, Number(confirmed.id), clubs);
    return locked !== null && locked.commitment.state === "confirmed" && (await apply(tx, locked, "release"));
  });
  return done ? ok(null) : err("not_found");
}

/**
 * The buyer takes back their own commitment, waiting or confirmed (a
 * confirmed one puts a `committed` listing back to `active`). Always
 * allowed for their own open commitment, whatever a moderator did to the
 * listing; anyone else's is `not_found`.
 */
export async function withdraw(db: LockDb, buyerId: number, commitmentId: unknown): Promise<Result<null, "not_found">> {
  if (!isRowId(commitmentId) || !Number.isSafeInteger(buyerId)) return err("not_found");
  const found = (await db.query(`SELECT listing_id FROM market_commitments WHERE id = $1 AND buyer_id = $2`, [commitmentId, buyerId])).rows[0];
  if (!found) return err("not_found");
  const done = await withPlayerLock(db, buyerId, "market.commitments", async (tx) => {
    const listing = (await tx.query(`SELECT id, status FROM market_listings WHERE id = $1 FOR UPDATE`, [found.listing_id])).rows[0];
    if (!listing) return false;
    const c = (await tx.query(`SELECT * FROM market_commitments WHERE id = $1 AND buyer_id = $2 AND listing_id = $3 FOR UPDATE`, [commitmentId, buyerId, listing.id])).rows[0];
    return c !== undefined && (await apply(tx, { listing, commitment: c }, "withdraw"));
  });
  return done ? ok(null) : err("not_found");
}

/**
 * The commitments on the seller's own player listing that are still open
 * (requested or confirmed), oldest first, each buyer by marketplace name
 * and public id. A buyer whose account is gone, or who is in a block with
 * the seller, isn't listed. `not_found` for anyone else's listing.
 */
export async function listCommitments(db: Db, sellerId: number, listingId: unknown, { env = process.env }: Options = {}): Promise<Result<SellerCommitment[], "not_found">> {
  const listing = await loadVisibleListing(db, sellerId, listingId, { env });
  if (!listing || listing.role !== "seller") return err("not_found");
  const { rows } = await db.query(
    `SELECT c.*, mm.public_id, mm.display_name FROM market_commitments c
     JOIN players b ON b.id = c.buyer_id AND b.deleted_at IS NULL
     JOIN market_members mm ON mm.player_id = c.buyer_id
     WHERE c.listing_id = $2 AND c.state IN ('requested', 'confirmed') AND ${notBlockedSql("$1", "c.buyer_id")}
     ORDER BY c.created_at, c.id`,
    [sellerId, listing.id],
  );
  return ok(
    rows.map((r) => ({
      ...commitment(r),
      buyer: { publicId: String(r.public_id), displayName: String(r.display_name) },
      currentTerms: Number(r.terms_version) === listing.termsVersion,
    })),
  );
}
