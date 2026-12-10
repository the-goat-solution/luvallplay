// A sale between two members, and the TRADE ratings they give each other
// (design: docs/design/marketplace-v2-backend/ratings-design.md). Pure: no
// I/O. Not the badminton skill ratings (packages/core/src/rating*): those
// measure how someone plays; these say how a sale with them went.
//
// A trade starts when the seller marks a listing sold to the buyer they had
// confirmed. It is COMPLETE when the buyer says they received the item, or
// after TRADE_LIMITS.confirmDays with no dispute. Only then, and for
// TRADE_LIMITS.ratingDays, may each of the two rate the other, once.
import { cleanText } from "../social/rules.ts";
import { screenPublic } from "./rules.ts";

export const TRADE_LIMITS = {
  /** Days the buyer has to say "I received it" or "I didn't" before the trade completes by itself. */
  confirmDays: 7,
  /** Days after completion during which the two may rate each other. */
  ratingDays: 30,
  /** Hours a rating's writer may still change it (and only while it is unpublished). */
  editHours: 24,
  /** A rating's comment, in characters. */
  comment: 300,
  /** Days after the sale during which a buyer who disputed may still say "I received it after all". */
  reopenDays: 30,
  stars: [1, 5],
} as const;

export const TRADE_STATUSES = ["awaiting_buyer", "completed", "disputed", "cancelled"] as const;
export type TradeStatus = (typeof TRADE_STATUSES)[number];

export const TRADE_ROLES = ["seller", "buyer"] as const;
export type TradeRole = (typeof TRADE_ROLES)[number];
export const otherRole = (role: TradeRole): TradeRole => (role === "seller" ? "buyer" : "seller");

/**
 * `confirm`: the buyer received it. `dispute`: the buyer says the sale didn't
 * happen. `auto`: the confirm-by date passed. `cancel`: the seller released
 * the buyer, the buyer withdrew, or an account in it was deleted.
 */
export const TRADE_EVENTS = ["confirm", "dispute", "auto", "cancel"] as const;
export type TradeEvent = (typeof TRADE_EVENTS)[number];
export type TradeActor = TradeRole | "system";

const NEXT: Record<TradeStatus, Partial<Record<TradeEvent, { to: TradeStatus; by: readonly TradeActor[] }>>> = {
  awaiting_buyer: {
    confirm: { to: "completed", by: ["buyer"] },
    dispute: { to: "disputed", by: ["buyer"] },
    auto: { to: "completed", by: ["system"] },
    cancel: { to: "cancelled", by: ["seller", "buyer", "system"] },
  },
  // Only the buyer can take a dispute back; nothing completes it by itself.
  disputed: { confirm: { to: "completed", by: ["buyer"] }, cancel: { to: "cancelled", by: ["seller", "buyer", "system"] } },
  completed: {},
  cancelled: {},
};

/** The trade's status after `event` by `actor`, or null when that isn't allowed (nothing is repeated). */
export function nextTradeStatus(current: TradeStatus, event: TradeEvent, actor: TradeActor): TradeStatus | null {
  const step = NEXT[current]?.[event];
  return step && step.by.includes(actor) ? step.to : null;
}

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const time = (v: Date | string) => (v instanceof Date ? v : new Date(v)).getTime();

/** When a trade sold at `soldAt` completes by itself. */
export const confirmByOf = (soldAt: Date | string): Date => new Date(time(soldAt) + TRADE_LIMITS.confirmDays * DAY);
/** When the rating window of a trade completed at `completedAt` shuts. */
export const ratingClosesOf = (completedAt: Date | string): Date => new Date(time(completedAt) + TRADE_LIMITS.ratingDays * DAY);

export type TradeTimes = {
  status: TradeStatus;
  soldAt: Date | string;
  confirmBy: Date | string;
  completedAt: Date | string | null;
  completedBy: "buyer" | "auto" | null;
  ratingClosesAt: Date | string | null;
};

export type TradeNow = { status: TradeStatus; completedAt: Date | null; completedBy: "buyer" | "auto" | null; ratingClosesAt: Date | null };

/**
 * The trade as it stands at `now`. A trade still `awaiting_buyer` past its
 * confirm-by date IS complete (at that date, by itself), whether or not the
 * daily job has written it down yet: nothing waits for the job.
 */
export function tradeAt(t: TradeTimes, now: Date = new Date()): TradeNow {
  if (t.status === "awaiting_buyer" && time(t.confirmBy) <= now.getTime()) {
    const completedAt = new Date(time(t.confirmBy));
    return { status: "completed", completedAt, completedBy: "auto", ratingClosesAt: ratingClosesOf(completedAt) };
  }
  return {
    status: t.status,
    completedAt: t.completedAt === null ? null : new Date(time(t.completedAt)),
    completedBy: t.completedBy,
    ratingClosesAt: t.ratingClosesAt === null ? null : new Date(time(t.ratingClosesAt)),
  };
}

/** Whether the rating window is open at `now`: complete, and its 30 days not over. */
export function ratingWindowOpen(t: TradeTimes, now: Date = new Date()): boolean {
  const at = tradeAt(t, now);
  return at.status === "completed" && at.ratingClosesAt !== null && now.getTime() < at.ratingClosesAt.getTime();
}

