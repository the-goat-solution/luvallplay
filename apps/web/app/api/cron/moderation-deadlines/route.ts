import { cronAuthorized } from "@/lib/cron";
import { sql } from "@/lib/database";
import { runModerationDeadlines } from "@/lib/moderation/deadlines";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const maxDuration = 60;

// Watches the report queues' deadlines (12 hours for a serious report, 24 for
// the rest; Social plan, Task 7). Owned by Moderation, so it is answered only
// where that module is on: nowhere, while Social and the Marketplace are hidden.
//
// Each run moves every overdue club report to the platform's queue and emails
// the platform's moderators (PLATFORM_MODERATOR_EMAILS, never the club's alert
// list) about reports at three quarters of their time (lib/moderation/deadlines.ts).
// It answers with counts only.
export async function GET(request: Request) {
  if (!cronAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const run = await runModerationDeadlines(sql);
  return NextResponse.json({ ok: true, reports: run.escalated + run.alerted, ...run });
}
