// A sale between two members, and the TRADE ratings they give each other
// (Marketplace v2; design: docs/design/marketplace-v2-backend/ratings-design.md;
// tables market_trades and market_trade_ratings, migration 0069). Not the
// badminton skill ratings: these say how a sale with someone went.
//
// - A trade is opened by markSold (listings.ts) when a player's listing is
//   sold to the buyer the seller had confirmed. Nothing else opens one: no
//   trade for a club's own listing, none for a listing sold to nobody.
// - The buyer says "I received it" (confirm: the trade is `completed`) or "it
//   didn't happen" (dispute). With no word from the buyer the trade completes
//   by itself at `confirm_by` (TRADE_LIMITS.confirmDays after the sale): a
//   read works that out (tradeAt), a write and the daily job write it down
//   (settle, settleTrades). A buyer who disputed may still confirm for
//   TRADE_LIMITS.reopenDays after the sale; nothing else ends a dispute but
//   the seller letting the buyer go, or the buyer withdrawing
//   (commitments.ts: the trade is then `cancelled`).
// - Ratings: only the trade's two people, only once it is complete and for
//   TRADE_LIMITS.ratingDays, each once (UNIQUE (trade_id, rater_role) is the
//   backstop of two requests at once). Who is rated is read from the trade,
//   never from the request. A rating is BLIND until both have rated or the
//   window shuts (`published_at`): until then only its writer reads it, and
//   it counts in nobody's summary. Its writer may change it for
//   TRADE_LIMITS.editHours, and only while it is unpublished.
// - A block between the two doesn't stop a rating (a bad sale is exactly when
//   people block), but the blocked person's name and words are not shown to
//   the other, and no notice crosses a block (trade-notify.ts).
// - Every write runs in one transaction behind the trade's row lock
//   (FOR UPDATE), inside the writer's own lock (withPlayerLock,
//   "market.trades"), so two confirms, a confirm and the daily job, or the
//   two ratings arriving together never act on what the other is changing.
//
// Anything that isn't the viewer's is `not_found`, the same answer as an id
// nobody has. Takes a small `Db`, like lib/juniors/family.ts.
import {
  TRADE_LIMITS,
  checkTradeRating,
  disputeReopenable,
  ratingEditableUntil,
  ratingsPublished,
  tradeAt,
  type TradeRatingError,
  type TradeRole,
  type TradeStatus,
  type TradeTimes,
} from "@luvallplay/core/marketplace";
import type { Env } from "../juniors/switch-rule.ts";
import { notBlockedSql } from "../moderation/blocks.ts";
import { registerReportTarget } from "../moderation/reports.ts";
import { err, ok, type Result } from "../moderation/result.ts";
import { withPlayerLock } from "../player-lock.ts";
import { listingPhotos, type ListingCard } from "./browse.ts";
import type { LockDb } from "./listings.ts";
import { marketAccess, marketClubIdsDespiteSuspension, type Db } from "./members.ts";

/** The viewer's own rating of the other person in a trade. */
export type MyTradeRating = {
  id: number;
  stars: number;
  comment: string | null;
  createdAt: string;
  editedAt: string | null;
  /** Until when it may still be changed; null once it can't be (published, hidden, or the time is up). */
  editableUntil: string | null;
  /** Whether the other person, and everyone, can see it yet. */
  published: boolean;
  /** `hidden` when a moderator took it down (it then counts nowhere). */
  state: "visible" | "hidden";
};

/** The other person's rating of the viewer, once it is published. */
export type TheirTradeRating = { id: number; stars: number; comment: string | null; createdAt: string };

export type TradeListing = { id: number; title: string; priceMinor: number; currency: string; cover: ListingCard["cover"] };

export type Trade = {
  id: number;
  /** The listing sold; null once it is gone (its seller's account was deleted) or a moderator took it down. */
  listing: TradeListing | null;
  /** The viewer's side. */
  role: TradeRole;
  /** The other person, by marketplace name; null when their account is gone or the two are in a block. */
  other: { publicId: string; displayName: string } | null;
  status: TradeStatus;
  soldAt: string;
  /** When the trade completes by itself if the buyer says nothing. */
  confirmBy: string;
  completedAt: string | null;
  completedBy: "buyer" | "auto" | null;
  disputedAt: string | null;
  /** When the rating window shuts; null until the trade is complete. */
  ratingClosesAt: string | null;
  /** The buyer may say "I received it" now. */
  canConfirm: boolean;
  /** The buyer may say "it didn't happen" now. */
  canDispute: boolean;
  /** The viewer may rate the other person now. */
  canRate: boolean;
  myRating: MyTradeRating | null;
  /** Whether the other person has rated the viewer (their rating itself stays unseen until published). */
  theirRated: boolean;
  theirRating: TheirTradeRating | null;
};

