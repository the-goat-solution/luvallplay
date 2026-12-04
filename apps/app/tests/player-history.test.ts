// Me's history: the latest few, all of them on the History page, newest first, by month (screens/player/history.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { byMonth, HISTORY_PREVIEW, playHistory } from "../src/screens/player/history.ts";

const rr = (date: string) => ({ date, points: 3, wins: 2, losses: 1, placing: 1, teams: 4 });
const stats = { attendedDates: ["2026-10-02", "2026-11-20", "2026-12-01", "2026-12-01"], rrHistory: [rr("2026-12-01"), rr("2026-09-15")] };

test("every play day once, newest first, with its round robin when there was one", () => {
  const all = playHistory(stats);
  assert.deepEqual(all.map((e) => e.date), ["2026-12-01", "2026-11-20", "2026-10-02", "2026-09-15"]);
  assert.equal(all[0].rr?.points, 3);
  assert.equal(all[1].rr, undefined);
});

test("the preview is the latest few of the same list", () => {
  const dates = Array.from({ length: 12 }, (_, i) => `2026-11-${String(i + 1).padStart(2, "0")}`);
  const all = playHistory({ attendedDates: dates, rrHistory: [] });
  assert.equal(all.length, 12);
  const few = playHistory({ attendedDates: dates, rrHistory: [] }, HISTORY_PREVIEW);
  assert.equal(few.length, HISTORY_PREVIEW);
  assert.deepEqual(few, all.slice(0, HISTORY_PREVIEW));
  assert.equal(few[0].date, "2026-11-12");
});

test("grouped by month, in order", () => {
  const groups = byMonth(playHistory(stats));
  assert.deepEqual(groups.map((g) => [g.month, g.entries.length]), [["2026-12", 1], ["2026-11", 1], ["2026-10", 1], ["2026-09", 1]]);
  assert.deepEqual(byMonth([]), []);
});
