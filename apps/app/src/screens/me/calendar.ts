// The Play calendar's pure parts (PlayCalendar.tsx, the play day's page):
// club days as YYYY-MM-DD keys, the weeks of the month strip, what a play
// day is to this person (its status), and which actions it offers. No React,
// no API: tested on their own (tests/calendar.test.ts).

/** What the calendar needs of a play day (the API's PlayDay has it all). */
export type DayLike = { date: string; spots: number; closed: boolean; paused: boolean; bookable: boolean; included: boolean; absent: boolean; booked: boolean };

/** A day's place for this person, one word: its chip, its dot and its actions follow from it. */
export type DayStatus = "included" | "booked" | "absent" | "open" | "full" | "closed" | "paused" | "later";

export function dayStatus(d: DayLike): DayStatus {
  if (d.booked) return "booked";
  if (d.included) return d.absent ? "absent" : "included";
  if (d.paused) return "paused";
  if (d.closed) return "closed";
  if (!d.bookable) return "later";
  return d.spots > 0 ? "open" : "full";
}

/** They're going: a membership day they haven't said no to, or a booked spot (a filled dot). */
export const going = (d: DayLike): boolean => dayStatus(d) === "included" || dayStatus(d) === "booked";

/** The actions a day offers, in the sheet's order: only those that make sense for it. */
export type DayAction = "book" | "cant" | "can" | "map" | "calendar";

export function dayActions(d: DayLike & { location?: string | null }, { webUrl }: { webUrl?: string | null } = {}): DayAction[] {
  const s = dayStatus(d);
  return [
    ...(s === "open" ? (["book"] as const) : []),
    ...(s === "included" ? (["cant"] as const) : []),
    ...(s === "absent" ? (["can"] as const) : []),
    ...(d.location?.trim() ? (["map"] as const) : []),
    ...(webUrl ? (["calendar"] as const) : []),
  ];
}

/** A club day `n` days on ("2026-12-31" + 1 = "2027-01-01"). */
export function addDays(key: string, n: number): string {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** 0 = Sunday … 6 = Saturday. */
export const weekdayOf = (key: string): number => new Date(`${key}T00:00:00Z`).getUTCDay();

// Where the week starts on Sunday (as in the United States); elsewhere Monday, as in New Zealand and Vietnam.
const SUNDAY_FIRST = /-(US|CA|MX|BR|JP|KR|TW|HK|PH|IL|IN|ZA|AU)$/i;

/** The first day of the week where the person lives: what the browser knows, else by country. */
export function firstDayOf(locale: string): 0 | 1 {
  try {
    const l = new Intl.Locale(locale) as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } };
    const first = (l.getWeekInfo?.() ?? l.weekInfo)?.firstDay;
    if (first === 7) return 0;
    if (first === 1) return 1;
  } catch {
    // An old browser: by country below.
  }
  return SUNDAY_FIRST.test(locale) ? 0 : 1;
}

/**
 * The month strip's weeks: whole weeks, from the one with today in it to the
 * one with the last play day (at least five), each seven days in order.
 */
export function stripWeeks(today: string, lastDay: string | null, firstDay: 0 | 1, minWeeks = 5): string[][] {
  const start = addDays(today, -((weekdayOf(today) - firstDay + 7) % 7));
  const end = lastDay && lastDay > today ? lastDay : today;
  const weeks: string[][] = [];
  for (let from = start; weeks.length < minWeeks || from <= end; from = addDays(from, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, i) => addDays(from, i)));
  }
  return weeks;
}

/** The week a day is in, or -1. */
export const weekOf = (weeks: readonly string[][], key: string): number => weeks.findIndex((w) => w[0] <= key && key <= w[6]);

/** The month a week is named by: the one most of its days are in (its fourth day's). */
export const weekMonth = (week: readonly string[]): string => week[3].slice(0, 7);

/** The day the strip opens on: the first from today with a play day, else today. */
export function firstPlayDay(dates: readonly string[], today: string): string {
  return [...dates].sort().find((d) => d >= today) ?? today;
}

/** Where an arrow key goes from a day: a day back or on, a week back or on, the week's ends; null for other keys. */
export function keyMove(key: string, at: string, week: readonly string[]): string | null {
  if (key === "ArrowLeft") return addDays(at, -1);
  if (key === "ArrowRight") return addDays(at, 1);
  if (key === "ArrowUp") return addDays(at, -7);
  if (key === "ArrowDown") return addDays(at, 7);
  if (key === "Home") return week[0];
  if (key === "End") return week[6];
  return null;
}

/** "Wednesday 9 December" (with the year: "Wednesday 9 December 2026"), a club day formatted as UTC (no shift). */
export function longDay(key: string, locale: string, withYear = false): string {
  return dateFormat(locale, withYear ? "longYear" : "long").format(utcDay(key));
}

// One formatter per language and way of writing (a week's strip writes about fifty labels at a time; making a
// formatter is the costly part). Club days are written as UTC (no shift); times in the club's own zone.
const DATE_OPTIONS = {
  long: { weekday: "long", day: "numeric", month: "long" },
  longYear: { weekday: "long", day: "numeric", month: "long", year: "numeric" },
  narrow: { weekday: "narrow" },
  month: { month: "long" },
} as const satisfies Record<string, Intl.DateTimeFormatOptions>;
const formats = new Map<string, Intl.DateTimeFormat>();
function cached(key: string, make: () => Intl.DateTimeFormat): Intl.DateTimeFormat {
  let f = formats.get(key);
  if (!f) formats.set(key, (f = make()));
  return f;
}
const utcDay = (key: string) => new Date(`${key}T00:00:00Z`);
export const dateFormat = (locale: string, kind: keyof typeof DATE_OPTIONS) => cached(`${locale}|${kind}`, () => new Intl.DateTimeFormat(locale, { timeZone: "UTC", ...DATE_OPTIONS[kind] }));

/** "M" for a club day's weekday, as the strip heads its columns. */
export const narrowWeekday = (key: string, locale: string): string => dateFormat(locale, "narrow").format(utcDay(key));
/** "December" for a month ("2026-12"). */
export const monthName = (month: string, locale: string): string => dateFormat(locale, "month").format(utcDay(`${month}-01`));

/** "7:00 – 9:00 pm": a session's times written once where they share it (a row's room on a small phone), in the club's time zone; "" without a start. */
export function shortRange(start: string | null, end: string | null, locale: string, timeZone: string): string {
  if (!start) return "";
  const f = cached(`${locale}|${timeZone}|time`, () => new Intl.DateTimeFormat(locale, { timeZone, hour: "numeric", minute: "2-digit" }));
  return end ? f.formatRange(new Date(start), new Date(end)) : f.format(new Date(start));
}

/** The next `n` play days, each from its own club's today (clubs in different time zones), in order. */
export function upcoming<R extends { day: { date: string } }>(rows: readonly R[], todayOf: (row: R) => string, n: number): R[] {
  return rows.filter((r) => r.day.date >= todayOf(r)).slice(0, n);
}

/** The day the strip shows chosen: the one chosen, unless the night has made it the past (then the next play day from today). */
export const chosenDay = (selected: string, dates: readonly string[], today: string): string => (selected >= today ? selected : firstPlayDay(dates, today));
