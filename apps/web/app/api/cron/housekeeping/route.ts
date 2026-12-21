import { cronAuthorized } from "@/lib/cron";
import { cronStatus, forEachClub, runAsClub } from "@/lib/tenant-context";
import { sql } from "@/lib/database";
import { NextResponse } from "next/server";
import { expireSelfServeDrafts, runHousekeeping } from "@/lib/housekeeping";
import { deleteClubFiles } from "@/lib/onboarding/uploads";
import { sweepDeletedAccounts } from "@/lib/account-data";
import { sweepUnregisteredPhotoFilesNow } from "@/lib/social/photos";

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
    // Applicants' drafts never submitted (platform table club_onboardings), and their files.
    platform.push({ scope: "platform", ...(await expireSelfServeDrafts(sql, { apply, deleteFiles: (urls, id) => deleteClubFiles(urls, id) })) });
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
  // Account deletions whose photo files the store couldn't remove at the time (lib/account-data.ts), in every
  // club of the database (a deletion marks rows in all of them, not only this region's active clubs). The Gallery
  // files always (they finish a deletion the person asked for, on rows it marked); the recorded profile pictures
  // only with HOUSEKEEPING_APPLY=1, counted otherwise. Never throws; a part that failed makes the run a failed one (503).
  const deletedAccounts = await sweepDeletedAccounts(sql, { asClub: runAsClub, apply });
  // Photo files uploaded and never registered (Social, Marketplace), more than a day old (lib/social/photos.ts).
  // It used to ride only on the deadlines job, which now runs only when a report is due (the compute diet).
  // At most every six hours wherever it runs; a failed sweep never fails this run.
  const photoSweep = await sweepUnregisteredPhotoFilesNow(sql).catch(() => ({ ran: true, failed: "claim" }));
  const status = cronStatus([...clubs, { club: "deleted-accounts", ran: true, result: { failed: deletedAccounts.failed.length > 0 } }]);
  return NextResponse.json({ apply, platform, clubs, deletedAccounts, photoSweep }, { status });
}