export const TRADES_SHOWN = 50;

type Options = { env?: Env; now?: Date };

const isId = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 1;
const iso = (v: unknown) => new Date(v as string | Date).toISOString();
const isoOrNull = (v: unknown) => (v === null || v === undefined ? null : iso(v));
const given = (v: unknown) => v !== null && v !== undefined;

const TRADE_SELECT = `
  SELECT t.id, t.listing_id, t.seller_id, t.buyer_id, t.status, t.sold_at, t.confirm_by, t.completed_at, t.completed_by, t.rating_closes_at, t.disputed_at,
         l.title, l.price_minor, l.currency, (l.id IS NOT NULL AND l.hidden_at IS NULL AND NOT l.removed_by_moderation) AS listing_shown,
         om.public_id AS other_public_id, om.display_name AS other_name,
         (op.id IS NOT NULL AND op.deleted_at IS NULL AND ${notBlockedSql("$1", "op.id")}) AS other_shown,
         op.id IS NOT NULL AND op.deleted_at IS NULL AS other_there,
         mr.id AS my_id, mr.stars AS my_stars, mr.comment AS my_comment, mr.created_at AS my_created, mr.edited_at AS my_edited, mr.published_at AS my_published, mr.state AS my_state,
         tr.id AS their_id, tr.stars AS their_stars, tr.comment AS their_comment, tr.created_at AS their_created, tr.published_at AS their_published, tr.state AS their_state
  FROM market_trades t
  LEFT JOIN market_listings l ON l.id = t.listing_id
  LEFT JOIN players op ON op.id = CASE WHEN t.seller_id = $1 THEN t.buyer_id ELSE t.seller_id END
  LEFT JOIN market_members om ON om.player_id = op.id
  LEFT JOIN market_trade_ratings mr ON mr.trade_id = t.id AND mr.rater_id = $1
  LEFT JOIN market_trade_ratings tr ON tr.trade_id = t.id AND tr.ratee_id = $1
  WHERE (t.seller_id = $1 OR t.buyer_id = $1)`;

const timesOf = (r: Record<string, unknown>): TradeTimes => ({
  status: r.status as TradeStatus,
  soldAt: r.sold_at as Date,
  confirmBy: r.confirm_by as Date,
  completedAt: (r.completed_at as Date | null) ?? null,
  completedBy: (r.completed_by as "buyer" | "auto" | null) ?? null,
  ratingClosesAt: (r.rating_closes_at as Date | null) ?? null,
});

function view(r: Record<string, unknown>, viewerId: number, cover: ListingCard["cover"], now: Date): Trade {
  const times = timesOf(r);
  const at = tradeAt(times, now);
  const role: TradeRole = Number(r.seller_id) === viewerId ? "seller" : "buyer";
  const listingShown = r.listing_shown === true;
  const otherShown = r.other_shown === true && given(r.other_public_id);
  const windowOpen = at.status === "completed" && at.ratingClosesAt !== null && now.getTime() < at.ratingClosesAt.getTime();
  const mine = given(r.my_id);
  const theirs = given(r.their_id);
  const myState = r.my_state === "visible" ? "visible" : "hidden";
  // Published: written down (both rated, or the daily job at the window's end), or the window has shut and the job hasn't run yet.
  const published = (stamp: unknown) => given(stamp) || ratingsPublished(false, times, now);
  const editable = mine && myState === "visible" && !published(r.my_published) ? ratingEditableUntil({ createdAt: r.my_created as Date, publishedAt: null }, times) : null;
  return {
    id: Number(r.id),
    listing:
      listingShown && given(r.listing_id)
        ? { id: Number(r.listing_id), title: String(r.title), priceMinor: Number(r.price_minor), currency: String(r.currency), cover }
        : null,
    role,
    other: otherShown ? { publicId: String(r.other_public_id), displayName: String(r.other_name) } : null,
    status: at.status,
    soldAt: iso(r.sold_at),
    confirmBy: iso(r.confirm_by),
    completedAt: at.completedAt?.toISOString() ?? null,
    completedBy: at.completedBy,
    disputedAt: at.status === "disputed" ? isoOrNull(r.disputed_at) : null,
    ratingClosesAt: at.ratingClosesAt?.toISOString() ?? null,
    canConfirm: role === "buyer" && (at.status === "awaiting_buyer" || (at.status === "disputed" && disputeReopenable(times.soldAt, now))),
    canDispute: role === "buyer" && at.status === "awaiting_buyer",
    canRate: windowOpen && !mine && listingShown && r.other_there === true,
    myRating: mine
      ? {
          id: Number(r.my_id),
          stars: Number(r.my_stars),
          comment: (r.my_comment as string | null) ?? null,
          createdAt: iso(r.my_created),
          editedAt: isoOrNull(r.my_edited),
          editableUntil: editable !== null && now.getTime() < editable.getTime() ? editable.toISOString() : null,
          published: published(r.my_published),
          state: myState,
        }
      : null,
    theirRated: theirs,
    theirRating:
      theirs && r.their_state === "visible" && published(r.their_published)
        ? { id: Number(r.their_id), stars: Number(r.their_stars), comment: otherShown ? ((r.their_comment as string | null) ?? null) : null, createdAt: iso(r.their_created) }
        : null,
  };
}

