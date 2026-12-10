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
// - The wrong person, a club's listing (for the player functions), and an
//   id nobody has are all `not_found`.
// - A club's listing (Admin, Task 6): its buyers are confirmed, declined and
//   released by whoever is the club's owner or admin now (confirmClubBuyer,
//   declineClubBuyer, releaseClubBuyer: `forbidden` for anyone else, a
//   suspended admin, or while the club doesn't have the Marketplace), behind
//   the club's lock. The same checks as a player's, except a block between
//   the acting admin and the buyer: the listing is the club's.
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
import { clubSeller, type LockDb } from "./listings.ts";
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
  // A confirmed buyer let go, or gone, after the item was marked sold: the sale's trade ends with them, unless it is
  // complete already (trades.ts). Then nobody is asked to confirm or rate anything.
  if (from === "confirmed" && (event === "withdraw" || event === "release")) {
    await tx.query(
      `UPDATE market_trades SET status = 'cancelled', updated_at = now()
       WHERE listing_id = $1 AND buyer_id = $2 AND (status = 'disputed' OR (status = 'awaiting_buyer' AND confirm_by > now()))`,
      [listing.id, c.buyer_id],
    );
  }
  return true;
}

/**
 * Who answers buyers: a player on their own player listing (from one of
 * their Marketplace clubs), or one of a club's owners and admins on the
 * club's own listing (already checked with clubSeller, listings.ts).
 */
type Side = { kind: "player"; sellerId: number; clubIds: number[] } | { kind: "club"; actorId: number; clubId: number };

/** The lock the side's writes take, the one their edits take: the seller's, or the club's. */
const lockOf = (s: Side): [number, string] => (s.kind === "player" ? [s.sellerId, "market.listings"] : [s.clubId, "market.club-listings"]);

/**
 * The side's listing behind this commitment, and the commitment, both
 * locked (listing first). Null when either isn't there for them: someone
 * else's (or, for a player, a club's), hidden or removed by a moderator, or
 * a player listing outside the seller's Marketplace clubs.
 */
