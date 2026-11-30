// The contact button (Marketplace plan, Task 3): once a seller has confirmed
// a buyer, those two, and nobody else, can get each other's login email.
//
// - Only the seller of a player listing and the buyer the seller confirmed.
//   Anyone else (a third person, a declined or withdrawn buyer, someone in a
//   block with the other, a suspended or deleted account on either side)
//   gets `not_found`, the same as an id nobody has, and nothing is logged.
// - The listing must be one the viewer can open (loadVisibleListing) and
//   `committed` or `sold`, and no moderator may have hidden or removed it:
//   moderation wins over the deal.
// - The answer is `{ email, subject, name }` as data, never a link: the app
//   builds the `mailto:` with contactMailto (@luvallplay/core/marketplace),
//   which encodes each part, so nothing in a title can add a recipient or a
//   body. `name` is the other person's marketplace name (a club's listing:
//   the club's name), never their real name.
// - Every answer given is logged first, in the append-only
//   market_contact_reveals (the viewer, the other person, the listing), in
//   the same statement that reads the email: no email without its row.
//
// Takes a small `Db`, like lib/juniors/family.ts, so tests and scripts share it.
import { notBlockedSql } from "../moderation/blocks.ts";
import { err, ok, type Result } from "../moderation/result.ts";
import { notSuspendedSql } from "../moderation/suspensions.ts";
import type { Env } from "../juniors/switch-rule.ts";
import type { Db } from "./members.ts";
import { loadVisibleListing } from "./visible.ts";

export type Contact = { email: string; subject: string; name: string };

/** The subject line, from where the person stands: the buyer writes about "your listing", the seller about "my listing". */
export const contactSubject = (title: string, asSeller: boolean): string => `${asSeller ? "About my listing" : "About your listing"}: ${title}`;

/**
 * The other person's email, subject and name, for the seller or the
 * confirmed buyer of this listing; `not_found` for everyone else. Logs one
 * row in market_contact_reveals per answer given, none per refusal.
 */
export async function contactFor(db: Db, viewerId: number, listingId: unknown, { env = process.env }: { env?: Env } = {}): Promise<Result<Contact, "not_found">> {
  const listing = await loadVisibleListing(db, viewerId, listingId, { env });
  if (!listing || (listing.status !== "committed" && listing.status !== "sold")) return err("not_found");
  const asSeller = listing.role === "seller";
  if (!asSeller && listing.commitment?.state !== "confirmed") return err("not_found");
  // One statement: the deal as it is now (confirmed, not hidden or removed), the other person (a live
  // account, not suspended, in no block with the viewer), and the log row, written only when all hold.
  const { rows } = await db.query(
    `WITH deal AS (
       SELECT l.id AS listing_id, l.title, l.seller_club_id, t.name AS club_name,
              CASE WHEN l.seller_player_id = $1 THEN c.buyer_id ELSE l.seller_player_id END AS other_id
       FROM market_listings l
       JOIN market_commitments c ON c.listing_id = l.id AND c.state = 'confirmed'
       LEFT JOIN tenants t ON t.id = l.seller_club_id
       WHERE l.id = $2 AND l.hidden_at IS NULL AND NOT l.removed_by_moderation AND l.status IN ('committed', 'sold')
         AND ((l.seller_player_id = $1 AND l.seller_club_id IS NULL) OR c.buyer_id = $1)
     ), other AS (
       SELECT d.*, o.email, mm.display_name
       FROM deal d
       JOIN players o ON o.id = d.other_id AND o.deleted_at IS NULL
       LEFT JOIN market_members mm ON mm.player_id = d.other_id
       WHERE d.other_id <> $1 AND coalesce(o.email, '') <> '' AND ${notSuspendedSql("o.id", "market")} AND ${notBlockedSql("$1", "o.id")}
     ), logged AS (
       INSERT INTO market_contact_reveals (listing_id, viewer_id, other_id) SELECT listing_id, $1, other_id FROM other RETURNING listing_id
     )
     SELECT o.title, o.email, o.display_name, o.club_name, o.seller_club_id FROM other o JOIN logged ON logged.listing_id = o.listing_id`,
    [viewerId, listing.id],
  );
  const r = rows[0];
  if (!r) return err("not_found");
  const clubListing = r.seller_club_id !== null && r.seller_club_id !== undefined;
  // The buyer of a club's listing writes to the club; anyone else is shown by their marketplace name.
  const name = !asSeller && clubListing ? String(r.club_name) : r.display_name === null || r.display_name === undefined ? "" : String(r.display_name);
  return ok({ email: String(r.email), subject: contactSubject(String(r.title), asSeller), name });
}
