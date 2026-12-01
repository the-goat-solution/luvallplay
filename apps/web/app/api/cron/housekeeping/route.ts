import { cronAuthorized } from "@/lib/cron";
import { cronStatus, forEachClub } from "@/lib/tenant-context";
import { sql } from "@/lib/database";
import { NextResponse } from "next/server";
import { runHousekeeping } from "@/lib/housekeeping";

export const runtime = "nodejs";
export const maxDuration = 60;

const PATH = "/api/cron/housekeeping";

// Forgets what the privacy policy says to forget (W11 task 11.3;
// lib/housekeeping.ts lists every rule). It only COUNTS until the owner has
// approved the rules and set HOUSEKEEPING_APPLY=1: a dry run is the default.
export async function GET(request: Request) {
  if (!cronAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!process.env.POSTGRES_URL) {
    return NextResponse.json({ skipped: true });
  }
  const apply = process.env.HOUSEKEEPING_APPLY === "1";

  // The platform's tables once; a club's own rows once for each club of the region.
  let platform;
  try {
    platform = await runHousekeeping(sql, { scope: "platform", apply });
  } catch (err) {
    console.error("Housekeeping (platform) failed", err);
    return NextResponse.json({ error: "Housekeeping failed" }, { status: 500 });
  }
  const clubs = await forEachClub(sql, PATH, async (club) => {
    try {
      return { ok: true, rules: await runHousekeeping(sql, { scope: "club", clubSlug: club, apply }) };
    } catch (err) {
      console.error("Housekeeping failed", err);
      throw new Error("Housekeeping failed");
    }
  });
  return NextResponse.json({ apply, platform, clubs }, { status: cronStatus(clubs) });
}
