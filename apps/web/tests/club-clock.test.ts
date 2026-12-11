// Phase 3 step 4: the booking clock is the club's (time zone, booking
// window, cut-off hour), not Three Wolves' built in.

import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_CLUB_CLOCK, clubDateKeyForInstant, formatEventTimeRange, getClubToday, isBookable, isWithinBookingLock, type ClubClock } from "../lib/dates.ts";
import { DEFAULT_PUBLIC_CLUB, clockOf, forBrowser, hourLabel, publicClub } from "../lib/club-public.ts";
import { DEFAULT_CLUB_CONFIG } from "../lib/club-config.ts";
import { projectedPeriodEndSql } from "../lib/db.ts";

const HANOI: ClubClock = { timezone: "Asia/Ho_Chi_Minh", bookingWindowDays: 14, bookingCutoffHour: 20 };
// 23 Nov 2026 10:30 UTC: 23:30 in Auckland, 17:30 in Hanoi.
const NOW = new Date("2026-11-23T10:30:00Z");
const day = (y: number, m: number, d: number) => new Date(y, m - 1, d);

test("the default clock is today's built-in values", () => {
  assert.deepEqual(DEFAULT_CLUB_CLOCK, { timezone: "Pacific/Auckland", bookingWindowDays: 30, bookingCutoffHour: 17 });
  assert.deepEqual(getClubToday(NOW), getClubToday(NOW, DEFAULT_CLUB_CLOCK));
  assert.deepEqual(getClubToday(NOW), { dateKey: "2026-11-23", cutoffPassed: true });
});

test("another club's clock gives another club's answers at the same instant", () => {
  assert.deepEqual(getClubToday(NOW, HANOI), { dateKey: "2026-11-23", cutoffPassed: false });
  // Same-day booking: closed in Auckland (past 5PM), open in Hanoi (before 8PM).
  assert.equal(isBookable(day(2026, 11, 23), NOW), false);
  assert.equal(isBookable(day(2026, 11, 23), NOW, HANOI), true);
  assert.equal(isWithinBookingLock(day(2026, 11, 23), NOW, HANOI), false);
  // The window: 20 days ahead is open for a 30-day club, not for a 14-day one.
  assert.equal(isBookable(day(2026, 12, 13), NOW), true);
  assert.equal(isBookable(day(2026, 12, 13), NOW, HANOI), false);
  assert.equal(isWithinBookingLock(day(2026, 12, 13), NOW, HANOI), true);
  // The club's calendar day of an instant.
  const lateUtc = new Date("2026-11-23T18:00:00Z");
  assert.equal(clubDateKeyForInstant(lateUtc), "2026-11-24");
  assert.equal(clubDateKeyForInstant(lateUtc, HANOI.timezone), "2026-11-24");
  assert.equal(clubDateKeyForInstant(new Date("2026-11-23T12:00:00Z"), HANOI.timezone), "2026-11-23");
  assert.notEqual(formatEventTimeRange("2026-11-23T06:00:00Z", null), formatEventTimeRange("2026-11-23T06:00:00Z", null, HANOI.timezone));
});

test("the browser's copy of the settings matches the server's", () => {
  assert.deepEqual(forBrowser(publicClub(DEFAULT_CLUB_CONFIG)), DEFAULT_PUBLIC_CLUB);
  assert.deepEqual(clockOf(DEFAULT_CLUB_CONFIG), DEFAULT_CLUB_CLOCK);
  assert.deepEqual([0, 9, 12, 17, 23].map(hourLabel), ["12AM", "9AM", "12PM", "5PM", "11PM"]);
});

test("membership cycle lengths go into SQL as whole numbers only", () => {
  assert.equal(projectedPeriodEndSql("$1"), projectedPeriodEndSql("$1", { monthly: 28, quarterly: 84 }));
  const other = projectedPeriodEndSql("$1", { monthly: 30, quarterly: 90 });
  assert.match(other, /THEN 90 ELSE 30 END/);
  assert.throws(() => projectedPeriodEndSql("$1", { monthly: 0, quarterly: 84 }));
  assert.throws(() => projectedPeriodEndSql("$1", { monthly: "28; DROP TABLE players" as unknown as number, quarterly: 84 }));
});

