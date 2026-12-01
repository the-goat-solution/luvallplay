import { cronAuthorized } from "@/lib/cron";
import { cronStatus, forEachClub } from "@/lib/tenant-context";
import { sql } from "@/lib/database";
import { NextResponse } from "next/server";
import { runHousekeeping } from "@/lib/housekeeping";
import { sweepDeletedAccountAvatars, sweepDeletedAccountPhotos } from "@/lib/account-data";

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
  // Deleted accounts' profile pictures the store couldn't remove at the time: once (they are no club's).
  // Like the Gallery sweep below, not behind HOUSEKEEPING_APPLY, and never throws.
  const deletedAccountAvatars = await sweepDeletedAccountAvatars(sql);
  let platform;
  try {
    platform = await runHousekeeping(sql, { scope: "platform", apply });
  } catch (err) {
    console.error("Housekeeping (platform) failed", err);
    return NextResponse.json({ error: "Housekeeping failed" }, { status: 500 });
  }
  const clubs = await forEachClub(sql, PATH, async (club) => {
    // Not a retention rule, so not behind HOUSEKEEPING_APPLY: it finishes account deletions the person
    // asked for, whose Gallery photo files the store couldn't remove at the time (lib/account-data.ts).
    // Never throws; a failure is reported and the next run tries again.
    const deletedAccountPhotos = await sweepDeletedAccountPhotos(sql, { clubSlug: club });
    try {
      return { ok: true, rules: await runHousekeeping(sql, { scope: "club", clubSlug: club, apply }), deletedAccountPhotos };
    } catch (err) {
      console.error("Housekeeping failed", err);
      throw new Error("Housekeeping failed");
    }
  });
  return NextResponse.json({ apply, platform, deletedAccountAvatars, clubs }, { status: cronStatus(clubs) });
}