async function views(db: Db, viewerId: number, rows: Record<string, unknown>[], now: Date): Promise<Trade[]> {
  const shown = rows.filter((r) => r.listing_shown === true && given(r.listing_id)).map((r) => Number(r.listing_id));
  const photos = await listingPhotos(db, shown, viewerId);
  return rows.map((r) => {
    const first = (photos.get(Number(r.listing_id)) ?? []).find((p) => p.state === "approved" && p.url !== null) ?? null;
    return view(r, viewerId, first?.url ? { url: first.url, width: first.width, height: first.height } : null, now);
  });
}

/** The viewer's trades, newest sale first; a cancelled one is left out. Nothing without the Marketplace. */
export async function listTrades(db: Db, viewerId: number, { env = process.env, now = new Date() }: Options = {}): Promise<Trade[]> {
  if (!isId(viewerId) || !(await marketAccess(db, viewerId, env)).ok) return [];
  const { rows } = await db.query(`${TRADE_SELECT} AND t.status <> 'cancelled' ORDER BY t.sold_at DESC, t.id DESC LIMIT ${TRADES_SHOWN}`, [viewerId]);
  return views(db, viewerId, rows, now);
}

/** One of the viewer's own trades (a cancelled one too: it says so). */
export async function getTrade(db: Db, viewerId: number, id: unknown, { env = process.env, now = new Date() }: Options = {}): Promise<Result<Trade, "not_found">> {
  if (!isId(viewerId) || !isId(id) || !(await marketAccess(db, viewerId, env)).ok) return err("not_found");
  const { rows } = await db.query(`${TRADE_SELECT} AND t.id = $2`, [viewerId, id]);
  return rows[0] ? ok((await views(db, viewerId, rows, now))[0]!) : err("not_found");
}

/** The viewer's trades on these listings, by listing (the listing's own screens show them). */
export async function tradesOfListings(db: Db, viewerId: number, listingIds: number[], { now = new Date() }: { now?: Date } = {}): Promise<Map<number, Trade>> {
  const out = new Map<number, Trade>();
  if (!isId(viewerId) || listingIds.length === 0) return out;
  const { rows } = await db.query(`${TRADE_SELECT} AND t.listing_id = ANY($2::bigint[]) AND t.status <> 'cancelled'`, [viewerId, listingIds]);
  const list = await views(db, viewerId, rows, now);
  rows.forEach((r, i) => out.set(Number(r.listing_id), list[i]!));
  return out;
}

// ── Writes ──────────────────────────────────────────────────────────────────

const COMPLETE_DUE = `UPDATE market_trades SET status = 'completed', completed_at = confirm_by, completed_by = 'auto',
         rating_closes_at = confirm_by + make_interval(days => ${TRADE_LIMITS.ratingDays}), updated_at = now()`;

/**
 * The trade's row, locked, as it stands now: a trade whose confirm-by date
 * has passed is written down as complete first. Null when it isn't this
 * person's.
 */
