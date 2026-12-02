// The deadlines job (/api/cron/moderation-deadlines, every 30 minutes,
// declared by the `moderation` module, answered for every club): Social plan, Task 7.
//
// Each run:
// 1. Every open club report past its deadline (due_at) moves to the
//    platform's queue. Nothing about the content is decided: no action row.
// 2. Every open report that has reached three quarters of its time
//    (created_at + 0.75 × (due_at − created_at)) and hasn't been alerted is
//    marked alerted_at.
// 3. Every open report of a club (not a serious one) past its deadline whose
//    moderators haven't been told so is marked escalation_alerted_at
//    (migration 0026): this run's moves, and an earlier run's whose email
//    failed.
// 4. One email to the platform's moderators lists them
//    (lib/moderation/alerts.ts). If it can't be sent, both marks are taken
//    back, so the next run tries again; the moves stay.
//
// With no moderator address (PLATFORM_MODERATOR_EMAILS) the moves are made,
// nothing is marked, and a warning gives the counts (never a report's
// number or content), every run, until the setting is there.
//
// Takes a small `Db`. Under TENANT_SCOPE=enforce content_reports is
// platform-wide, so one deployment's run covers every club.
import type { ReportReason } from "@luvallplay/core/social";
import { moderatorRecipients, sendModerationAlert, type AlertedReport, type ModerationAlert } from "./alerts.ts";
// The same moment the platform's queue starts listing a club's report (queue.ts).
import { PLATFORM_SEES_AT } from "./queue.ts";

export type Db = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> };
export type DeadlineAlert = ModerationAlert;
type Env = Record<string, string | undefined>;

/** `escalated`: reports this run moved to the platform's queue. `alerted`: reports this run's email told the moderators about. */
export type DeadlineRun = { escalated: number; alerted: number; sent: boolean };

const reported = (rows: Record<string, unknown>[]): AlertedReport[] =>
  rows.map((r) => ({ id: Number(r.id), reason: r.reason as ReportReason, dueAt: new Date(r.due_at as string | Date).toISOString() })).sort((a, b) => a.id - b.id);

const NEARING = `status = 'open' AND alerted_at IS NULL AND $1::timestamptz >= created_at + (due_at - created_at) * ${PLATFORM_SEES_AT}`;
const PAST_UNTOLD = `status = 'open' AND severity = 'normal' AND club_id IS NOT NULL AND due_at <= $1::timestamptz AND escalation_alerted_at IS NULL`;

export async function runModerationDeadlines(
  db: Db,
  {
    now = new Date(),
    send = (alert: DeadlineAlert) => sendModerationAlert(alert),
    env = process.env,
  }: { now?: Date; send?: (alert: DeadlineAlert) => Promise<boolean>; env?: Env } = {},
): Promise<DeadlineRun> {
  const moved = (
    await db.query(`UPDATE content_reports SET queue = 'platform' WHERE status = 'open' AND queue = 'club' AND due_at <= $1::timestamptz RETURNING id`, [now])
  ).rows.length;

  if (moderatorRecipients(env).length === 0) {
    const counts = (
      await db.query(`SELECT count(*) FILTER (WHERE ${NEARING})::int AS nearing, count(*) FILTER (WHERE ${PAST_UNTOLD})::int AS past FROM content_reports`, [now])
    ).rows[0];
    const nearing = Number(counts?.nearing ?? 0);
    const past = Number(counts?.past ?? 0);
    if (moved + nearing + past > 0) {
      console.warn(
        `[moderation] PLATFORM_MODERATOR_EMAILS is not set: no email sent. ${moved} moved to the platform's queue this run; ${nearing} near or past their deadline and ${past} past it wait for an email.`,
      );
    }
    return { escalated: moved, alerted: 0, sent: false };
  }

  const nearing = (await db.query(`UPDATE content_reports SET alerted_at = $1::timestamptz WHERE ${NEARING} RETURNING id, reason, due_at`, [now])).rows;
  const past = (await db.query(`UPDATE content_reports SET escalation_alerted_at = $1::timestamptz WHERE ${PAST_UNTOLD} RETURNING id, reason, due_at`, [now])).rows;
  const told = new Set([...nearing, ...past].map((r) => Number(r.id))).size;
  if (told === 0) return { escalated: moved, alerted: 0, sent: false };
  const undo = async () => {
    await db.query(`UPDATE content_reports SET alerted_at = NULL WHERE id = ANY($1::bigint[]) AND alerted_at = $2::timestamptz`, [nearing.map((r) => Number(r.id)), now]);
    await db.query(`UPDATE content_reports SET escalation_alerted_at = NULL WHERE id = ANY($1::bigint[]) AND escalation_alerted_at = $2::timestamptz`, [
      past.map((r) => Number(r.id)),
      now,
    ]);
  };
  let sent: boolean;
  try {
    sent = await send({ serious: [], nearing: reported(nearing), escalated: reported(past) });
  } catch (e) {
    await undo();
    throw e;
  }
  if (!sent) {
    await undo();
    return { escalated: moved, alerted: 0, sent: false };
  }
  return { escalated: moved, alerted: told, sent: true };
}
