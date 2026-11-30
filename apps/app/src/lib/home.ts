// Home for a person in several clubs (hooks.tsx explains the idea): what
// each club's Me says, brought together. Pure, so it is tested on its own.
//
// Order: by when a day starts (an instant, so clubs in different time zones
// order truly); a day with no start time counts from midday on its date; a
// tie keeps the person's own order of clubs.
import { nextUp } from "./format.ts";

type Day = { date: string; startTime: string | null; paused: boolean; booked: boolean; included: boolean };
type ThreadLike = { lastMessageAt: string };

export type FromClub<C, T> = { club: C; item: T };

const when = (d: Day) => Date.parse(d.startTime ?? `${d.date}T12:00:00Z`);

/** The next play day the person is in, across their clubs. */
export function nextAcross<C, D extends Day>(byClub: readonly { club: C; calendar: readonly D[] }[]): FromClub<C, D> | null {
  let best: FromClub<C, D> | null = null;
  for (const { club, calendar } of byClub) {
    const day = nextUp(calendar);
    if (day && (!best || when(day) < when(best.item))) best = { club, item: day };
  }
  return best;
}

/** Every club's play days in one list, by day and time. */
export function mergeCalendars<C, D extends Day>(byClub: readonly { club: C; calendar: readonly D[] }[]): FromClub<C, D>[] {
  const all = byClub.flatMap(({ club, calendar }, rank) => calendar.map((item) => ({ club, item, rank })));
  all.sort((a, b) => when(a.item) - when(b.item) || a.rank - b.rank);
  return all.map(({ club, item }) => ({ club, item }));
}

/** The latest conversations across clubs, newest first. */
export function latestThreads<C, T extends ThreadLike>(byClub: readonly { club: C; threads: readonly T[] }[], limit = Infinity): FromClub<C, T>[] {
  return byClub
    .flatMap(({ club, threads }) => threads.map((item) => ({ club, item })))
    .sort((a, b) => Date.parse(b.item.lastMessageAt) - Date.parse(a.item.lastMessageAt))
    .slice(0, limit);
}

/** A club's initials for its badge: "Three Wolves Badminton Club" → "TW" ("Club", "the", "of" left out). */
export function initials(name: string): string {
  const all = name.trim().split(/\s+/).filter((w) => /^[\p{L}\p{N}]/u.test(w));
  const words = all.filter((w) => !/^(club|the|of|and)$/i.test(w));
  return (words.length ? words : all).slice(0, 2).map((w) => [...w][0].toUpperCase()).join("") || "?";
}

/** Morning from 5 until noon, afternoon until 6pm, evening the rest (the device's own clock). */
export function partOfDay(hour: number): "morning" | "afternoon" | "evening" {
  return hour >= 5 && hour < 12 ? "morning" : hour >= 12 && hour < 18 ? "afternoon" : "evening";
}

const SOON_MS = 14 * 24 * 3600_000;

/** A membership that needs doing something about: a payment due, or ending within two weeks without renewing. */
export function needsAttention(m: { status: string; autoRenews: boolean; next: unknown; periodEnd: string | null } | null, now = Date.now()): "past_due" | "ending" | null {
  if (!m) return null;
  if (m.status === "past_due") return "past_due";
  if (!m.autoRenews && !m.next && m.periodEnd && Date.parse(m.periodEnd) - now < SOON_MS && Date.parse(m.periodEnd) >= now - 24 * 3600_000) return "ending";
  return null;
}

// ── Home's shape (docs/design/home-makeover.md §3–§5) ─────────────────────

/** How many rows each Home card shows: fewer on a phone (compact), more once there's room. */
export type HomeLimits = { days: number; feed: number };

export function homeLimits(windowClass: "compact" | "medium" | "expanded" | "large"): HomeLimits {
  return windowClass === "compact" ? { days: 3, feed: 2 } : { days: 5, feed: 3 };
}

/** Today's date at a club ("2026-12-04"), in the club's own time zone, as its play days are written. A zone the device doesn't know reads as UTC. */
export function todayAt(timezone: string, now = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: timezone || "UTC", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

/** Whole days from one club date to another ("2026-12-04" − "2026-12-01" = 3); negative when it has passed. */
export function daysUntil(dateKey: string, todayKey: string): number {
  return Math.round((Date.parse(`${dateKey}T00:00:00Z`) - Date.parse(`${todayKey}T00:00:00Z`)) / 86_400_000);
}

/** How near a play day is, for the status card's chip: today, tomorrow, or in 2 to 6 days; further off, or past, nothing (the date says it). */
export function whenNear(days: number): { kind: "today" | "tomorrow" } | { kind: "days"; n: number } | null {
  if (days === 0) return { kind: "today" };
  if (days === 1) return { kind: "tomorrow" };
  return days >= 2 && days <= 6 ? { kind: "days", n: days } : null;
}

/**
 * The play days a Home calendar shows: the first `limit` rows, leaving out
 * the one the status card already shows (`skip`), unless that would leave
 * nothing; or, expanded ("Show all"), every row. `more`: there's something
 * to expand to (or collapse from).
 */
export function limitRows<R>(rows: readonly R[], { limit, expanded = false, skip }: { limit?: number; expanded?: boolean; skip?: (row: R) => boolean }): { shown: R[]; more: boolean } {
  if (limit === undefined) return { shown: [...rows], more: false };
  const rest = skip ? rows.filter((r) => !skip(r)) : [...rows];
  const pool = rest.length > 0 ? rest : [...rows];
  const collapsed = pool.slice(0, limit);
  const more = collapsed.length < rows.length;
  return { shown: expanded ? [...rows] : collapsed, more };
}

/** At most `max` of a list (the status card's join lines), and how many more there are. */
export function firstOf<T>(items: readonly T[], max: number): { shown: T[]; more: number } {
  return { shown: items.slice(0, max), more: Math.max(0, items.length - max) };
}

/** The orders still open (reserved to pay cash, or paid and waiting to be collected), as Home's shop strip counts them. */
export function openOrders<O extends { status: string }>(orders: readonly O[]): O[] {
  return orders.filter((o) => o.status === "reserved_cash" || o.status === "paid");
}

type ProductLike = { id: number; nameEn: string; nameVi: string; priceCents: number; images: readonly string[]; available: number };
export type StripTile = { id: number; name: string; priceCents: number; image: string | null; soldOut: boolean };

/** Home's shop strip: one tile per product, its first photo, its name in the person's language, in stock first. */
export function stripTiles(products: readonly ProductLike[], lang: string): StripTile[] {
  const tiles = products.map((p) => ({ id: p.id, name: (lang === "vi" && p.nameVi) || p.nameEn, priceCents: p.priceCents, image: p.images[0] ?? null, soldOut: p.available <= 0 }));
  return [...tiles.filter((t) => !t.soldOut), ...tiles.filter((t) => t.soldOut)];
}

/** An area of Home shows when at least one of its blocks does (nothing, false and null are not blocks). */
export function areaShown(blocks: readonly unknown[]): boolean {
  return blocks.some((b) => b !== null && b !== undefined && b !== false);
}
