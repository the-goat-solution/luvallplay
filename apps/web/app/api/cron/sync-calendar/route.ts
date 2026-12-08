import { cronAuthorized } from "@/lib/cron";
import { cronStatus, forEachClub } from "@/lib/tenant-context";
import { sql } from "@/lib/database";
import { NextResponse } from "next/server";
import { syncCalendarForClub } from "@/lib/calendar-sync";

export const runtime = "nodejs";

const PATH = "/api/cron/sync-calendar";

export async function GET(request: Request) {
  if (!cronAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!process.env.POSTGRES_URL) {
    return NextResponse.json({ skipped: true });
  }

  // Once for each club of the region, each as that club, and only where the
  // job's module is on (audit H2; lib/tenant-context.ts).
  const clubs = await forEachClub(sql, PATH, async () => {
    const { eventsFound } = await syncCalendarForClub();
    return { eventsFound };
  });
  return NextResponse.json({ clubs }, { status: cronStatus(clubs) });
}
