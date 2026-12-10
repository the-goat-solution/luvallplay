// A member's public Marketplace profile, and "My profile" (Marketplace v2).
//
// - memberProfile: another member (or oneself) by marketplace public id: the
//   name, when they joined, their public trade reputation (as a seller, as a
//   buyer, and both), how many trades they completed, and the first page of
//   their listings in browse (more: market.browse?seller=<publicId>).
// - memberRatingsPage: their published ratings, newest first, each with its
//   writer's first name and initial ("Linh T.").
// - myProfile: the signed-in member's own listings in four groups (active,
//   committed, sold, expired), each sold one with its trade, and their own
//   reputation.
// - marketPublicIdOfSocial: from a Community person to their marketplace
//   public id, for the same viewer and by the same rules; null otherwise.
//
// Who may see a member (memberVisibleSql), the rules of a listing's seller in
// browse: a live account, not suspended from the Marketplace, in no block
// with the viewer either way, and in at least one of the viewer's Marketplace
// clubs. Anyone else is `not_found`, the same answer as an id nobody has. A
// person always sees themselves.
//
// What is public of a rating: its stars, its comment, when it was published,
// which side its writer was on, and the writer's short name. Never the
// listing, the price or the other person's public id. A writer who has left
// ("former member"), who is suspended, or who is in a block with the viewer
// is not named, and their words are not shown; the stars stay and still count.
import { memberRatings, shortName, type MemberRatings, type TradeRole } from "@luvallplay/core/marketplace";
import type { Env } from "../juniors/switch-rule.ts";
import { notBlockedSql } from "../moderation/blocks.ts";
import { err, ok, type Result } from "../moderation/result.ts";
import { notSuspendedSql } from "../moderation/suspensions.ts";
import { isPublicId } from "../social/public-id.ts";
import { browse, ratingsOf, starCounts, type Cursor, type ListingCard } from "./browse.ts";
import { marketAccess, type Db, type MarketMember } from "./members.ts";
import { myListings, type MyListing } from "./mine.ts";

const isId = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 1;
const iso = (v: unknown) => new Date(v as string | Date).toISOString();

/** `p` is the players alias of the person looked at; `$1` the viewer, `$2` the viewer's Marketplace clubs. */
export const memberVisibleSql = (p: string, viewer = "$1", clubs = "$2") => `(${p}.deleted_at IS NULL
    AND (${p}.id = ${viewer} OR (
          ${notSuspendedSql(`${p}.id`, "market")}
      AND ${notBlockedSql(viewer, `${p}.id`)}
      AND EXISTS (SELECT 1 FROM market_clubs_of(${p}.id) mc(club_id) WHERE mc.club_id = ANY(${clubs}::int[])))))`;

export type CompletedTrades = { asSeller: number; asBuyer: number };

export type MemberProfile = {
  member: MarketMember;
  /** The viewer's own profile. */
  mine: boolean;
  ratings: MemberRatings;
  completedTrades: CompletedTrades;
  /** Their listings in browse, newest first (the first page). */
  listings: ListingCard[];
  next: Cursor | null;
};

type Options = { env?: Env };

/** Trades that are complete (written down, or past their confirm-by date), as a seller and as a buyer. */
async function completedTrades(db: Db, playerId: number): Promise<CompletedTrades> {
  const { rows } = await db.query(
    `SELECT count(*) FILTER (WHERE seller_id = $1)::int AS sold, count(*) FILTER (WHERE buyer_id = $1)::int AS bought FROM market_trades
     WHERE (seller_id = $1 OR buyer_id = $1) AND (status = 'completed' OR (status = 'awaiting_buyer' AND confirm_by <= now()))`,
    [playerId],
  );
  return { asSeller: Number(rows[0]?.sold ?? 0), asBuyer: Number(rows[0]?.bought ?? 0) };
}

