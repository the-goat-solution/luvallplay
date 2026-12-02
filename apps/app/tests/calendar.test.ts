// Home's Play calendar (screens/me/calendar.ts): where a person stands on a day, the actions it offers, the month
// strip's weeks and the keys that move through it.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { addDays, chosenDay, dayActions, dayStatus, firstDayOf, firstPlayDay, going, keyMove, longDay, monthName, narrowWeekday, stripWeeks, upcoming, weekMonth, weekOf } from "../src/screens/me/calendar.ts";

const day = (over: Partial<Parameters<typeof dayStatus>[0]> = {}) => ({ date: "2026-12-09", spots: 6, closed: false, paused: false, bookable: true, included: false, absent: false, booked: false, ...over });

describe("a day's status", () => {
  test("theirs first (booked, included, or said they can't come), then why it can't be booked, else open", () => {
    assert.equal(dayStatus(day({ booked: true })), "booked");
    assert.equal(dayStatus(day({ included: true })), "included");
    assert.equal(dayStatus(day({ included: true, absent: true })), "absent");
    assert.equal(dayStatus(day({ paused: true })), "paused");
    assert.equal(dayStatus(day({ closed: true })), "closed");
    assert.equal(dayStatus(day({ bookable: false })), "later");
    assert.equal(dayStatus(day({ spots: 0 })), "full");
    assert.equal(dayStatus(day()), "open");
  });
  test("going: a membership day not said no to, or a booked spot (a filled dot)", () => {
    assert.equal(going(day({ included: true })), true);
    assert.equal(going(day({ booked: true })), true);
    assert.equal(going(day({ included: true, absent: true })), false);
    assert.equal(going(day()), false);
  });
});

describe("a day's actions", () => {
  test("only what makes sense: Book on an open day, Can't make it on theirs, its undo once said; Directions with a place; Add to calendar with the club's site", () => {
    assert.deepEqual(dayActions({ ...day(), location: "Pioneer Stadium" }, { webUrl: "https://club.example" }), ["book", "map", "calendar"]);
    assert.deepEqual(dayActions({ ...day({ included: true }), location: " " }), ["cant"]);
    assert.deepEqual(dayActions(day({ included: true, absent: true })), ["can"]);
    assert.deepEqual(dayActions(day({ booked: true })), [], "a booked spot is paid: nothing to change here");
    assert.deepEqual(dayActions(day({ spots: 0 })), []);
  });
});

describe("the month strip", () => {
  test("days and weeks across a month's and a year's end", () => {
    assert.equal(addDays("2026-12-31", 1), "2027-01-01");
    assert.equal(addDays("2027-03-01", -1), "2027-02-28");
  });
  test("whole weeks from today's to the last play day's, at least five, starting on the person's first day of the week", () => {
    const monday = stripWeeks("2026-12-02", "2027-01-08", 1);
    assert.equal(monday[0][0], "2026-11-30", "Monday");
    assert.equal(monday.length, 6);
    assert.equal(monday.at(-1)![6], "2027-01-10");
    for (const w of monday) assert.equal(w.length, 7);
    const sunday = stripWeeks("2026-12-02", null, 0);
    assert.equal(sunday[0][0], "2026-11-29", "Sunday");
    assert.equal(sunday.length, 5);
    assert.equal(weekOf(monday, "2026-12-09"), 1);
    assert.equal(weekOf(monday, "2027-02-01"), -1);
  });
  test("a week is named by the month most of its days are in", () => {
    assert.equal(weekMonth(["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"]), "2026-12");
    assert.equal(weekMonth(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]), "2026-12");
  });
  test("the week starts where the person lives: Monday in New Zealand and Vietnam, Sunday in the United States", () => {
    assert.equal(firstDayOf("en-NZ"), 1);
    assert.equal(firstDayOf("vi-VN"), 1);
    assert.equal(firstDayOf("en-US"), 0);
  });
  test("it opens on the next play day from today, else today", () => {
    assert.equal(firstPlayDay(["2026-12-11", "2026-12-04", "2026-11-27"], "2026-12-02"), "2026-12-04");
    assert.equal(firstPlayDay([], "2026-12-02"), "2026-12-02");
  });
  test("arrow keys move a day or a week; Home and End go to the week's ends; other keys do nothing", () => {
    const week = ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"];
    assert.equal(keyMove("ArrowRight", "2026-12-06", week), "2026-12-07");
    assert.equal(keyMove("ArrowLeft", "2026-12-01", week), "2026-11-30");
    assert.equal(keyMove("ArrowDown", "2026-12-02", week), "2026-12-09");
    assert.equal(keyMove("ArrowUp", "2026-12-09", week), "2026-12-02");
    assert.equal(keyMove("Home", "2026-12-03", week), "2026-11-30");
    assert.equal(keyMove("End", "2026-12-03", week), "2026-12-06");
    assert.equal(keyMove("Enter", "2026-12-03", week), null);
  });
  test("a day's full name, as a screen reader hears it, with no shift across time zones", () => {
    assert.equal(longDay("2026-12-09", "en-NZ"), "Wednesday, 9 December");
    assert.equal(longDay("2026-12-09", "en-NZ", true), "Wednesday, 9 December 2026");
  });
});

describe("the list", () => {
  test("the next five play days from today", () => {
    const rows = ["2026-11-27", "2026-12-02", "2026-12-04", "2026-12-09", "2026-12-11", "2026-12-16", "2026-12-18"].map((date) => ({ day: { date } }));
    assert.deepEqual(upcoming(rows, () => "2026-12-02", 5).map((r) => r.day.date), ["2026-12-02", "2026-12-04", "2026-12-09", "2026-12-11", "2026-12-16"]);
  });
  test("each club's days from that club's own today (a club a day ahead has already played its day)", () => {
    const rows = [{ club: "nz", day: { date: "2026-12-02" } }, { club: "us", day: { date: "2026-12-01" } }, { club: "nz", day: { date: "2026-12-04" } }];
    const today = (r: { club: string }) => (r.club === "nz" ? "2026-12-03" : "2026-12-01");
    assert.deepEqual(upcoming(rows, today, 5).map((r) => `${r.club}:${r.day.date}`), ["us:2026-12-01", "nz:2026-12-04"]);
  });
});

describe("the chosen day", () => {
  test("stays as chosen; after midnight a past choice moves to the next play day from today", () => {
    assert.equal(chosenDay("2026-12-09", ["2026-12-04", "2026-12-09"], "2026-12-03"), "2026-12-09");
    assert.equal(chosenDay("2026-12-02", ["2026-12-04", "2026-12-09"], "2026-12-03"), "2026-12-04");
    assert.equal(chosenDay("2026-12-02", [], "2026-12-03"), "2026-12-03");
  });
  test("weekday initials and month names, one formatter per language", () => {
    assert.equal(narrowWeekday("2026-12-07", "en-NZ"), "M");
    assert.equal(monthName("2026-12", "en-NZ"), "December");
    assert.equal(monthName("2026-12", "vi-VN"), "Tháng 12");
  });
});
