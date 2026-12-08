import { cronAuthorized } from "@/lib/cron";
import { sql } from "@/lib/database";
import { tellAboutLadder } from "@/lib/ladder/notify";
import { sweepLadder, type Db, type Pool } from "@/lib/ladder/store";
import { cronStatus, forEachClub } from "@/lib/tenant-context";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const maxDuration = 60;

const PATH = "/api/cron/ladder";

// The pairs ladder, nightly (build sheet item 2.8, module `polls`): in each club that has
// the module on, a challenge nobody answered in 7 days lapses (a forfeit win for the
// challenger at most once in 30 days), an accepted one not played in 14 days expires, a
// validated result nothing had settled is settled, and a pair that lost a player to the
// club's door leaves the ladder; a challenge with 2 days or fewer left to answer or to play
// is claimed once and its people reminded (`reminded_at`, `play_reminded_at`). A holiday pause that
// ran out is ended (its pair is told), and a pair that is paused is left alone by the lapse, the expiry and the
// reminder. Each change tells the people it affects, once
// (docs/NOTIFICATIONS.md, "Pairs ladder"). Idempotent: a second run changes nothing.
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
    const done = await sweepLadder(sql as unknown as Pool & Db, Number(id));
    let told = 0;
    for (const event of done.events) told += await tellAboutLadder(sql, { ...event, clubId: Number(id), clubSlug: club });
    return { changes: done.events.length, told };
  });
  return NextResponse.json({ clubs }, { status: cronStatus(clubs) });
}
