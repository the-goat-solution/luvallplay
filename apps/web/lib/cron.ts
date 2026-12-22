// Scheduled jobs behind one interface (build plan §6.9; Phase 3 step 6).
//
// A job is a route that a scheduler calls with a secret. Which scheduler is
// the region's business:
//
//   Sydney (Vercel)      vercel.json "crons": Vercel Cron calls the path and
//                        sends "Authorization: Bearer $CRON_SECRET".
//   Hanoi (Kubernetes)   CronJobs that curl the same paths with the same
//                        header: scripts/cron/k8s.mjs prints the manifests.
//
// This list is the source of truth. tests/cron.test.ts fails when
// vercel.json, the route files, the module ownership table and this list
// disagree, so a job can't exist for one scheduler and not the other.

export type CronJob = {
  /** Stable name: the Kubernetes CronJob's name. */
  id: string;
  /** The route the scheduler calls (GET). */
  path: string;
  /** Five-field cron expression, UTC. */
  schedule: string;
  /** What it does, for the manifest and the runbook. */
  purpose: string;
};

export const CRON_JOBS: readonly CronJob[] = [
  { id: "sync-calendar", path: "/api/cron/sync-calendar", schedule: "55 2 * * *", purpose: "Play days from the club's calendar" },
  { id: "send-roster", path: "/api/cron/send-roster", schedule: "0 3 * * *", purpose: "Today's roster email, and the daily shadow-read record" },
  { id: "sync-finance", path: "/api/cron/sync-finance", schedule: "4 19 * * *", purpose: "Payments into the ledger" },
  { id: "headcount-alerts", path: "/api/cron/headcount-alerts", schedule: "52 18 * * *", purpose: "Low or full headcount alerts" },
  { id: "membership-reminders", path: "/api/cron/membership-reminders", schedule: "0 19 * * *", purpose: "Play-day and renewal reminders" },
  { id: "roster-attendance", path: "/api/cron/roster-attendance", schedule: "54 18 * * *", purpose: "Play days counted from past rosters" },
  { id: "shop-upkeep", path: "/api/cron/shop-upkeep", schedule: "56 18 * * *", purpose: "Shop reservation reminders and lapsed holds" },
  { id: "webhook-retries", path: "/api/cron/webhook-retries", schedule: "58 18 * * *", purpose: "Failed outgoing webhooks, retried" },
  { id: "ratings", path: "/api/cron/ratings", schedule: "2 19 * * *", purpose: "Skill ratings: verified games into the ledger, the week frozen, ratings rebuilt (only where Skill ratings is on)" },
  { id: "weekly-recap", path: "/api/cron/weekly-recap", schedule: "35 */2 * * 0,1", purpose: "Each club's weekly recap post, at the end of the week in the club's time zone (every two hours over the two UTC days the window can fall on; no database outside it) (only where Community and Skill ratings are on and the club switched it on)" },
  { id: "moderation-deadlines", path: "/api/cron/moderation-deadlines", schedule: "*/30 * * * *", purpose: "Reports close to or past their deadline (every club; runs only when something is due, from a cached next deadline)" },
  { id: "housekeeping", path: "/api/cron/housekeeping", schedule: "6 19 * * *", purpose: "Expired sessions, sign-in codes, counters and old records forgotten" },
  { id: "market-expire", path: "/api/cron/market-expire", schedule: "8 19 * * *", purpose: "Marketplace listings past their 30 days expire (only where the Marketplace is on)" },
  { id: "ladder", path: "/api/cron/ladder", schedule: "12 19 * * *", purpose: "Pairs ladder: unanswered challenges lapse, unplayed ones expire, results settled, holiday pauses that ran out end (only where Open matches is on)" },
  { id: "app-cutover", path: "/api/cron/app-cutover", schedule: "10 19 * * *", purpose: "Members moved from the website's /profile pages to the app, a stage at a time, and their two emails (only with PLAYER_APP_URL set)" },
];

/**
 * Whether the request comes from the scheduler: "Authorization: Bearer
 * <CRON_SECRET>". With no secret set, nothing is authorised in production;
 * outside production an unset secret lets a developer call the job by hand.
 */
export function cronAuthorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return process.env.NODE_ENV !== "production";
  return request.headers.get("authorization") === `Bearer ${secret}`;
}