/** Whether a buyer who disputed may still say they received it: within TRADE_LIMITS.reopenDays of the sale. */
export function disputeReopenable(soldAt: Date | string, now: Date = new Date()): boolean {
  return now.getTime() < time(soldAt) + TRADE_LIMITS.reopenDays * DAY;
}

/**
 * Whether a trade's ratings are published (the other side, and everyone, may
 * see them): both have rated, or the window has shut. Until then each is blind.
 */
export function ratingsPublished(bothRated: boolean, t: TradeTimes, now: Date = new Date()): boolean {
  if (bothRated) return true;
  const at = tradeAt(t, now);
  return at.status === "completed" && at.ratingClosesAt !== null && at.ratingClosesAt.getTime() <= now.getTime();
}

/** Until when its writer may change a rating made at `createdAt`; null once it is published (frozen for good). */
export function ratingEditableUntil(r: { createdAt: Date | string; publishedAt: Date | string | null }, t: TradeTimes): Date | null {
  if (r.publishedAt !== null) return null;
  const byClock = time(r.createdAt) + TRADE_LIMITS.editHours * HOUR;
  const closes = tradeAt(t, new Date(byClock)).ratingClosesAt;
  return new Date(closes ? Math.min(byClock, closes.getTime()) : byClock);
}

export function ratingEditable(r: { createdAt: Date | string; publishedAt: Date | string | null }, t: TradeTimes, now: Date = new Date()): boolean {
  const until = ratingEditableUntil(r, t);
  return until !== null && now.getTime() < until.getTime();
}

export type TradeRatingInput = { stars?: unknown; comment?: unknown };
export type CleanTradeRating = { stars: number; comment: string | null };
export type TradeRatingError = "stars_invalid" | "too_long" | "not_allowed";

/**
 * Checks a rating as it arrives: 1 to 5 whole stars, and an optional comment
 * of at most TRADE_LIMITS.comment characters, cleaned as all text is. The
 * comment is public, so it goes through the listings' screens: contact
 * details (a phone number, an email, a link, a handle, a chat app's name), a
 * banned item, or a word the screen refuses or would hold are `not_allowed`
 * (a rating can't wait for a moderator). An empty comment is no comment.
 */
export function checkTradeRating(input: TradeRatingInput): { ok: true; value: CleanTradeRating } | { ok: false; code: TradeRatingError } {
  const stars = input?.stars;
  if (typeof stars !== "number" || !Number.isInteger(stars) || stars < TRADE_LIMITS.stars[0] || stars > TRADE_LIMITS.stars[1]) return { ok: false, code: "stars_invalid" };
  const raw = input.comment;
  if (raw === undefined || raw === null) return { ok: true, value: { stars, comment: null } };
  if (typeof raw !== "string") return { ok: false, code: "not_allowed" };
  const clean = cleanText(raw, TRADE_LIMITS.comment);
  if (!clean.ok) return clean.code === "too_long" ? { ok: false, code: "too_long" } : { ok: true, value: { stars, comment: null } };
  if (screenPublic(clean.text) !== "ok") return { ok: false, code: "not_allowed" };
  return { ok: true, value: { stars, comment: clean.text } };
}

/**
 * How a rater is named beside their comment: the first name and the initial
 * of the last ("Linh Tran" → "Linh T."); a single name stays as it is. Made
 * from the marketplace display name, which is all anyone sees of them.
 */
export function shortName(displayName: string): string {
  const parts = displayName.trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return parts[0] ?? "";
  const initial = Array.from(parts[parts.length - 1]!)[0] ?? "";
  return /\p{L}/u.test(initial) ? `${parts[0]} ${initial.toLocaleUpperCase()}.` : parts[0]!;
}

/** How many ratings of each number of stars: index 0 is one star, index 4 is five. */
export type StarCounts = [number, number, number, number, number];
export type RatingSummary = {
  count: number;
  /** One decimal place; null with no rating yet. */
  average: number | null;
  distribution: StarCounts;
};

/** The count, the average (one decimal) and the distribution of some ratings, from how many there are of each star. */
export function summariseStars(counts: readonly number[]): RatingSummary {
  const distribution = [0, 1, 2, 3, 4].map((i) => Math.max(0, Math.trunc(Number(counts[i] ?? 0)) || 0)) as StarCounts;
  const count = distribution.reduce((a, b) => a + b, 0);
  const sum = distribution.reduce((a, n, i) => a + n * (i + 1), 0);
  return { count, average: count === 0 ? null : Math.round((sum / count) * 10) / 10, distribution };
}

/** A member's public trade reputation: as a seller, as a buyer, and both together. */
export type MemberRatings = { asSeller: RatingSummary; asBuyer: RatingSummary; overall: RatingSummary };

export function memberRatings(asSeller: readonly number[], asBuyer: readonly number[]): MemberRatings {
  return {
    asSeller: summariseStars(asSeller),
    asBuyer: summariseStars(asBuyer),
    overall: summariseStars([0, 1, 2, 3, 4].map((i) => Number(asSeller[i] ?? 0) + Number(asBuyer[i] ?? 0))),
  };
}
