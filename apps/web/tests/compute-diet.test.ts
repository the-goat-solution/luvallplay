// The compute diet (docs/superpowers/plans/2026-12-21-database-compute-diet.md):
// what keeps crawlers, calendar apps and page renders from waking the database.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseUnavailableDuringRender, keepLastGoodPage } from "../lib/page-guard.ts";
import { breakerFor, resetBreakers } from "../lib/db-breaker.ts";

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
