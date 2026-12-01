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
// prohibited item: a moderator then confirms (hide) or restores it. After a
// restore it takes three people who had not reported it before (a
// moderator overruled those). Only people on the Marketplace for
// REPORTER_MIN_DAYS, and still in the listing's club with it on, count, so
// three accounts made minutes ago can't hide anything.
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
/** How long someone must have been on the Marketplace before their report counts towards a hide. */
export const REPORTER_MIN_DAYS = 7;

// Who counts towards the hide: a live account, not suspended from the
// Marketplace, on it for REPORTER_MIN_DAYS, in the listing's club with the
// Marketplace on now (market_clubs_of), with an open report filed within
// REPORTS_WINDOW_HOURS, and who had not reported the listing before a
// moderator's latest restore (a moderator weighed them and overruled them:
// the same people can't hide it again), unless the seller has changed the
// listing's terms since that restore (terms_changed_at): what the moderator
// weighed is no longer what is shown, so everyone counts again.
const HIDE_SQL = `WITH last_restore AS (
       SELECT max(created_at) AS at FROM moderation_actions WHERE target_type = 'listing' AND target_id = $1 AND action = 'restore'
     ), reporters AS (
       SELECT count(DISTINCT r.reporter_id)::int AS n
       FROM content_reports r
       JOIN market_listings l ON l.id = r.target_id
       JOIN players p ON p.id = r.reporter_id AND p.deleted_at IS NULL
       JOIN market_members mm ON mm.player_id = p.id AND mm.created_at <= now() - make_interval(days => ${REPORTER_MIN_DAYS})
       WHERE r.target_type = 'listing' AND r.target_id = $1 AND r.status = 'open'
         AND r.created_at > now() - make_interval(hours => ${REPORTS_WINDOW_HOURS}) AND ${notSuspendedSql("p.id", "market")}
         AND EXISTS (SELECT 1 FROM market_clubs_of(p.id) mc(club_id) WHERE mc.club_id = l.club_id)
         AND NOT EXISTS (
           SELECT 1 FROM content_reports o, last_restore lr
           WHERE lr.at IS NOT NULL AND (l.terms_changed_at IS NULL OR l.terms_changed_at <= lr.at)
             AND o.target_type = 'listing' AND o.target_id = $1 AND o.reporter_id = r.reporter_id
             AND (o.created_at <= lr.at OR (o.status <> 'open' AND o.handled_at <= lr.at))
         )
     ), hidden AS (
       UPDATE market_listings SET hidden_at = now()
       WHERE id = $1 AND hidden_at IS NULL AND NOT removed_by_moderation AND (SELECT n FROM reporters) >= ${REPORTS_TO_HIDE}
       RETURNING id
     )
     INSERT INTO moderation_actions (actor_id, target_type, target_id, action, reason, report_id)
     SELECT NULL, 'listing', id, 'hide', 'three_reports', $2 FROM hidden`;

/**
 * The step after a listing's report is filed: hide it at the third
 * different reporter who counts (see HIDE_SQL and the top of the file).
 * In one transaction that takes the listing's row first, as a moderator's
 * action on it does (lib/moderation/queue.ts, act): a decision in flight
 * (a restore, a dismissal) is waited for, and the count then sees what it
 * closed, rather than counting reports it is closing and hiding again.
 */
export const hideAfterReports: AfterFiled = async (db, { reportId, targetId }) => {
  const pool = db as Db & { connect?: () => Promise<Db & { release(destroy?: Error | boolean): void }> };
  if (typeof pool.connect !== "function") {
    await db.query(HIDE_SQL, [targetId, reportId]);
    return;
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`SELECT id FROM market_listings WHERE id = $1 FOR UPDATE`, [targetId]);
    // A new statement: it sees whatever the moderator's transaction committed while this one waited.
    await client.query(HIDE_SQL, [targetId, reportId]);
    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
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
