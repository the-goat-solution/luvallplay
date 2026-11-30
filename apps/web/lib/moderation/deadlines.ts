// The deadlines job (/api/cron/moderation-deadlines, every 30 minutes,
// declared by the `moderation` module): Social plan, Task 7.
//
// Each run:
// 1. Every open club report past its deadline (due_at) moves to the
//    platform's queue. Nothing about the content is decided: no action row.
// 2. Every open report that has reached three quarters of its time
//    (created_at + 0.75 × (due_at − created_at)) and hasn't been alerted is
//    marked alerted_at.
// 3. One email to the platform's moderators lists both
//    (lib/moderation/alerts.ts). If it can't be sent, the alerted marks are
//    taken back, so the next run tries again; the moves stay.
//
// Takes a small `Db`. Under TENANT_SCOPE=enforce content_reports is
// platform-wide, so one deployment's run covers every club.
import type { ReportReason } from "@luvallplay/core/social";
import { sendModerationAlert, type AlertedReport, type ModerationAlert } from "./alerts.ts";

export type Db = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> };
export type DeadlineAlert = ModerationAlert;

export type DeadlineRun = { escalated: number; alerted: number; sent: boolean };

const reported = (rows: Record<string, unknown>[]): AlertedReport[] =>
  rows.map((r) => ({ id: Number(r.id), reason: r.reason as ReportReason, dueAt: new Date(r.due_at as string | Date).toISOString() })).sort((a, b) => a.id - b.id);

export async function runModerationDeadlines(
  db: Db,
  { now = new Date(), send = (alert: DeadlineAlert) => sendModerationAlert(alert) }: { now?: Date; send?: (alert: DeadlineAlert) => Promise<boolean> } = {},
): Promise<DeadlineRun> {
  const escalated = (
    await db.query(
      `UPDATE content_reports SET queue = 'platform' WHERE status = 'open' AND queue = 'club' AND due_at <= $1::timestamptz RETURNING id, reason, due_at`,
      [now],
    )
  ).rows;
  const nearing = (
    await db.query(
      `UPDATE content_reports SET alerted_at = $1::timestamptz
       WHERE status = 'open' AND alerted_at IS NULL AND $1::timestamptz >= created_at + (due_at - created_at) * 0.75
       RETURNING id, reason, due_at`,
      [now],
    )
  ).rows;
  if (escalated.length === 0 && nearing.length === 0) return { escalated: 0, alerted: 0, sent: false };
  const undo = () => db.query(`UPDATE content_reports SET alerted_at = NULL WHERE id = ANY($1::bigint[]) AND alerted_at = $2::timestamptz`, [nearing.map((r) => Number(r.id)), now]);
  let sent: boolean;
  try {
    sent = await send({ serious: [], nearing: reported(nearing), escalated: reported(escalated) });
  } catch (e) {
    await undo();
    throw e;
  }
  if (!sent) {
    await undo();
    return { escalated: escalated.length, alerted: 0, sent: false };
  }
  return { escalated: escalated.length, alerted: nearing.length, sent: true };
}