async function lockTrade(tx: Db, playerId: number, tradeId: number): Promise<(Record<string, unknown> & { role: TradeRole; auto: boolean }) | null> {
  const found = (await tx.query(`SELECT * FROM market_trades WHERE id = $1 AND (seller_id = $2 OR buyer_id = $2) FOR UPDATE`, [tradeId, playerId])).rows[0];
  if (!found) return null;
  const settled = (await tx.query(`${COMPLETE_DUE} WHERE id = $1 AND status = 'awaiting_buyer' AND confirm_by <= now() RETURNING *`, [tradeId])).rows[0];
  const row = settled ?? found;
  return { ...row, role: Number(row.seller_id) === playerId ? "seller" : "buyer", auto: settled !== undefined };
}

export type TradeChange = {
  trade: Trade;
  /** What this call changed, for the notices (trade-notify.ts): nothing when it was a repeat. */
  changed: { completed: boolean; disputed: boolean; ratingId: number | null; published: boolean };
};

const UNCHANGED = { completed: false, disputed: false, ratingId: null, published: false };

async function answer(db: Db, viewerId: number, tradeId: number, changed: TradeChange["changed"], options: Options): Promise<Result<TradeChange, "not_found">> {
  const trade = await getTrade(db, viewerId, tradeId, options);
  return trade.ok ? ok({ trade: trade.value, changed }) : err("not_found");
}

export type ConfirmTradeError = "not_found" | "forbidden" | "not_open";

/**
 * The buyer says they received the item: the trade is complete, and the two
 * may rate each other for TRADE_LIMITS.ratingDays. Again changes nothing.
 * `forbidden` for the seller; `not_open` once it is cancelled, or disputed
 * too long ago to take back.
 */
export async function confirmTrade(db: LockDb, buyerId: number, tradeId: unknown, options: Options = {}): Promise<Result<TradeChange, ConfirmTradeError>> {
  const { env = process.env } = options;
  if (!isId(buyerId) || !isId(tradeId) || !(await marketAccess(db, buyerId, env)).ok) return err("not_found");
  const done = await withPlayerLock(db, buyerId, "market.trades", async (tx): Promise<ConfirmTradeError | TradeChange["changed"]> => {
    const t = await lockTrade(tx, buyerId, tradeId);
    if (!t) return "not_found";
    if (t.role !== "buyer") return "forbidden";
    if (t.status === "completed") return { ...UNCHANGED, completed: t.auto };
    const { rows } = await tx.query(
      `UPDATE market_trades SET status = 'completed', completed_at = now(), completed_by = 'buyer',
              rating_closes_at = now() + make_interval(days => ${TRADE_LIMITS.ratingDays}), updated_at = now()
       WHERE id = $1 AND (status = 'awaiting_buyer' OR (status = 'disputed' AND sold_at + make_interval(days => ${TRADE_LIMITS.reopenDays}) > now()))
       RETURNING id`,
      [tradeId],
    );
    return rows[0] ? { ...UNCHANGED, completed: true } : "not_open";
  });
  return typeof done === "string" ? err(done) : answer(db, buyerId, tradeId, done, options);
}

/**
 * The buyer says the sale didn't happen: nobody rates anybody. Only while the
 * trade waits for them (before its confirm-by date). Again changes nothing.
 */
export async function disputeTrade(db: LockDb, buyerId: number, tradeId: unknown, options: Options = {}): Promise<Result<TradeChange, ConfirmTradeError>> {
  const { env = process.env } = options;
  if (!isId(buyerId) || !isId(tradeId) || !(await marketAccess(db, buyerId, env)).ok) return err("not_found");
  const done = await withPlayerLock(db, buyerId, "market.trades", async (tx): Promise<ConfirmTradeError | TradeChange["changed"]> => {
    const t = await lockTrade(tx, buyerId, tradeId);
    if (!t) return "not_found";
    if (t.role !== "buyer") return "forbidden";
    if (t.status === "disputed") return UNCHANGED;
    const { rows } = await tx.query(`UPDATE market_trades SET status = 'disputed', disputed_at = now(), updated_at = now() WHERE id = $1 AND status = 'awaiting_buyer' RETURNING id`, [tradeId]);
    // Complete by itself a moment ago (lockTrade wrote it down): the dispute came too late, but the completion is news.
    return rows[0] ? { ...UNCHANGED, disputed: true } : "not_open";
  });
  return typeof done === "string" ? err(done) : answer(db, buyerId, tradeId, done, options);
}

export type RateError = TradeRatingError | "not_found" | "not_member" | "not_open" | "already_rated";

// Postgres: unique_violation.
const UNIQUE = "23505";

