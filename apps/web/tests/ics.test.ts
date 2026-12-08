// Play days as a calendar file (lib/ics.ts): the club's feed and one play day
// for "Add to calendar", and the player's own feed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { foldLine, icsDate, icsText, playDaysIcs } from "../lib/ics.ts";

test("dates and text are written as the format asks", () => {
  assert.equal(icsDate("2026-12-04T10:30:00.000Z"), "20261204T103000Z");
  assert.equal(icsText("Hall 2; court A, B\\C\nback"), "Hall 2\\; court A\\, B\\\\C\\nback");
});

test("long lines are folded at 75 octets, never inside a character", () => {
  const line = `LOCATION:${"Nhà thi đấu ".repeat(12)}`;
  const folded = foldLine(line);
  for (const part of folded.split("\r\n")) assert.ok(new TextEncoder().encode(part).length <= 75, part);
  assert.equal(folded.split("\r\n ").join(""), line);
});

test("a timed play day and an all-day one", () => {
  const ics = playDaysIcs({
    days: [
      { date: "2026-12-04", start: "2026-12-04T11:00:00.000Z", end: "2026-12-04T13:00:00.000Z", location: "Hall, 2" },
      { date: "2026-12-11" },
    ],
    name: "Wolves play days",
    prodId: "-//Wolves//Club play days//EN",
    summary: "Wolves play day",
    uid: (d) => `${d.date}-club@wolves`,
    refresh: true,
    now: new Date("2026-12-01T00:00:00Z"),
  });
  const lines = ics.split("\r\n");
  assert.equal(lines[0], "BEGIN:VCALENDAR");
  assert.ok(ics.endsWith("END:VCALENDAR\r\n"));
  assert.ok(lines.includes("DTSTART:20261204T110000Z"));
  assert.ok(lines.includes("DTEND:20261204T130000Z"));
  assert.ok(lines.includes("LOCATION:Hall\\, 2"));
  assert.ok(lines.includes("DTSTART;VALUE=DATE:20261211"));
  assert.ok(lines.includes("DTEND;VALUE=DATE:20261212"));
  assert.ok(lines.includes("UID:2026-12-04-club@wolves"));
  assert.ok(lines.includes("REFRESH-INTERVAL;VALUE=DURATION:PT6H"));
  assert.equal(lines.filter((l) => l === "BEGIN:VEVENT").length, 2);
});

test("one play day isn't a feed: no refresh interval", () => {
  const ics = playDaysIcs({ days: [{ date: "2026-12-04" }], name: "x", prodId: "x", summary: "x", uid: () => "x" });
  assert.ok(!ics.includes("REFRESH-INTERVAL"));
});
