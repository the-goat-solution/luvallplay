// The compute diet (docs/superpowers/plans/2026-12-21-database-compute-diet.md):
// what keeps crawlers, calendar apps and page renders from waking the database.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseUnavailableDuringRender, keepLastGoodPage } from "../lib/page-guard.ts";
import { breakerFor, resetBreakers } from "../lib/db-breaker.ts";
import { dailyRefreshCall, moderationRunDue } from "../lib/moderation/next-due.ts";
import { CRON_JOBS } from "../lib/cron.ts";

const root = path.resolve(import.meta.dirname, "..");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");

test("the home page is built at most every 6 hours, and purged by the edits that change it", () => {
  const page = read("app/page.tsx");
  const revalidate = Number(/export const revalidate = (\d+);/.exec(page)?.[1]);
  assert.ok(revalidate >= 6 * 3600, `revalidate is ${revalidate}`);
  assert.match(page, /const render = watchRender\(\);/);
  assert.match(page, /render\.check\(\);/);
  // Each place that changes what the home page shows purges it.
  for (const file of [
    "app/admin/(console)/settings/page.tsx",
    "app/admin/(console)/play-days/schedule/page.tsx",
    "app/admin/(console)/photos/page.tsx",
    "app/admin/(console)/settings/modules/page.tsx",
    "app/api/revalidate/route.ts",
    "lib/photos-service.ts",
    "app/api/cron/app-cutover/route.ts",
  ]) {
    assert.match(read(file), /revalidatePath\("\/"/, file);
  }
  // The teaser's board is tagged, so a change to the points purges the page too.
  assert.match(read("lib/leaderboard-data.ts"), /tags: \["leaderboard"\]/);
});

test("a page render never starts the points sync (written work in a crawler's request)", () => {
  assert.match(read("lib/leaderboard-data.ts"), /getPointsBoard\(source, range, undefined, \{ skipSync: true \}\)/);
  assert.match(read("lib/arena-db.ts"), /const world = await loadWorld\(\{ skipSync \}\);/);
});

test("the public calendar feed is answered by the CDN for hours", () => {
  const route = read("app/api/sessions/calendar.ics/route.ts");
  const header = /"Cache-Control": "([^"]+)"/.exec(route)?.[1] ?? "";
  const sMaxAge = Number(/s-maxage=(\d+)/.exec(header)?.[1]);
  assert.ok(sMaxAge >= 3600, header);
  assert.match(header, /^public,/);
  assert.match(header, /stale-while-revalidate=\d+/);
});

test("keepLastGoodPage: throws (the cached copy stays) only in production, after the database failed during the render", () => {
  resetBreakers();
  const started = Date.now();
  const prod = { NODE_ENV: "production" };
  keepLastGoodPage(started, prod);
  breakerFor("postgres://render").noteFailure(new Error("Connection terminated unexpectedly"));
  assert.throws(() => keepLastGoodPage(started, prod), DatabaseUnavailableDuringRender);
  // At build time there is no earlier copy to keep: the page is built from what there is.
  keepLastGoodPage(started, { ...prod, NEXT_PHASE: "phase-production-build" });
  keepLastGoodPage(started, { NODE_ENV: "development" });
  // A failure before this render started doesn't count.
  keepLastGoodPage(Date.now() + 1, prod);
  resetBreakers();
});

test("the deadlines job runs only when something is due, and when the cache can't say", () => {
  const now = new Date("2026-12-21T10:00:00Z");
  assert.equal(moderationRunDue(null, now), false, "nothing open");
  assert.equal(moderationRunDue(undefined, now), true, "the cache couldn't answer: run, as before");
  assert.equal(moderationRunDue("2026-12-21T10:00:00.000Z", now), true);
  assert.equal(moderationRunDue("2026-12-21T09:00:00.000Z", now), true, "overdue (an email that failed is retried)");
  assert.equal(moderationRunDue("2026-12-21T10:00:01.000Z", now), false);
  assert.equal(moderationRunDue("garbage", now), true);
  // Once a day, the 18:30 UTC call drops the cached moment so the 19:00 call (in the daily window) works it out again.
  assert.equal(dailyRefreshCall(new Date("2026-12-21T18:30:04Z")), true);
  for (const t of ["2026-12-21T18:00:03Z", "2026-12-21T19:00:00Z", "2026-12-21T06:30:00Z"]) assert.equal(dailyRefreshCall(new Date(t)), false, t);
  const route = read("app/api/cron/moderation-deadlines/route.ts");
  assert.match(route, /tags: \[MODERATION_DUE_TAG\]/);
  assert.match(read("lib/moderation/reports.ts"), /dropModerationDue\(\);/);
});

/** Minutes of the UTC day a "M H * * *" schedule fires at, or null for any other shape. */
function dailyMinute(schedule: string): number | null {
  const m = /^(\d+) (\d+) \* \* \*$/.exec(schedule);
  return m ? Number(m[2]) * 60 + Number(m[1]) : null;
}

test("the daily jobs share two short windows of the database's day, not ten separate wakes", () => {
  const daily = CRON_JOBS.map((j) => ({ id: j.id, at: dailyMinute(j.schedule) })).filter((j): j is { id: string; at: number } => j.at !== null);
  // Every job but the frequent two is daily.
  assert.deepEqual(CRON_JOBS.filter((j) => dailyMinute(j.schedule) === null).map((j) => j.id).sort(), ["moderation-deadlines", "weekly-recap"]);
  const morning = daily.filter((j) => j.at >= 18 * 60 + 50 && j.at <= 19 * 60 + 15);
  const afternoon = daily.filter((j) => j.at >= 2 * 60 + 50 && j.at <= 3 * 60 + 5);
  assert.equal(morning.length + afternoon.length, daily.length, JSON.stringify(daily));
  assert.deepEqual(afternoon.map((j) => j.id).sort(), ["send-roster", "sync-calendar"], "the calendar is synced just before the roster email");
  const sync = daily.find((j) => j.id === "sync-calendar")!.at;
  assert.ok(sync < daily.find((j) => j.id === "send-roster")!.at);
  // The two that people notice keep their place in the New Zealand morning.
  assert.equal(daily.find((j) => j.id === "membership-reminders")!.at, 19 * 60);
  // The recap: every two hours on Sundays and Mondays (UTC), not every hour of the week.
  assert.equal(CRON_JOBS.find((j) => j.id === "weekly-recap")!.schedule, "35 */2 * * 0,1");
  // The nightly backup (GitHub) starts the morning window.
  const backup = fs.readFileSync(path.join(root, "../../.github/workflows/db-backup.yml"), "utf8");
  assert.match(backup, /- cron: "50 18 \* \* \*"/);
});
