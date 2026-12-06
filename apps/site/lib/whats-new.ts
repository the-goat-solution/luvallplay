// What's new on luvallplay.com: the selectors over content/whats-new.ts.
// Pure: every function takes `now`, so the 30-day rule is testable.
import { href } from "./site";
import { pick, type L, type Lang } from "./types";

export type Entry = {
  key: string;
  status: "new" | "soon";
  /** ISO date (YYYY-MM-DD): when it shipped, or when it is expected. */
  date: string;
  highlight: boolean;
  title: L;
  line: L;
  href?: string;
  /** An availability key (content/availability.ts) this entry announces, for the "New" chip on its feature tile. */
  feature?: string;
};

export const TICKER_MAX = 8;
export const STRIP_MAX = 3;
/** A `new` entry leaves the ticker and the strip this many days after its date. */
export const FRESH_DAYS = 30;

const DAY = 86_400_000;
const time = (iso: string) => new Date(`${iso}T00:00:00Z`).getTime();
const newestFirst = (a: Entry, b: Entry) => time(b.date) - time(a.date);

/** Midnight UTC of `now`'s day, so "30 days old" means calendar days, not hours since midnight. */
const startOfDay = (now: Date) => Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());

/**
 * Still worth pointing at: a `new` no more than FRESH_DAYS calendar days old, and a `soon` whose expected date has not
 * passed (a plan that slipped must not keep promising a date; it stays on /whats-new until the task rewrites it).
 */
function current(entries: Entry[], now: Date): Entry[] {
  const today = startOfDay(now);
  return entries.filter((x) => (x.status === "soon" ? time(x.date) >= today : today - time(x.date) <= FRESH_DAYS * DAY));
}

function ordered(entries: Entry[]): Entry[] {
  return [...entries.filter((x) => x.status === "new").sort(newestFirst), ...entries.filter((x) => x.status === "soon").sort(newestFirst)];
}

export function tickerItems(entries: Entry[], now: Date): Entry[] {
  return ordered(current(entries, now)).slice(0, TICKER_MAX);
}

export function highlights(entries: Entry[], now: Date): Entry[] {
  return ordered(current(entries, now).filter((x) => x.highlight)).slice(0, STRIP_MAX);
}

export function groups(entries: Entry[]): { new: Entry[]; soon: Entry[] } {
  return { new: entries.filter((x) => x.status === "new").sort(newestFirst), soon: entries.filter((x) => x.status === "soon").sort(newestFirst) };
}

/** A recent `new` entry that announces this availability key. */
export function featureEntry(entries: Entry[], key: string, now: Date): Entry | undefined {
  return current(entries, now).find((x) => x.status === "new" && x.feature === key);
}

/** The words the ticker shows: the title in bold, then the line. Chinese falls back to English, one string at a time. */
export function tickerLabel(entry: Entry, lang: Lang): { strong: string; rest: string } {
  return { strong: pick(entry.title, lang), rest: pick(entry.line, lang) };
}

/** Where an entry points, in the reader's language; external links are flagged so they get rel="noopener". `fallbackToPage`: an entry with no link of its own points at its place on /whats-new. */
export function entryHref(entry: Entry, lang: Lang, fallbackToPage = false): { href: string; external: boolean } | undefined {
  if (!entry.href) return fallbackToPage ? { href: href(lang, `/whats-new#${entry.key}`), external: false } : undefined;
  return { href: href(lang, entry.href), external: /^https?:/.test(entry.href) };
}