/** The member with this public id, if this viewer may see them. */
async function findMember(db: Db, viewerId: number, clubIds: number[], publicId: unknown): Promise<{ playerId: number; member: MarketMember } | null> {
  if (!isPublicId(publicId)) return null;
  const { rows } = await db.query(
    `SELECT mm.player_id, mm.public_id, mm.display_name, mm.created_at FROM market_members mm JOIN players tp ON tp.id = mm.player_id
     WHERE mm.public_id = $3 AND ${memberVisibleSql("tp")}`,
    [viewerId, clubIds, publicId],
  );
  const r = rows[0];
  return r ? { playerId: Number(r.player_id), member: { publicId: String(r.public_id), displayName: String(r.display_name), joinedAt: iso(r.created_at) } } : null;
}

export async function memberProfile(db: Db, viewerId: number, publicId: unknown, { env = process.env }: Options = {}): Promise<Result<MemberProfile, "not_found">> {
  if (!isId(viewerId)) return err("not_found");
  const access = await marketAccess(db, viewerId, env);
  if (!access.ok) return err("not_found");
  const found = await findMember(db, viewerId, access.clubIds, publicId);
  if (!found) return err("not_found");
  const page = await browse(db, viewerId, { seller: found.member.publicId }, { env });
  return ok({
    member: found.member,
    mine: found.playerId === viewerId,
    ratings: ratingsOf(await starCounts(db, [found.playerId]), found.playerId),
    completedTrades: await completedTrades(db, found.playerId),
    listings: page.listings,
    next: page.next,
  });
}

/** One published rating, as anyone who may see the member reads it. */
export type PublicRating = {
  id: number;
  stars: number;
  comment: string | null;
  /** The side the member was on in that trade: rated as a seller (by their buyer) or as a buyer (by their seller). */
  as: TradeRole;
  /** The writer's first name and initial; null for a former member, or one this viewer isn't shown. */
  by: string | null;
  /** When it was published (both had rated, or the window shut). */
  at: string;
};

export const RATINGS_PAGE = 20;

export type RatingsPage = { ratings: PublicRating[]; next: Cursor | null };

/**
 * A member's published ratings, newest first. `as`: only those they got as a
 * seller, or as a buyer. The cursor is the last one's time and id, both or
 * neither.
 */
export async function memberRatingsPage(
  db: Db,
  viewerId: number,
  publicId: unknown,
  query: { as?: unknown; before?: unknown; beforeId?: unknown } = {},
  { env = process.env, limit = RATINGS_PAGE }: Options & { limit?: number } = {},
): Promise<Result<RatingsPage, "not_found">> {
  if (!isId(viewerId)) return err("not_found");
  const access = await marketAccess(db, viewerId, env);
  if (!access.ok) return err("not_found");
  const found = await findMember(db, viewerId, access.clubIds, publicId);
  if (!found) return err("not_found");
  const empty = ok({ ratings: [], next: null });
  const params: unknown[] = [viewerId, found.playerId];
  const where: string[] = [];
  if (query.as !== undefined) {
    if (query.as !== "seller" && query.as !== "buyer") return empty;
    // Rated as a seller: written by their buyer.
    params.push(query.as === "seller" ? "buyer" : "seller");
    where.push(`r.rater_role = $${params.length}`);
  }
  if (query.before !== undefined || query.beforeId !== undefined) {
    const at = typeof query.before === "string" ? new Date(query.before) : null;
    if (!at || Number.isNaN(at.getTime()) || !isId(query.beforeId)) return empty;
    params.push(query.before, query.beforeId);
    where.push(`(r.published_at, r.id) < ($${params.length - 1}::timestamptz, $${params.length}::bigint)`);
  }
  const size = Math.min(Math.max(1, Math.trunc(limit)), 50);
  const { rows } = await db.query(
    `SELECT r.id, r.stars, r.comment, r.rater_role, r.published_at,
            to_char(r.published_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_at,
            CASE WHEN rp.id IS NOT NULL AND rp.deleted_at IS NULL AND ${notSuspendedSql("rp.id", "market")} AND (rp.id = $1 OR ${notBlockedSql("$1", "rp.id")}) THEN rm.display_name END AS rater_name
     FROM market_trade_ratings r
     LEFT JOIN players rp ON rp.id = r.rater_id
     LEFT JOIN market_members rm ON rm.player_id = rp.id
     WHERE r.ratee_id = $2 AND r.state = 'visible' AND r.published_at IS NOT NULL${where.map((w) => ` AND ${w}`).join("")}
     ORDER BY r.published_at DESC, r.id DESC LIMIT ${size + 1}`,
    params,
  );
  const page = rows.slice(0, size);
  const last = page[page.length - 1];
  return ok({
    ratings: page.map((r) => {
      const named = typeof r.rater_name === "string" && r.rater_name !== "";
      return {
        id: Number(r.id),
        stars: Number(r.stars),
        comment: named ? ((r.comment as string | null) ?? null) : null,
        as: r.rater_role === "buyer" ? ("seller" as const) : ("buyer" as const),
        by: named ? shortName(String(r.rater_name)) : null,
        at: iso(r.published_at),
      };
    }),
    next: rows.length > size && last ? { before: String(last.cursor_at), beforeId: Number(last.id) } : null,
  });
}

