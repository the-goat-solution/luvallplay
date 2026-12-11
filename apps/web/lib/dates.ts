import { clubLocale } from "./club-brand.ts";
import {
  CLUB_TIME_ZONE,
  BOOKING_CUTOFF_HOUR,
  BOOKING_WINDOW_DAYS,
  CASUAL_ONLY_DEFAULT_COURTS,
  MEMBERSHIP_DAY_DEFAULT_COURTS,
  DOW_TO_WEEKDAY,
  MEMBERSHIP_DAY_TO_DOW,
  type MembershipDay,
  type Weekday,
} from "./constants";

const DOW_TO_MEMBERSHIP_DAY: Partial<Record<number, MembershipDay>> = {};
for (const [day, dow] of Object.entries(MEMBERSHIP_DAY_TO_DOW) as [
  MembershipDay,
  number,
][]) {
  DOW_TO_MEMBERSHIP_DAY[dow] = day;
}


export function startOfDay(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

export function toDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function dateKeyToUTCms(key: string): number {
  const [y, m, d] = key.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

// Reads the current date/time as observed in the club's time zone, since
// bookings close at a wall-clock time (5PM) at the venue regardless of
// where the browser or server happens to be running.
/**
 * What the date functions need to know about a club. The default is the
 * built-in values; code that has the club's settings (lib/club.ts →
 * clubClock(), or useClub() in the browser) passes them.
 */
export type ClubClock = { timezone: string; bookingWindowDays: number; bookingCutoffHour: number };
export const DEFAULT_CLUB_CLOCK: ClubClock = {
  timezone: CLUB_TIME_ZONE,
  bookingWindowDays: BOOKING_WINDOW_DAYS,
  bookingCutoffHour: BOOKING_CUTOFF_HOUR,
};

export function getClubNow(now: Date, timezone: string = CLUB_TIME_ZONE): { dateKey: string; hour: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hour12: false,
  }).formatToParts(now);
  const map: Record<string, string> = {};
  for (const p of parts) map[p.type] = p.value;
  return {
    dateKey: `${map.year}-${map.month}-${map.day}`,
    hour: Number(map.hour) % 24,
  };
}

// The club-local calendar date (YYYY-MM-DD) an instant falls on — e.g. a
// Stripe payment's unix timestamp. A payment at 9am NZ time on the 1st is
// still the previous day in UTC; the club's books should say the 1st.
export function clubDateKeyForInstant(instant: Date, timezone: string = CLUB_TIME_ZONE): string {
  return getClubNow(instant, timezone).dateKey;
}

// Club-local "today" as a YYYY-MM-DD key, and whether the same-day booking
// cutoff has already passed. Exported so any server-side logic that needs to
// agree with the booking-cutoff rules (e.g. picking the next available play
// day for a new membership) uses the exact same notion of "today" — Postgres
// CURRENT_DATE is UTC-based and can disagree with this for roughly half of
// every NZ calendar day.
export function getClubToday(now: Date = new Date(), clock: ClubClock = DEFAULT_CLUB_CLOCK): {
  dateKey: string;
  cutoffPassed: boolean;
} {
  const club = getClubNow(now, clock.timezone);
  return {
    dateKey: club.dateKey,
    cutoffPassed: club.hour >= clock.bookingCutoffHour,
  };
}

// A Date at local midnight representing the club's current NZ calendar day
// — for date-only comparisons in client components (calendar "today"/"past"
// highlighting, month navigation). Never pass this into isBookable /
// isWithinBookingLock as `now` — it discards the time-of-day the cutoff
// check needs. Pass the real current Date for that instead.
export function getClubTodayDate(now: Date = new Date(), clock: ClubClock = DEFAULT_CLUB_CLOCK): Date {
  const { dateKey } = getClubToday(now, clock);
  const [y, m, d] = dateKey.split("-").map(Number);
  return new Date(y, m - 1, d);
}

// The NZ calendar date a Google Calendar event's `start` value falls on.
// `start` is either a bare YYYY-MM-DD (all-day event — already the right
// answer, use directly) or a full dateTime string with an offset (convert
// via the same club-timezone logic as getClubToday, rather than round-
// tripping through `new Date(...)` + local Date getters, which can shift a
// day depending on the server process's own timezone).
export function calendarEventDateKey(start: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(start)) return start;
  return getClubToday(new Date(start)).dateKey;
}

function bookingWindowDiffDays(sessionDate: Date, now: Date, timezone: string = CLUB_TIME_ZONE): number {
  const sessionKey = toDateKey(sessionDate);
  const club = getClubNow(now, timezone);
  return (dateKeyToUTCms(sessionKey) - dateKeyToUTCms(club.dateKey)) / 86400000;
}

