// The weeks the recap is about, and when a club's recap is due (build sheet
// item 2.5). Pure: the caller reads the club's clock (lib/dates.ts) and passes
// the local date and hour in.
//
// A week is Monday to Sunday, the same week the ratings use for a rating period
// (packages/core/src/rating/periods.ts), and the key that makes a recap
// once-only per club is that week's ISO 8601 key ("2026-W50"): one row per club
// and key in the database, so a retry, a second run of the job or two runs at
// once cannot post it twice.

const DAY_MS = 86_400_000;

export type RecapWeek = {
  /** The Monday, YYYY-MM-DD. */
  start: string;
  /** The Sunday, YYYY-MM-DD. */
  end: string;
  /** ISO 8601 week, "2026-W50": the once-only key. */
  key: string;
};

function dayNumber(date: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) throw new Error(`Not a date: ${date}`);
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const back = new Date(ms);
  if (back.getUTCFullYear() !== Number(m[1]) || back.getUTCMonth() !== Number(m[2]) - 1 || back.getUTCDate() !== Number(m[3])) throw new Error(`Not a date: ${date}`);
  return Math.round(ms / DAY_MS);
}

const dateOf = (day: number): string => new Date(day * DAY_MS).toISOString().slice(0, 10);

/** 0 for Monday … 6 for Sunday. */
function weekday(day: number): number {
  // Day 0 is Thursday 1 January 1970.
  return (((day + 3) % 7) + 7) % 7;
}

/** The ISO 8601 week a date is in. The week belongs to the year of its Thursday. */
export function isoWeekKey(date: string): string {
  const day = dayNumber(date);
  const thursday = day - weekday(day) + 3;
  const year = new Date(thursday * DAY_MS).getUTCFullYear();
  const jan1 = Math.round(Date.UTC(year, 0, 1) / DAY_MS);
  const week = Math.floor((thursday - jan1) / 7) + 1;
  return `${year}-W${String(week).padStart(2, "0")}`;
}

/** The Monday-to-Sunday week a date is in. */
export function weekOf(date: string): RecapWeek {
  const day = dayNumber(date);
  const monday = day - weekday(day);
  return { start: dateOf(monday), end: dateOf(monday + 6), key: isoWeekKey(date) };
}

/** Sunday evening: from this hour (club time) the week's recap is due. */
export const RECAP_FROM_HOUR = 18;
/** Monday morning: until this hour (club time) a recap that was missed on Sunday is still made, for the week that just ended. */
export const RECAP_UNTIL_HOUR = 6;

/**
 * The week whose recap is due at this club-local moment, or null. Due from
 * Sunday 18:00 until Monday 06:00 club time: twelve hours in which the hourly
 * job can retry after a failure. Outside it nothing is posted, so a recap is
 * never written for a week long gone (the ratings' open week is still open
 * until Wednesday, so what it reads is still the week's own numbers).
 */
export function recapDue(local: { date: string; hour: number }): RecapWeek | null {
  const day = dayNumber(local.date);
  if (!Number.isInteger(local.hour) || local.hour < 0 || local.hour > 23) throw new Error(`Not an hour: ${local.hour}`);
  const dow = weekday(day);
  if (dow === 6 && local.hour >= RECAP_FROM_HOUR) return weekOf(local.date);
  if (dow === 0 && local.hour < RECAP_UNTIL_HOUR) return weekOf(dateOf(day - 1));
  return null;
}

/** The widest offsets from UTC a time zone has (UTC-12:00 to UTC+14:00), in minutes. */
const OFFSETS_MIN = -12 * 60;
const OFFSETS_MAX = 14 * 60;

/**
 * Whether a recap is due somewhere on earth right now: recapDue() is true in
 * at least one time zone (any offset from UTC-12 to UTC+14, in quarter
 * hours). In UTC that is Sunday 04:00 to Monday 18:00: the rest of the week
 * the recap job knows without its database that no club can be due (the
 * compute diet). Whole-hour local time is what recapDue reads, so a zone with
 * a :30 or :45 offset is covered by the quarter-hour steps.
 */
export function recapDueSomewhere(now: Date): boolean {
  for (let offset = OFFSETS_MIN; offset <= OFFSETS_MAX; offset += 15) {
    const local = new Date(now.getTime() + offset * 60_000);
    if (recapDue({ date: local.toISOString().slice(0, 10), hour: local.getUTCHours() })) return true;
  }
  return false;
}