async function lockForSide(tx: Db, side: Side, commitmentId: number): Promise<Locked | null> {
  const found = (await tx.query(`SELECT listing_id FROM market_commitments WHERE id = $1`, [commitmentId])).rows[0];
  if (!found) return null;
  const listing = (
    side.kind === "player"
      ? await tx.query(
          `SELECT id, club_id, status, terms_version, expires_at > now() AS live FROM market_listings
           WHERE id = $1 AND seller_player_id = $2 AND seller_club_id IS NULL AND hidden_at IS NULL AND NOT removed_by_moderation AND club_id = ANY($3::int[])
           FOR UPDATE`,
          [found.listing_id, side.sellerId, side.clubIds],
        )
      : await tx.query(
          `SELECT id, club_id, status, terms_version, expires_at > now() AS live FROM market_listings
           WHERE id = $1 AND seller_club_id = $2 AND hidden_at IS NULL AND NOT removed_by_moderation
           FOR UPDATE`,
          [found.listing_id, side.clubId],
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

/** The side for a player seller, or null for `not_found`. */
async function playerSide(db: Db, sellerId: number, env: Env): Promise<Side | null> {
  const clubs = await sellerClubs(db, sellerId, env);
  return clubs ? { kind: "player", sellerId, clubIds: clubs } : null;
}

/** The side for one of a club's owners and admins now, or null for `forbidden`. */
async function clubSide(db: Db, actorId: number, clubId: number, env: Env): Promise<Side | null> {
  return (await clubSeller(db, actorId, clubId, env)) ? { kind: "club", actorId, clubId } : null;
}

type ConfirmError = "not_found" | "taken" | "terms_changed";

/** What confirm and decline answer: the commitment's own listing (the Admin page audits it, not a form's id). */
export type Decided = { listingId: number };

async function confirmFor(db: LockDb, side: Side, commitmentId: number): Promise<Result<Decided, ConfirmError>> {
  const [lockId, scope] = lockOf(side);
  try {
    const done = await withPlayerLock(db, lockId, scope, async (tx): Promise<ConfirmError | Decided> => {
      const locked = await lockForSide(tx, side, commitmentId);
      if (!locked) return "not_found";
      const { listing, commitment: c } = locked;
      const buyerId = Number(c.buyer_id);
      // The buyer: a live account, not suspended, still in the listing's club, and (a player's listing) in no block
      // with the seller. A club's listing is the club's: an admin's own blocks don't come into it.
      const buyer = await tx.query(
        `SELECT 1 FROM players b WHERE b.id = $2 AND b.deleted_at IS NULL AND ${notSuspendedSql("b.id", "market")}
           AND ${side.kind === "player" ? notBlockedSql("$1", "b.id") : "$1::int IS NOT NULL"}
           AND EXISTS (SELECT 1 FROM market_clubs_of(b.id) mc(club_id) WHERE mc.club_id = $3)`,
        [side.kind === "player" ? side.sellerId : side.actorId, buyerId, Number(listing.club_id)],
      );
      if (!buyer.rows[0]) return "not_found";
      if (Number(c.terms_version) !== Number(listing.terms_version)) return "terms_changed";
      if (c.state !== "requested" || listing.status !== "active" || listing.live !== true) return "taken";
      if (!(await apply(tx, locked, "confirm"))) return "taken";
      await tx.query(`UPDATE market_commitments SET state = 'declined', updated_at = now() WHERE listing_id = $1 AND state = 'requested' AND id <> $2`, [listing.id, c.id]);
      await addNotice(tx, buyerId, "confirmed", Number(listing.id));
      return { listingId: Number(listing.id) };
    });
    return typeof done === "string" ? err(done) : ok(done);
  } catch (e) {
    // The backstop: another transaction confirmed a buyer on this listing first.
    if ((e as { code?: string } | null)?.code === UNIQUE) return err("taken");
    throw e;
  }
}

/**
 * The seller accepts this buyer: one transaction, behind the listing's row
 * lock (see the top of the file). The buyer's commitment becomes
 * `confirmed`, every other waiting one `declined`, the listing `committed`.
 */
export async function confirmBuyer(db: LockDb, sellerId: number, commitmentId: unknown, { env = process.env }: Options = {}): Promise<Result<null, ConfirmError>> {
  if (!isRowId(commitmentId)) return err("not_found");
  const side = await playerSide(db, sellerId, env);
  if (!side) return err("not_found");
  const done = await confirmFor(db, side, commitmentId);
  return done.ok ? ok(null) : done;
}

/** confirmBuyer, for a club's own listing, by one of its owners or admins now (`forbidden` for anyone else). */
export async function confirmClubBuyer(db: LockDb, actorId: number, clubId: number, commitmentId: unknown, { env = process.env }: Options = {}): Promise<Result<Decided, ConfirmError | "forbidden">> {
  const side = await clubSide(db, actorId, clubId, env);
  if (!side) return err("forbidden");
  return isRowId(commitmentId) ? confirmFor(db, side, commitmentId) : err("not_found");
}

async function declineFor(db: LockDb, side: Side, commitmentId: number): Promise<Result<Decided, "not_found">> {
  const [lockId, scope] = lockOf(side);
  const done = await withPlayerLock(db, lockId, scope, async (tx): Promise<Decided | null> => {
    const locked = await lockForSide(tx, side, commitmentId);
    const declined = locked !== null && locked.commitment.state === "requested" && (await apply(tx, locked, "decline"));
    return declined ? { listingId: Number(locked.listing.id) } : null;
  });
  return done ? ok(done) : err("not_found");
}

/** The seller turns down a waiting buyer. Only a `requested` commitment on their own listing. */
export async function declineBuyer(db: LockDb, sellerId: number, commitmentId: unknown, { env = process.env }: Options = {}): Promise<Result<null, "not_found">> {
  if (!isRowId(commitmentId)) return err("not_found");
  const side = await playerSide(db, sellerId, env);
  if (!side) return err("not_found");
  const done = await declineFor(db, side, commitmentId);
  return done.ok ? ok(null) : done;
}

/** declineBuyer, for a club's own listing, by one of its owners or admins now. */
export async function declineClubBuyer(db: LockDb, actorId: number, clubId: number, commitmentId: unknown, { env = process.env }: Options = {}): Promise<Result<Decided, "forbidden" | "not_found">> {
  const side = await clubSide(db, actorId, clubId, env);
  if (!side) return err("forbidden");
  return isRowId(commitmentId) ? declineFor(db, side, commitmentId) : err("not_found");
}

async function releaseFor(db: LockDb, side: Side, listingId: number): Promise<Result<null, "not_found">> {
  const [lockId, scope] = lockOf(side);
  const done = await withPlayerLock(db, lockId, scope, async (tx) => {
    const confirmed = (await tx.query(`SELECT id FROM market_commitments WHERE listing_id = $1 AND state = 'confirmed'`, [listingId])).rows[0];
    if (!confirmed) return false;
    const locked = await lockForSide(tx, side, Number(confirmed.id));
    return locked !== null && locked.commitment.state === "confirmed" && (await apply(tx, locked, "release"));
  });
  return done ? ok(null) : err("not_found");
}

/** The seller lets go of the buyer they confirmed: the listing goes back to `active` (from `committed` only). */
export async function releaseBuyer(db: LockDb, sellerId: number, listingId: unknown, { env = process.env }: Options = {}): Promise<Result<null, "not_found">> {
  if (!isListingId(listingId)) return err("not_found");
  const side = await playerSide(db, sellerId, env);
  return side ? releaseFor(db, side, listingId) : err("not_found");
}

/** releaseBuyer, for a club's own listing, by one of its owners or admins now. */
export async function releaseClubBuyer(db: LockDb, actorId: number, clubId: number, listingId: unknown, { env = process.env }: Options = {}): Promise<Result<null, "forbidden" | "not_found">> {
  const side = await clubSide(db, actorId, clubId, env);
  if (!side) return err("forbidden");
  return isListingId(listingId) ? releaseFor(db, side, listingId) : err("not_found");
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