// Bookable from BOOKING_WINDOW_DAYS before the session up until it starts on
// the day itself. `startTime` is the play day's start (the calendar event's
// start, an ISO string); a day with no start time on record falls back to the
// BOOKING_CUTOFF_HOUR (club local time).
export function isBookable(
  sessionDate: Date,
  today: Date = new Date(),
  clock: ClubClock = DEFAULT_CLUB_CLOCK,
  startTime?: string | Date | null,
): boolean {
  const diffDays = bookingWindowDiffDays(sessionDate, today, clock.timezone);
  if (diffDays < 0 || diffDays > clock.bookingWindowDays) return false;
  if (diffDays === 0) {
    const start = startTime ? new Date(startTime) : null;
    if (start && !Number.isNaN(start.getTime())) return today.getTime() < start.getTime();
    return getClubNow(today, clock.timezone).hour < clock.bookingCutoffHour;
  }
  return true;
}

// A session day that's visible on the calendar but not currently bookable
// (registration hasn't opened yet, or the same-day cutoff has passed).
export function isWithinBookingLock(
  sessionDate: Date,
  today: Date = new Date(),
  clock: ClubClock = DEFAULT_CLUB_CLOCK,
  startTime?: string | Date | null,
): boolean {
  const diffDays = bookingWindowDiffDays(sessionDate, today, clock.timezone);
  if (diffDays < 0) return false;
  return !isBookable(sessionDate, today, clock, startTime);
}

export function formatDateLong(d: Date, lang: "en" | "vi"): string {
  const monthsEn = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
  ];
  const monthsVi = [
    "tháng 1",
    "tháng 2",
    "tháng 3",
    "tháng 4",
    "tháng 5",
    "tháng 6",
    "tháng 7",
    "tháng 8",
    "tháng 9",
    "tháng 10",
    "tháng 11",
    "tháng 12",
  ];
  if (lang === "vi")
    return `${d.getDate()} ${monthsVi[d.getMonth()]} ${d.getFullYear()}`;
  return `${monthsEn[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}

export function formatEventTimeRange(
  start: string,
  end: string | null,
  timezone: string = CLUB_TIME_ZONE,
): string {
  const opts: Intl.DateTimeFormatOptions = {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: timezone,
  };
  const startLabel = new Intl.DateTimeFormat(clubLocale(), opts).format(
    new Date(start),
  );
  if (!end) return startLabel;
  const endLabel = new Intl.DateTimeFormat(clubLocale(), opts).format(new Date(end));
  return `${startLabel} – ${endLabel}`;
}

// The membership day (if any) the given YYYY-MM-DD date string falls on, or
// null for a casual-only day. Parses via local y/m/d components (not `new
// Date(dateKey)`, which parses as UTC midnight and can shift a day depending
// on the server process's timezone — see the DATE-parsing comment in
// lib/db.ts) so the result is correct regardless of server TZ.
export function getMembershipDayForDate(dateKey: string): MembershipDay | null {
  const [y, m, d] = dateKey.split("-").map(Number);
  const dow = new Date(y, m - 1, d).getDay();
  return DOW_TO_MEMBERSHIP_DAY[dow] ?? null;
}

// True if the given date is a membership day (Friday or Wednesday) rather
// than a casual-only day.
export function isMembershipDay(dateKey: string): boolean {
  return getMembershipDayForDate(dateKey) !== null;
}

// The default number of courts booked for a play day that doesn't yet have
// an admin override — day-specific on a membership day (see
// MEMBERSHIP_DAY_DEFAULT_COURTS), 1 on every other day (casual-only, lower
// expected turnout). Only applies to newly created session rows; existing
// rows keep whatever `courts` value they already have (see
// setCourtsForDate in lib/db.ts).
export function defaultCourtsForDate(dateKey: string): number {
  const day = getMembershipDayForDate(dateKey);
  return day ? MEMBERSHIP_DAY_DEFAULT_COURTS[day] : CASUAL_ONLY_DEFAULT_COURTS;
}

export function getDayName(d: Date, lang: "en" | "vi"): string {
  const en = [
    "Sunday",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
  ];
  const vi = [
    "Chủ Nhật",
    "Thứ Hai",
    "Thứ Ba",
    "Thứ Tư",
    "Thứ Năm",
    "Thứ Sáu",
    "Thứ Bảy",
  ];
  return lang === "vi" ? vi[d.getDay()] : en[d.getDay()];
}

// The weekday a YYYY-MM-DD date string falls on. Parses via local y/m/d
// components for the same server-TZ reason as getMembershipDayForDate.
export function getWeekdayForDate(dateKey: string): Weekday {
  const [y, m, d] = dateKey.split("-").map(Number);
  return DOW_TO_WEEKDAY[new Date(y, m - 1, d).getDay()];
}

// True if public sign-ups are paused for the weekday this date falls on.
export function isDatePaused(
  dateKey: string,
  pausedDays: readonly Weekday[],
): boolean {
  return pausedDays.includes(getWeekdayForDate(dateKey));
}