/**
 * Rates the other person of a complete trade: 1 to 5 stars and an optional
 * comment. See the top of the file. The same rating sent again is answered as
 * the first time; a different one is `already_rated` (change it with
 * editTradeRating while that is still allowed).
 */
export async function rateTrade(db: LockDb, raterId: number, tradeId: unknown, input: { stars?: unknown; comment?: unknown }, options: Options = {}): Promise<Result<TradeChange, RateError>> {
  const { env = process.env } = options;
  if (!isId(raterId) || !isId(tradeId)) return err("not_found");
  const access = await marketAccess(db, raterId, env);
  if (!access.ok) return err("not_found");
  // Whose trade it is comes before what was sent: someone else's trade is not_found whatever the body.
  if (!(await db.query(`SELECT 1 FROM market_trades WHERE id = $1 AND (seller_id = $2 OR buyer_id = $2)`, [tradeId, raterId])).rows[0]) return err("not_found");
  if (!access.member || !access.rulesCurrent) return err("not_member");
  const checked = checkTradeRating(input ?? {});
  if (!checked.ok) return err(checked.code);
  const { stars, comment } = checked.value;
  try {
    const done = await withPlayerLock(db, raterId, "market.trades", async (tx): Promise<RateError | TradeChange["changed"]> => {
      const t = await lockTrade(tx, raterId, tradeId);
      if (!t) return "not_found";
      const existing = (await tx.query(`SELECT id, stars, comment FROM market_trade_ratings WHERE trade_id = $1 AND rater_role = $2`, [tradeId, t.role])).rows[0];
      if (existing) return Number(existing.stars) === stars && ((existing.comment as string | null) ?? null) === comment ? { ...UNCHANGED, completed: t.auto } : "already_rated";
      // Who is rated: the trade's other person, as the trade has them.
      const rateeId = t.role === "seller" ? t.buyer_id : t.seller_id;
      if (rateeId === null || rateeId === undefined) return "not_open";
      const open = (
        await tx.query(
          `SELECT 1 FROM market_trades t JOIN market_listings l ON l.id = t.listing_id JOIN players rp ON rp.id = $2 AND rp.deleted_at IS NULL
           WHERE t.id = $1 AND t.status = 'completed' AND t.rating_closes_at > now() AND l.hidden_at IS NULL AND NOT l.removed_by_moderation`,
          [tradeId, rateeId],
        )
      ).rows[0];
      if (!open) return "not_open";
      const made = (
        await tx.query(`INSERT INTO market_trade_ratings (trade_id, rater_role, rater_id, ratee_id, stars, comment) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`, [tradeId, t.role, raterId, rateeId, stars, comment])
      ).rows[0]!;
      // Both have rated now: the two are published together, and frozen.
      const both = await tx.query(
        `UPDATE market_trade_ratings SET published_at = now(), updated_at = now()
         WHERE trade_id = $1 AND published_at IS NULL AND (SELECT count(*) FROM market_trade_ratings x WHERE x.trade_id = $1) = 2 RETURNING id`,
        [tradeId],
      );
      return { completed: t.auto, disputed: false, ratingId: Number(made.id), published: both.rows.length > 0 };
    });
    return typeof done === "string" ? err(done) : answer(db, raterId, tradeId, done, options);
  } catch (e) {
    // The backstop of two requests at once (another instance's): the first one's rating stands.
    if ((e as { code?: string } | null)?.code === UNIQUE) return err("already_rated");
    throw e;
  }
}

export type EditRatingError = TradeRatingError | "not_found" | "not_member" | "not_editable";

/**
 * Changes the viewer's own rating: for TRADE_LIMITS.editHours after it was
 * made, and only while it is unpublished (the other person hasn't rated yet,
 * and the window hasn't shut) and no moderator has taken it down.
 */
