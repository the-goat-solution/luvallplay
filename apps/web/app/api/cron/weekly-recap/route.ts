import { arenaTable } from "@/lib/app-ratings";
import { cronAuthorized } from "@/lib/cron";
import { enabledModules } from "@/lib/club-modules";
import { sql } from "@/lib/database";
import { runWeeklyRecap } from "@/lib/social/recaps";
import { cronStatus, forEachClub } from "@/lib/tenant-context";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const maxDuration = 60;

const PATH = "/api/cron/weekly-recap";

// The weekly recap post (build sheet item 2.5, modules `social` and `ratings`),
// hourly: for each club with Community on, in its own context, a recap is due
// from Sunday 18:00 to Monday 06:00 club time. It is posted once per club and
// ISO week (a unique key in the database, not a time check), so the other
// eleven hours, a second run and a retry write nothing. Only a club that has
// Skill ratings on AND switched the recap on (Admin -> Settings, off by
// default) gets one. No notice is sent (docs/NOTIFICATIONS.md, "Weekly recap").
export async function GET(request: Request) {
  if (!cronAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!process.env.POSTGRES_URL) {
    return NextResponse.json({ error: "Database not configured" }, { status: 503 });
  }

  const clubs = await forEachClub(sql, PATH, async (club) => {
    const id = (await sql.query(`SELECT id FROM tenants WHERE slug = $1`, [club])).rows[0]?.id;
    if (id === undefined) return { skipped: "unknown club" };
    return runWeeklyRecap(sql, Number(id), { modules: await enabledModules(sql), arenaTable: arenaTable() });
  });
  return NextResponse.json({ clubs }, { status: cronStatus(clubs) });
}
