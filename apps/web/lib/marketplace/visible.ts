// The one gate in front of every deal on a listing (Marketplace plan, Task 3):
// asking and reading questions, committing to buy, the contact button, and
// reporting a listing all ask loadVisibleListing first.
//
// A listing is there for a viewer when it is their own (every state but a
// moderator's removal: browse.ts's ownSql), or someone else's that they may
// open (browse.ts's seenSql: not hidden, one of their Marketplace clubs, a
// live seller who isn't suspended and in no block with them, every photo
// approved; and active, reserved, or sold to them). Anything else, a
// malformed id included, is null: the caller answers `not_found`, the same
// as an id nobody has.
//
// What comes back is the listing's state for the caller to decide by; it is
// never sent to a person as it is (it holds the seller's account id).
//
// Reporting (registerReportTarget "listing"): the reporter must be able to
// open the listing, except that their own suspension doesn't hide it, nor
// does a block with the seller made after the listing was. The report is
// filed in the listing's club.
//
// Three reports hide a listing (Task 6): once three DIFFERENT people, each
// with the Marketplace (a live account, not suspended from it), have open
// reports about one listing filed within 24 hours, the listing is hidden
// (hidden_at), as a moderator's hide would, and the record says the system
// did it (moderation_actions: no actor, reason `three_reports`). One report,
// or two, never hides anything (a rival could hide anyone's listing). The
// reports stay open in the queue, first when one of them is a scam or a
// prohibited item: a moderator then confirms (hide) or restores it. A
// restore closes those reports, so it takes three new ones to hide it again.
import type { CommitState, ListingStatus } from "@luvallplay/core/marketplace";
import { registerReportTarget, type AfterFiled } from "../moderation/reports.ts";
import { notSuspendedSql } from "../moderation/suspensions.ts";
import type { Env } from "../juniors/switch-rule.ts";
import { isListingId, ownSql, seenSql } from "./browse.ts";
import { marketAccess, marketClubIdsDespiteSuspension, type Db } from "./members.ts";

export type VisibleListing = {
  id: number;
  /** The account that listed it (for a club's listing, the owner or admin who did). Never sent to anyone. */
  sellerId: number;
  clubId: number;
  /** A club's own listing (Admin, Task 6). */
  clubListing: boolean;
  status: ListingStatus;
  termsVersion: number;
  title: string;
  description: string;
  /** Active and its date to come: open to new commitments. */
  open: boolean;
  /** The viewer's relation to it: "seller" for their own player listing. */
  role: "seller" | "other";
  /** The viewer's own commitment to it, if any. */
  commitment: { id: number; state: CommitState; termsVersion: number } | null;
};

export type GateOptions = { env?: Env; report?: boolean };

/** The listing with this id, if this viewer may deal on it (see the top of the file); null otherwise. */
export async function loadVisibleListing(db: Db, viewerId: number, id: unknown, { env = process.env, report = false }: GateOptions = {}): Promise<VisibleListing | null> {
  if (!Number.isSafeInteger(viewerId) || viewerId < 1 || !isListingId(id)) return null;
  const access = await marketAccess(db, viewerId, env);
  const clubIds = access.ok ? access.clubIds : report && access.code === "suspended" ? await marketClubIdsDespiteSuspension(db, viewerId, env) : [];
  if (clubIds.length === 0) return null;
  const { rows } = await db.query(
    `SELECT l.id, l.seller_player_id, l.club_id, l.seller_club_id, l.status, l.terms_version, l.title, l.description,
            (l.status = 'active' AND l.expires_at > now()) AS open, ${ownSql("$1")} AS mine,
            vc.id AS commitment_id, vc.state AS commitment_state, vc.terms_version AS commitment_terms
     FROM market_listings l
     JOIN players sp ON sp.id = l.seller_player_id
     LEFT JOIN market_commitments vc ON vc.listing_id = l.id AND vc.buyer_id = $1
     WHERE l.id = $3 AND (${ownSql("$1")} OR (${seenSql("$1", "$2", { report })}))`,
    [viewerId, clubIds, id],
  );
  const r = rows[0];
  if (!r) return null;
  return {
    id: Number(r.id),
    sellerId: Number(r.seller_player_id),
    clubId: Number(r.club_id),
    clubListing: r.seller_club_id !== null && r.seller_club_id !== undefined,
    status: r.status as ListingStatus,
    termsVersion: Number(r.terms_version),
    title: String(r.title),
    description: String(r.description ?? ""),
    open: r.open === true,
    role: r.mine === true ? "seller" : "other",
    commitment:
      r.commitment_id === null || r.commitment_id === undefined
        ? null
        : { id: Number(r.commitment_id), state: r.commitment_state as CommitState, termsVersion: Number(r.commitment_terms) },
  };
}

/** Different people whose open reports about one listing, filed within REPORTS_WINDOW_HOURS, hide it. */
export const REPORTS_TO_HIDE = 3;
export const REPORTS_WINDOW_HOURS = 24;

/** The step after a listing's report is filed: hide it at the third different reporter (see the top of the file). One statement. */
export const hideAfterReports: AfterFiled = async (db, { reportId, targetId }) => {
  await db.query(
    `WITH reporters AS (
       SELECT count(DISTINCT r.reporter_id)::int AS n
       FROM content_reports r JOIN players p ON p.id = r.reporter_id AND p.deleted_at IS NULL
       WHERE r.target_type = 'listing' AND r.target_id = $1 AND r.status = 'open'
         AND r.created_at > now() - make_interval(hours => ${REPORTS_WINDOW_HOURS}) AND ${notSuspendedSql("p.id", "market")}
     ), hidden AS (
       UPDATE market_listings SET hidden_at = now()
       WHERE id = $1 AND hidden_at IS NULL AND NOT removed_by_moderation AND (SELECT n FROM reporters) >= ${REPORTS_TO_HIDE}
       RETURNING id
     )
     INSERT INTO moderation_actions (actor_id, target_type, target_id, action, reason, report_id)
     SELECT NULL, 'listing', id, 'hide', 'three_reports', $2 FROM hidden`,
    [targetId, reportId],
  );
};

registerReportTarget(
  "listing",
  async (db, reporterId, id) => {
    const listing = await loadVisibleListing(db, reporterId, id, { report: true });
    if (!listing) return null;
    return { targetId: listing.id, authorId: listing.sellerId, clubId: listing.clubId, content: { title: listing.title, description: listing.description } };
  },
  { afterFiled: hideAfterReports },
);