export async function editTradeRating(db: LockDb, raterId: number, tradeId: unknown, input: { stars?: unknown; comment?: unknown }, options: Options = {}): Promise<Result<TradeChange, EditRatingError>> {
  const { env = process.env } = options;
  if (!isId(raterId) || !isId(tradeId)) return err("not_found");
  const access = await marketAccess(db, raterId, env);
  if (!access.ok) return err("not_found");
  if (!(await db.query(`SELECT 1 FROM market_trade_ratings WHERE trade_id = $1 AND rater_id = $2`, [tradeId, raterId])).rows[0]) return err("not_found");
  if (!access.member || !access.rulesCurrent) return err("not_member");
  const checked = checkTradeRating(input ?? {});
  if (!checked.ok) return err(checked.code);
  const done = await withPlayerLock(db, raterId, "market.trades", async (tx): Promise<EditRatingError | TradeChange["changed"]> => {
    const t = await lockTrade(tx, raterId, tradeId);
    if (!t) return "not_found";
    const { rows } = await tx.query(
      `UPDATE market_trade_ratings r SET stars = $3, comment = $4, edited_at = now(), updated_at = now()
       FROM market_trades t
       WHERE r.trade_id = $1 AND r.rater_id = $2 AND t.id = r.trade_id AND r.state = 'visible' AND r.published_at IS NULL
         AND t.status = 'completed' AND t.rating_closes_at > now()
         AND r.created_at + make_interval(hours => ${TRADE_LIMITS.editHours}) > now()
       RETURNING r.id`,
      [tradeId, raterId, checked.value.stars, checked.value.comment],
    );
    return rows[0] ? UNCHANGED : "not_editable";
  });
  return typeof done === "string" ? err(done) : answer(db, raterId, tradeId, done, options);
}

/**
 * The daily job (with market-expire): writes down every trade that completed
 * by itself, and publishes the ratings of every trade whose window has shut
 * with only one side rated. Running it again changes nothing. `toAsk`: the
 * complete trades whose two people haven't been asked to rate yet
 * (tellTradeCompleted, trade-notify.ts, claims each once).
 */
export async function settleTrades(db: Db): Promise<{ completed: number; toAsk: number[]; published: number }> {
  const done = await db.query(`${COMPLETE_DUE} WHERE status = 'awaiting_buyer' AND confirm_by <= now() RETURNING id`);
  // Every complete trade nobody was asked to rate yet, while there is still time: those just completed, and those a
  // read or a late write completed before the job ran.
  const ask = await db.query(`SELECT id FROM market_trades WHERE status = 'completed' AND rate_asked_at IS NULL AND rating_closes_at > now() ORDER BY id LIMIT 500`);
  const shown = await db.query(
    `UPDATE market_trade_ratings r SET published_at = t.rating_closes_at, updated_at = now() FROM market_trades t
     WHERE t.id = r.trade_id AND r.published_at IS NULL AND t.status = 'completed' AND t.rating_closes_at <= now() RETURNING r.id`,
  );
  return { completed: done.rows.length, toAsk: ask.rows.map((r) => Number(r.id)), published: shown.rows.length };
}

/** The trade a sale just opened on this listing, if it did (markSold): for the buyer's notice. */
export async function tradeOpenedBy(db: Db, sellerId: number, listingId: number): Promise<number | null> {
  const { rows } = await db.query(`SELECT id FROM market_trades WHERE listing_id = $1 AND seller_id = $2 AND status = 'awaiting_buyer'`, [listingId, sellerId]);
  return rows[0] ? Number(rows[0].id) : null;
}

// Reporting a rating (`trade_rating`): a published, visible one, by anyone
// with the Marketplace who isn't its writer (their own suspension doesn't
// stop a report); or, before it is published, nobody (only its writer reads
// it). It is about the member who wrote it, in the trade's club.
registerReportTarget("trade_rating", async (db, reporterId, id) => {
  if (!isId(reporterId) || !isId(id)) return null;
  const clubs = await marketClubIdsDespiteSuspension(db, reporterId);
  if (clubs.length === 0) return null;
  // Where the reporter could have read it: it is about them, or on the profile of someone in one of their Marketplace clubs.
  const { rows } = await db.query(
    `SELECT r.id, r.rater_id, r.stars, r.comment, t.club_id FROM market_trade_ratings r JOIN market_trades t ON t.id = r.trade_id
     WHERE r.id = $1 AND r.state = 'visible' AND r.rater_id IS NOT NULL AND r.rater_id <> $2
       AND (r.published_at IS NOT NULL OR (t.status = 'completed' AND t.rating_closes_at <= now()))
       AND (r.ratee_id = $2 OR EXISTS (SELECT 1 FROM market_clubs_of(r.ratee_id) mc(club_id) WHERE mc.club_id = ANY($3::int[])))`,
    [id, reporterId, clubs],
  );
  const r = rows[0];
  if (!r) return null;
  return { targetId: Number(r.id), authorId: Number(r.rater_id), clubId: Number(r.club_id), content: { stars: String(r.stars), comment: (r.comment as string | null) ?? null } };
});