test("a time of day on a club date, in the club's zone: 8 AM is 8 AM in summer and in winter", async () => {
  const { clubDayInstant } = await import("../lib/shop-db.ts");
  const iso = (dateKey: string, tz: string) => clubDayInstant(dateKey, tz, 8).toISOString();
  // New Zealand summer (+13): what "T08:00:00+13:00" gave.
  assert.equal(iso("2026-12-04", "Pacific/Auckland"), "2026-12-03T19:00:00.000Z");
  // Winter (+12): the hard-coded +13 charged at 7 AM, an hour early.
  assert.equal(iso("2026-06-26", "Pacific/Auckland"), "2026-06-25T20:00:00.000Z");
  assert.notEqual(iso("2026-06-26", "Pacific/Auckland"), new Date("2026-06-26T08:00:00+13:00").toISOString());
  // Another club's 8 AM is its own.
  assert.equal(iso("2026-06-26", "Asia/Ho_Chi_Minh"), "2026-06-26T01:00:00.000Z");
  // The first charge of an auto-renewal uses it, not a typed offset.
  const source = (await import("node:fs")).readFileSync(new URL("../lib/membership-self-service.ts", import.meta.url), "utf8");
  assert.doesNotMatch(source, /T\d\d:\d\d(:\d\d)?[+-]\d\d:\d\d/, "no UTC offset typed into a date string");
  assert.match(source, /clubDayInstant\(assignment\.periodStart, \(await clubClock\(\)\)\.timezone, 8\)/);
});

test("the last minute of a club day, in any time zone and across daylight saving", async () => {
  const { endOfClubDay } = await import("../lib/shop-db.ts");
  const iso = (dateKey: string, tz: string) => endOfClubDay(dateKey, tz).toISOString();
  // New Zealand: +13 in summer, +12 in winter (what the old helper hard-coded).
  assert.equal(iso("2026-11-27", "Pacific/Auckland"), "2026-11-27T10:59:00.000Z");
  assert.equal(iso("2026-06-26", "Pacific/Auckland"), "2026-06-26T11:59:00.000Z");
  // The days the clocks change.
  assert.equal(iso("2026-09-27", "Pacific/Auckland"), "2026-09-27T10:59:00.000Z");
  assert.equal(iso("2026-04-05", "Pacific/Auckland"), "2026-04-05T11:59:00.000Z");
  // Other clubs: Hanoi (+7, no daylight saving), Sydney, and one west of UTC.
  assert.equal(iso("2026-11-27", "Asia/Ho_Chi_Minh"), "2026-11-27T16:59:00.000Z");
  assert.equal(iso("2026-11-27", "Australia/Sydney"), "2026-11-27T12:59:00.000Z");
  assert.equal(iso("2026-11-27", "America/Los_Angeles"), "2026-11-28T07:59:00.000Z");
  // Whatever the zone, that instant is still that club's day, and a minute later isn't.
  for (const tz of ["Pacific/Auckland", "Asia/Ho_Chi_Minh", "Australia/Sydney", "America/Los_Angeles", "UTC"]) {
    for (const day of ["2026-04-05", "2026-09-27", "2026-12-31", "2027-01-01"]) {
      const end = endOfClubDay(day, tz);
      assert.equal(clubDateKeyForInstant(end, tz), day, `${day} ${tz}`);
      assert.notEqual(clubDateKeyForInstant(new Date(end.getTime() + 60_000), tz), day, `${day} ${tz} + 1 min`);
    }
  }
});

test("the page data sent to every browser carries no bank account", async () => {
  const { forBrowser, publicClub: pc } = await import("../lib/club-public.ts");
  const { DEFAULT_CLUB_CONFIG } = await import("../lib/club-config.ts");
  const full = pc({ ...DEFAULT_CLUB_CONFIG, bankAccountName: "SOME CLUB INC", bankAccountNumber: "12-3456-7890123-00" });
  assert.equal(full.brand.bankAccountNumber, "12-3456-7890123-00");
  const sent = JSON.stringify(forBrowser(full));
  assert.equal(sent.includes("12-3456-7890123-00"), false);
  assert.equal(sent.includes("SOME CLUB INC"), false);
  assert.equal(JSON.stringify(DEFAULT_PUBLIC_CLUB).includes("01-0798"), false);
});

// Same-day booking stays open until the play day starts (not a fixed hour).
import { isBookable as isBookableUntilStart } from "../lib/dates.ts";
test("same-day booking closes at the play day's start time, not the cutoff hour", () => {
  const day = new Date(2031, 5, 6);
  const start = "2031-06-06T09:00:00.000Z"; // 21:00 in Pacific/Auckland
  const clock = { timezone: "Pacific/Auckland", bookingWindowDays: 30, bookingCutoffHour: 17 };
  // 19:00 Auckland: past the 17:00 cutoff, but the day hasn't started.
  assert.equal(isBookableUntilStart(day, new Date("2031-06-06T07:00:00.000Z"), clock, start), true);
  // 21:30 Auckland: started.
  assert.equal(isBookableUntilStart(day, new Date("2031-06-06T09:30:00.000Z"), clock, start), false);
  // No start time on record: the old cutoff hour applies.
  assert.equal(isBookableUntilStart(day, new Date("2031-06-06T07:00:00.000Z"), clock, null), false);
});
