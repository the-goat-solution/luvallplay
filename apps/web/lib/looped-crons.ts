// The scheduled jobs that run once per club of the region, each as that club
// and only where that club has the job's module on (lib/tenant-context.ts
// forEachClub). With several clubs per deployment (MULTI_CLUB) the request
// proxy leaves their module gate to that loop, so the deployment's own club's
// switch doesn't decide for the other clubs (build plan, lane T, H2's open
// item). Any job not listed keeps the proxy's gate. tests/multi-club.test.ts
// checks that each listed route calls forEachClub.
export const LOOPED_CRONS: ReadonlySet<string> = new Set([
  "/api/cron/headcount-alerts",
  "/api/cron/housekeeping",
  "/api/cron/ladder",
  "/api/cron/membership-reminders",
  "/api/cron/ratings",
  "/api/cron/roster-attendance",
  "/api/cron/send-roster",
  "/api/cron/shop-upkeep",
  "/api/cron/sync-calendar",
  "/api/cron/sync-finance",
  "/api/cron/webhook-retries",
  "/api/cron/weekly-recap",
]);
