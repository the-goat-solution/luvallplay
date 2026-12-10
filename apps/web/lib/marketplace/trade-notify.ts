// Telling the two people of a trade what the other did (Marketplace v2;
// docs/NOTIFICATIONS.md; design: docs/design/marketplace-v2-backend/ratings-design.md).
//
//   tradeConfirm   to the buyer: the seller marked the item sold to them
//                  ("Did you get it?").
//   tradeRate      the rate request, once the trade is complete: to the seller
//                  when the buyer confirmed; to both when it completed by itself.
//   tradeRated     to the one rated: the other person rated them. It never
//                  says how (the rating is blind until both have rated, and a
//                  lock screen is no place for stars).
//   tradeDisputed  to the seller: the buyer says it didn't happen. Inbox only.
//
// Every notice goes through notifyPlayer (lib/notify-player.ts), so the
// person's own choices rule. Each is sent ONCE: a claim column on the trade
// (confirm_asked_at, rate_asked_at, dispute_told_at) or the rating (told_at)
// is set by the same statement that decides to send, so a repeat of the
// request, the daily job and two server instances can't send it twice.
//
// Who is told (checked for the RECEIVER, when the notice is made):
// - never the person who acted;
// - they have the Marketplace now (not suspended from it, a live account);
// - the other person is a live account, not suspended from the Marketplace,
//   and the two are in no block either way (a notice never crosses a block);
// - no moderator has hidden or removed the listing (its title is in the notice).
// When a check fails nobody is told, and the claim stays made: the moment has passed.
//
// The notice opens the listing (/market/<id>), which the two people of a
// sale can still open, and which carries the trade (`trade`) with what can be
// done now. Best effort: nothing here throws, and a failure never fails the action.
import { TRADE_LIMITS } from "@luvallplay/core/marketplace";
import { clubShortName } from "../club-brand";
import type { Env } from "../juniors/switch-rule.ts";
import { notBlockedSql } from "../moderation/blocks.ts";
import { notSuspendedSql } from "../moderation/suspensions.ts";
import { notifyPlayer, type NotifyInput } from "../notify-player";
import { marketAccess, type Db } from "./members.ts";

export type TradeNotifyDeps = {
  notify?: (playerId: number, input: NotifyInput) => Promise<unknown>;
  clubName?: () => string;
  env?: Env;
};

export type TradeNotice = { to: number; input: NotifyInput };

