// When the deadlines job (deadlines.ts) next has something to do (the compute
// diet: docs/superpowers/plans/2026-12-21-database-compute-diet.md).
//
// The job is called every 30 minutes, but almost always there is no open
// report, and each call used to wake the database for five minutes or more.
// Now the route keeps the answer of nextModerationDue() in the framework's
// data cache (shared by every server instance, outside the database) and only
// runs the job, and so only touches the database, when that moment has come.
// The cached answer is dropped (MODERATION_DUE_TAG):
//   - when a report is filed or made more serious (reports.ts fileReport),
//   - after every run of the job (its own marks move the next moment on),
//   - once a day by the 18:30 UTC call itself, without the database, so the
//     19:00 call works it out again inside the daily jobs' window, when the
//     database is awake anyway (a safety net: nothing is ever more than a day
//     late, even if a change somewhere forgot to drop it).
// When the cache can't answer, the job runs, exactly as before.
import { revalidateTag } from "next/cache";
import { moderatorRecipients } from "./alerts.ts";
import { PLATFORM_SEES_AT } from "./queue.ts";

export type Db = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> };
type Env = Record<string, string | undefined>;

export const MODERATION_DUE_TAG = "moderation-due";

/**
 * The earliest moment the job would change something: an open club report
 * reaching its deadline (it moves to the platform's queue); and, when there
 * is a moderator to email, an open report reaching three quarters of its
 * time unalerted, or a club report past its deadline whose moderators
 * weren't told. null: nothing open, nothing will ever be due until a report
 * is filed. A moment in the past: due now (an email that failed is retried).
 */
export async function nextModerationDue(db: Db, env: Env = process.env): Promise<Date | null> {
  const emailing = moderatorRecipients(env).length > 0;
  const row = (
    await db.query(
      `SELECT LEAST(
         (SELECT min(due_at) FROM content_reports WHERE status = 'open' AND queue = 'club'),
         CASE WHEN $1::boolean THEN (SELECT min(created_at + (due_at - created_at) * ${PLATFORM_SEES_AT}) FROM content_reports WHERE status = 'open' AND alerted_at IS NULL) END,
         CASE WHEN $1::boolean THEN (SELECT min(due_at) FROM content_reports WHERE status = 'open' AND severity = 'normal' AND club_id IS NOT NULL AND escalation_alerted_at IS NULL) END
       ) AS next`,
      [emailing],
    )
  ).rows[0];
  const next = row?.next;
  return next === null || next === undefined ? null : new Date(next as string | Date);
}

/**
 * Whether this call should run the job. `next`: the cached answer as an ISO
 * string, null for "nothing open", undefined when the cache couldn't answer
 * (then it runs, as before). The job is called every 30 minutes, so a moment
 * between two calls is acted on at the first call after it, as before.
 */
export function moderationRunDue(next: string | null | undefined, now: Date): boolean {
  if (next === undefined) return true;
  if (next === null) return false;
  const at = Date.parse(next);
  return !Number.isFinite(at) || now.getTime() >= at;
}

/** The once-a-day call (18:30 UTC) that drops the cached answer, so the 19:00 call works it out again in the daily window. */
export function dailyRefreshCall(now: Date): boolean {
  return now.getUTCHours() === 18 && now.getUTCMinutes() >= 25 && now.getUTCMinutes() < 55;
}

/** Drops the cached next moment (the next call works it out again). Never throws: outside a request there is nothing to drop. */
export function dropModerationDue(): void {
  try {
    revalidateTag(MODERATION_DUE_TAG, { expire: 0 });
  } catch {
    // Outside a request (scripts, tests): no cache to drop.
  }
}
