import { unstable_cache } from "next/cache";
import { cronAuthorized } from "@/lib/cron";
import { sql } from "@/lib/database";
import { runModerationDeadlines } from "@/lib/moderation/deadlines";
import { MODERATION_DUE_TAG, dailyRefreshCall, dropModerationDue, moderationRunDue, nextModerationDue } from "@/lib/moderation/next-due";
import { sweepUnregisteredPhotoFilesNow } from "@/lib/social/photos";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const maxDuration = 60;

// Watches the report queues' deadlines (12 hours for a serious report, 24 for
// the rest; Social plan, Task 7). Owned by the platform (packages/modules
// routes.ts), so it always runs: reports are filed in every club, also where
// the Moderation module is off.
//
// Each run moves every overdue club report to the platform's queue and emails
// the platform's moderators (PLATFORM_MODERATOR_EMAILS, never the club's alert
// list) about reports at three quarters of their time (lib/moderation/deadlines.ts).
// It answers with counts only.
//
// Called every 30 minutes, it only runs (and only touches the database) when
// something is due: the next moment is kept in the data cache, outside the
// database, and dropped when a report is filed, after each run, and once a
// day (lib/moderation/next-due.ts). The compute diet: an empty queue no
// longer wakes the database 48 times a day.
//
// When it runs it also sweeps the photo store's Social and Marketplace
// folders, at most every six hours (the housekeeping job does too, daily): a
// file more than a day old that no photo row names (uploaded, never
// registered) is removed (lib/social/photos.ts). A failed sweep never fails
// the deadlines' run.
const nextDue = unstable_cache(
  async (): Promise<string | null> => (await nextModerationDue(sql))?.toISOString() ?? null,
  [`moderation-next-due-v1-${process.env.VERCEL_ENV ?? "local"}`],
  { tags: [MODERATION_DUE_TAG], revalidate: false },
);

export async function GET(request: Request) {
  if (!cronAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const now = new Date();
  let next: string | null | undefined;
  try {
    next = await nextDue();
  } catch {
    next = undefined;
  }
  if (!moderationRunDue(next, now)) {
    if (dailyRefreshCall(now)) dropModerationDue();
    return NextResponse.json({ ok: true, ran: false, nextDue: next });
  }
  try {
    const run = await runModerationDeadlines(sql);
    const photoSweep = await sweepUnregisteredPhotoFilesNow(sql).catch(() => ({ ran: true, failed: "claim" }));
    return NextResponse.json({ ok: true, ran: true, reports: run.escalated + run.alerted, ...run, photoSweep });
  } finally {
    // Its own marks move the next moment on (and a failed run is tried again next call).
    dropModerationDue();
  }
}
