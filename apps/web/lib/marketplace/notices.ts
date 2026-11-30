// The Marketplace's in-app notices (Marketplace plan, Task 3; table
// market_notices, migration 0029).
//
// A notice is a kind and a listing id, for one person:
// - `wants_to_buy`  to the seller: someone tapped "I want to buy";
// - `confirmed`     to the buyer: the seller accepted them (the contact
//                   button is there now);
// - `answered`      to the asker: the seller answered their question;
// - `terms_changed` to a waiting buyer: the seller changed the price, title,
//                   description, condition or photos, so their commitment
//                   was withdrawn (lib/marketplace/listings.ts writes these in
//                   the same statement that withdraws them).
//
// In-app only. Nothing here sends an email or a push: it is NOT
// lib/message-notify.ts (which emails message bodies to club admins). No
// words, names or emails are stored; the listing's title is read from the
// listing when the notices are listed, and left out while a moderator has
// hidden or removed the listing, while the person and a player listing's
// seller are in a block either way, and once that seller has left the
// listing's club (as browse would no longer show it). The notice itself
// stays: it says only that something happened.
//
// Takes a small `Db`, like lib/juniors/family.ts, so tests and scripts share it.
import { notBlockedSql } from "../moderation/blocks.ts";
import { err, ok, type Result } from "../moderation/result.ts";
import type { Db } from "./members.ts";

export const NOTICE_KINDS = ["wants_to_buy", "confirmed", "answered", "terms_changed"] as const;
export type NoticeKind = (typeof NOTICE_KINDS)[number];

export type MarketNotice = { id: number; kind: NoticeKind; listingId: number; title: string | null; createdAt: string; read: boolean };

/** The most notices one read gives, newest first. */
export const NOTICES_SHOWN = 100;

const isId = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 1;

/** Writes one notice, on the caller's connection (inside its transaction when it has one). */
export async function addNotice(tx: Db, playerId: number, kind: NoticeKind, listingId: number): Promise<void> {
  await tx.query(`INSERT INTO market_notices (player_id, kind, listing_id) VALUES ($1, $2, $3)`, [playerId, kind, listingId]);
}

/**
 * A notice about a club's own listing, to each of the club's CURRENT owners
 * and admins (market_club_admins, read across clubs): the club sells, so
 * an admin who was demoted or left hears nothing more.
 */
export async function addClubNotice(tx: Db, clubId: number, kind: NoticeKind, listingId: number): Promise<void> {
  await tx.query(`INSERT INTO market_notices (player_id, kind, listing_id) SELECT a, $2, $3 FROM market_club_admins($1) a`, [clubId, kind, listingId]);
}

/** This person's notices, newest first. */
export async function listNotices(db: Db, playerId: number): Promise<MarketNotice[]> {
  if (!isId(playerId)) return [];
  const { rows } = await db.query(
    `SELECT n.id, n.kind, n.listing_id, n.created_at, n.read_at,
            CASE WHEN l.hidden_at IS NULL AND NOT l.removed_by_moderation
                   AND (l.seller_club_id IS NOT NULL OR (
                         ${notBlockedSql("$1", "l.seller_player_id")}
                     AND EXISTS (SELECT 1 FROM market_clubs_of(l.seller_player_id) mc(club_id) WHERE mc.club_id = l.club_id)))
                 THEN l.title END AS title
     FROM market_notices n JOIN market_listings l ON l.id = n.listing_id
     WHERE n.player_id = $1 ORDER BY n.created_at DESC, n.id DESC LIMIT ${NOTICES_SHOWN}`,
    [playerId],
  );
  return rows.map((r) => ({
    id: Number(r.id),
    kind: r.kind as NoticeKind,
    listingId: Number(r.listing_id),
    title: r.title === null || r.title === undefined ? null : String(r.title),
    createdAt: new Date(r.created_at as string | Date).toISOString(),
    read: r.read_at !== null && r.read_at !== undefined,
  }));
}

/** Marks one of the person's own notices read. Again changes nothing; anyone else's is `not_found`. */
export async function markNoticeRead(db: Db, playerId: number, id: unknown): Promise<Result<null, "not_found">> {
  if (!isId(playerId) || !isId(id)) return err("not_found");
  const { rows } = await db.query(`UPDATE market_notices SET read_at = coalesce(read_at, now()) WHERE id = $1 AND player_id = $2 RETURNING id`, [id, playerId]);
  return rows[0] ? ok(null) : err("not_found");
}
