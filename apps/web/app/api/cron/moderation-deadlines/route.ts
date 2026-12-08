import { cronAuthorized } from "@/lib/cron";
import { sql } from "@/lib/database";
import { runModerationDeadlines } from "@/lib/moderation/deadlines";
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
// At most every six hours it also sweeps the photo store's Social and
// Marketplace folders: a file more than a day old that no photo row names
// (uploaded, never registered) is removed (lib/social/photos.ts). A failed
// sweep never fails the deadlines' run.
export async function GET(request: Request) {
  if (!cronAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const run = await runModerationDeadlines(sql);
  const photoSweep = await sweepUnregisteredPhotoFilesNow(sql).catch(() => ({ ran: true, failed: "claim" }));
  return NextResponse.json({ ok: true, reports: run.escalated + run.alerted, ...run, photoSweep });
}
