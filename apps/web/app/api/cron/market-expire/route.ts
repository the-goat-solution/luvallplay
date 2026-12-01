import { cronAuthorized } from "@/lib/cron";
import { sql } from "@/lib/database";
import { expireListings } from "@/lib/marketplace/listings";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const maxDuration = 60;

// The Marketplace's daily job (Marketplace plan, Task 4): every active
// listing past its 30 days becomes `expired`, and buyers still waiting on it
// are declined (lib/marketplace/listings.ts, expireListings). Browse already
// hides a listing the moment its date passes; this is what moves it out of
// the seller's live count and their buyers' open commitments. Running it
// again changes nothing.
//
// Owned by the Marketplace, so it is answered only where that module is on
// for the deployment's club: nowhere, while the Marketplace is hidden. It
// answers with a count only.
export async function GET(request: Request) {
  if (!cronAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const expired = await expireListings(sql, new Date());
  return NextResponse.json({ ok: true, expired });
}