const snippet = (text: unknown, max: number) => {
  const t = String(text ?? "").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

type Side = "seller" | "buyer";

/**
 * The trade as a notice needs it, for `to` (the receiver's side), or null
 * when that person shouldn't be told (see the top of the file).
 */
async function forReceiver(db: Db, tradeId: number, to: Side, env: Env): Promise<{ toId: number; other: string; title: string; listingId: number } | null> {
  const me = to === "seller" ? "t.seller_id" : "t.buyer_id";
  const them = to === "seller" ? "t.buyer_id" : "t.seller_id";
  const { rows } = await db.query(
    `SELECT ${me} AS to_id, om.display_name AS other, l.title, l.id AS listing_id
     FROM market_trades t
     JOIN market_listings l ON l.id = t.listing_id AND l.hidden_at IS NULL AND NOT l.removed_by_moderation
     JOIN players op ON op.id = ${them} AND op.deleted_at IS NULL
     JOIN market_members om ON om.player_id = op.id
     WHERE t.id = $1 AND ${me} IS NOT NULL AND ${notSuspendedSql("op.id", "market")} AND ${notBlockedSql("$2", "op.id")}`,
    // $2 is the receiver, read from the trade itself: asked in a first query so the block check has a parameter.
    [tradeId, await receiverId(db, tradeId, to)],
  );
  const r = rows[0];
  if (!r) return null;
  const toId = Number(r.to_id);
  if (!(await marketAccess(db, toId, env)).ok) return null;
  return { toId, other: String(r.other), title: snippet(r.title, 60), listingId: Number(r.listing_id) };
}

async function receiverId(db: Db, tradeId: number, to: Side): Promise<number> {
  const { rows } = await db.query(`SELECT seller_id, buyer_id FROM market_trades WHERE id = $1`, [tradeId]);
  const id = rows[0]?.[to === "seller" ? "seller_id" : "buyer_id"];
  // 0 is nobody's id: the main query then finds no receiver.
  return id === null || id === undefined ? 0 : Number(id);
}

const days = (n: number) => `${n} days`;

/** Sets a claim column once; true for the call that set it. */
async function claim(db: Db, sql: string, params: unknown[]): Promise<Record<string, unknown> | null> {
  return (await db.query(sql, params)).rows[0] ?? null;
}

/** The notices of a trade just opened by a sale: "did you get it?" to the buyer. Read-and-claim; sending is the caller's. */
export async function tradeOpenedNotices(db: Db, tradeId: number, { env = process.env, clubName = clubShortName }: Pick<TradeNotifyDeps, "env" | "clubName"> = {}): Promise<TradeNotice[]> {
  if (!(await claim(db, `UPDATE market_trades SET confirm_asked_at = now() WHERE id = $1 AND status = 'awaiting_buyer' AND confirm_asked_at IS NULL RETURNING id`, [tradeId]))) return [];
  const r = await forReceiver(db, tradeId, "buyer", env);
  if (!r) return [];
  return [
    {
      to: r.toId,
      input: {
        kind: "social",
        type: "tradeConfirm",
        clubName: clubName(),
        title: "Did you get it?",
        body: `${r.other} marked “${r.title}” as sold to you. Say you received it, or that it didn't happen. With no answer in ${days(TRADE_LIMITS.confirmDays)} it counts as received.`,
        preview: `${r.other} marked “${r.title}” as sold to you. Tap to confirm.`,
        actor: r.other,
        path: `/market/${r.listingId}`,
        group: `trade:${tradeId}`,
      },
    },
  ];
}

/**
 * The rate requests of a trade that is complete: to the seller when the
 * buyer confirmed (the buyer did it themselves, and is asked on the screen),
 * to both when it completed by itself.
 */
export async function tradeCompletedNotices(db: Db, tradeId: number, { env = process.env, clubName = clubShortName }: Pick<TradeNotifyDeps, "env" | "clubName"> = {}): Promise<TradeNotice[]> {
  const claimed = await claim(
    db,
    `UPDATE market_trades SET rate_asked_at = now() WHERE id = $1 AND status = 'completed' AND rate_asked_at IS NULL AND rating_closes_at > now() RETURNING completed_by`,
    [tradeId],
  );
  if (!claimed) return [];
  const byBuyer = claimed.completed_by === "buyer";
  const out: TradeNotice[] = [];
  for (const to of byBuyer ? (["seller"] as const) : (["seller", "buyer"] as const)) {
    const r = await forReceiver(db, tradeId, to, env);
    if (!r) continue;
    // Someone who has rated already needs no asking.
    if ((await db.query(`SELECT 1 FROM market_trade_ratings WHERE trade_id = $1 AND rater_id = $2`, [tradeId, r.toId])).rows[0]) continue;
    out.push({
      to: r.toId,
      input: {
        kind: "social",
        type: "tradeRate",
        clubName: clubName(),
        title: byBuyer ? `${r.other} received “${r.title}”` : `How did it go with ${r.other}?`,
        body: byBuyer
          ? `The sale is complete. Rate how it went with ${r.other}: you have ${days(TRADE_LIMITS.ratingDays)}.`
          : `“${r.title}” counts as ${to === "seller" ? "sold" : "received"} now. Rate how it went: you have ${days(TRADE_LIMITS.ratingDays)}.`,
        preview: `Rate how it went. You have ${days(TRADE_LIMITS.ratingDays)}.`,
        actor: r.other,
        path: `/market/${r.listingId}`,
        group: `trade:${tradeId}`,
      },
    });
  }
  return out;
}

/** The notice of a new rating, to the one rated. Never its stars or words. */
export async function tradeRatedNotices(db: Db, ratingId: number, { env = process.env, clubName = clubShortName }: Pick<TradeNotifyDeps, "env" | "clubName"> = {}): Promise<TradeNotice[]> {
  const claimed = await claim(db, `UPDATE market_trade_ratings SET told_at = now() WHERE id = $1 AND told_at IS NULL AND state = 'visible' RETURNING trade_id, rater_role, published_at`, [ratingId]);
  if (!claimed) return [];
  const tradeId = Number(claimed.trade_id);
  const r = await forReceiver(db, tradeId, claimed.rater_role === "seller" ? "buyer" : "seller", env);
  if (!r) return [];
  const published = claimed.published_at !== null && claimed.published_at !== undefined;
  return [
    {
      to: r.toId,
      input: {
        kind: "social",
        type: "tradeRated",
        clubName: clubName(),
        title: `${r.other} rated your trade`,
        body: published
          ? `You have both rated “${r.title}”. Tap to see what ${r.other} said.`
          : `Rate ${r.other} to see it. Ratings show once you have both rated, or when the ${days(TRADE_LIMITS.ratingDays)} are over.`,
        actor: r.other,
        path: `/market/${r.listingId}`,
        group: `trade:${tradeId}`,
      },
    },
  ];
}

/** The notice of a dispute, to the seller. Inbox only: it needs no answer. */
export async function tradeDisputedNotices(db: Db, tradeId: number, { env = process.env, clubName = clubShortName }: Pick<TradeNotifyDeps, "env" | "clubName"> = {}): Promise<TradeNotice[]> {
  if (!(await claim(db, `UPDATE market_trades SET dispute_told_at = now() WHERE id = $1 AND status = 'disputed' AND dispute_told_at IS NULL RETURNING id`, [tradeId]))) return [];
  const r = await forReceiver(db, tradeId, "seller", env);
  if (!r) return [];
  return [
    {
      to: r.toId,
      input: {
        kind: "social",
        type: "tradeDisputed",
        clubName: clubName(),
        title: `${r.other} says the sale didn't happen`,
        body: `“${r.title}”: nobody can rate this trade. If it was a mistake, ${r.other} can still confirm they received it.`,
        actor: r.other,
        path: `/market/${r.listingId}`,
        group: `trade:${tradeId}`,
        push: false,
      },
    },
  ];
}

export type TradeEvent =
  | { type: "opened"; tradeId: number }
  | { type: "completed"; tradeId: number }
  | { type: "disputed"; tradeId: number }
  | { type: "rated"; ratingId: number };

/** Makes and sends the notices of one event. Never throws. Returns how many were sent. */
export async function tellAboutTrade(db: Db, event: TradeEvent, deps: TradeNotifyDeps = {}): Promise<number> {
  const notify = deps.notify ?? notifyPlayer;
  try {
    const notices =
      event.type === "opened"
        ? await tradeOpenedNotices(db, event.tradeId, deps)
        : event.type === "completed"
          ? await tradeCompletedNotices(db, event.tradeId, deps)
          : event.type === "disputed"
            ? await tradeDisputedNotices(db, event.tradeId, deps)
            : await tradeRatedNotices(db, event.ratingId, deps);
    for (const n of notices) await notify(n.to, n.input);
    return notices.length;
  } catch (e) {
    // No words, names or ids of people: only that it failed.
    console.error(`[market] trade notice (${event.type}) failed:`, e instanceof Error ? e.message : "unknown error");
    return 0;
  }
}