export type MyProfile = {
  /** Null until the person has joined. */
  member: MarketMember | null;
  ratings: MemberRatings;
  completedTrades: CompletedTrades;
  /** The person's own listings by where they stand; each newest first. `sold` ones carry their trade. */
  listings: { active: MyListing[]; committed: MyListing[]; sold: MyListing[]; expired: MyListing[] };
  counts: { active: number; committed: number; sold: number; expired: number };
};

/** "My profile": see the top of the file. Empty groups for someone without the Marketplace. */
export async function myProfile(db: Db, playerId: number, { env = process.env }: Options = {}): Promise<MyProfile> {
  const nothing: MyProfile = {
    member: null,
    ratings: memberRatings([], []),
    completedTrades: { asSeller: 0, asBuyer: 0 },
    listings: { active: [], committed: [], sold: [], expired: [] },
    counts: { active: 0, committed: 0, sold: 0, expired: 0 },
  };
  if (!isId(playerId) || !(await marketAccess(db, playerId, env)).ok) return nothing;
  const m = (await db.query(`SELECT public_id, display_name, created_at FROM market_members WHERE player_id = $1`, [playerId])).rows[0];
  const all = await myListings(db, playerId, { env });
  const listings: MyProfile["listings"] = { active: [], committed: [], sold: [], expired: [] };
  for (const l of all) {
    const status = l.own?.status;
    if (status === "active" || status === "committed" || status === "sold" || status === "expired") listings[status].push(l);
  }
  return {
    member: m ? { publicId: String(m.public_id), displayName: String(m.display_name), joinedAt: iso(m.created_at) } : null,
    ratings: ratingsOf(await starCounts(db, [playerId]), playerId),
    completedTrades: await completedTrades(db, playerId),
    listings,
    counts: { active: listings.active.length, committed: listings.committed.length, sold: listings.sold.length, expired: listings.expired.length },
  };
}

/**
 * The marketplace public id of a Community person (their social public id),
 * for this viewer: null unless both have the Marketplace and the viewer may
 * see them there (memberVisibleSql). So a profile in Community can link to
 * the person's listings, and says nothing where it couldn't.
 */
export async function marketPublicIdOfSocial(db: Db, viewerId: number, socialPublicId: unknown, { env = process.env }: Options = {}): Promise<string | null> {
  if (!isId(viewerId) || !isPublicId(socialPublicId)) return null;
  const access = await marketAccess(db, viewerId, env);
  if (!access.ok) return null;
  const { rows } = await db.query(
    `SELECT mm.public_id FROM social_profiles sp JOIN players tp ON tp.id = sp.player_id JOIN market_members mm ON mm.player_id = tp.id
     WHERE sp.public_id = $3 AND ${memberVisibleSql("tp")}`,
    [viewerId, access.clubIds, socialPublicId],
  );
  return rows[0] ? String(rows[0].public_id) : null;
}
