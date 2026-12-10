// "My listings" (Marketplace plan, Task 4, `market.mine`): the seller's own
// player listings, each with the buyers still waiting or confirmed on it and
// how many visible questions wait for an answer.
//
// Built from the rules the rest already has: ownListings (browse.ts: the
// seller's own, every state but a moderator's removal or their own removal)
// and listCommitments (commitments.ts: open commitments, each buyer by
// marketplace name and public id, nobody deleted or in a block with the
// seller). Commitments are only asked for a listing that can still have a
// deal (`active` or `committed`), at most the 20 live listings the cap
// allows, so the work stays small. Nothing here carries an account id, a
// real name or an email.
import type { Env } from "../juniors/switch-rule.ts";
import { notBlockedSql } from "../moderation/blocks.ts";
import { ownListings, type ListingDetail } from "./browse.ts";
import { listCommitments, type SellerCommitment } from "./commitments.ts";
import type { Db } from "./members.ts";
import { tradesOfListings, type Trade } from "./trades.ts";

export type MyListing = ListingDetail & {
  commitments: SellerCommitment[];
  unanswered: number;
  /** A sold listing's trade with the buyer the seller had confirmed (trades.ts); null when there is none. */
  trade: Trade | null;
};

export async function myListings(db: Db, sellerId: number, { env = process.env }: { env?: Env } = {}): Promise<MyListing[]> {
  const listings = await ownListings(db, sellerId, { env });
  if (listings.length === 0) return [];
  const ids = listings.map((l) => l.id);
  // Questions the seller can see and hasn't answered: visible, from someone in no block with them.
  const { rows } = await db.query(
    `SELECT q.listing_id, count(*)::int AS n FROM market_questions q
     WHERE q.listing_id = ANY($2::bigint[]) AND q.state = 'visible' AND q.answer IS NULL AND ${notBlockedSql("$1", "q.asker_id")}
     GROUP BY q.listing_id`,
    [sellerId, ids],
  );
  const unanswered = new Map(rows.map((r) => [Number(r.listing_id), Number(r.n)]));
  const trades = await tradesOfListings(db, sellerId, listings.filter((l) => l.own?.status === "sold").map((l) => l.id));
  const out: MyListing[] = [];
  for (const listing of listings) {
    const live = listing.own?.status === "active" || listing.own?.status === "committed";
    const commitments = live && !listing.own?.hidden ? await listCommitments(db, sellerId, listing.id, { env }) : null;
    out.push({ ...listing, commitments: commitments?.ok ? commitments.value : [], unanswered: unanswered.get(listing.id) ?? 0, trade: trades.get(listing.id) ?? null });
  }
  return out;
}
