import { cronAuthorized } from "@/lib/cron";
import { sql } from "@/lib/database";
import { expireListings } from "@/lib/marketplace/listings";
import { marketplaceAnywhere } from "@/lib/marketplace/members";
import { tellAboutTrade } from "@/lib/marketplace/trade-notify";
import { settleTrades } from "@/lib/marketplace/trades";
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
// Trades too (Marketplace v2, lib/marketplace/trades.ts, settleTrades): a
// sale the buyer said nothing about for 7 days is written down as complete
// (reads already count it so), its two people are asked to rate each other
// (once each: the claim is the trade's rate_asked_at), and the ratings of a
// trade whose 30 days are over with only one side rated are published.
//
// Off where the Marketplace is off, twice over. The handler itself answers
// `{ ok: true, off: true }` before any query when this deployment lets no
// club have the Marketplace (MARKET_PILOT_TENANTS empty; outside production,
// no MARKET_AVAILABILITY), so the job never reads a market_* table then. And
// the route belongs to the Marketplace module (packages/modules routes.ts),
// so the request proxy answers 404 where the deployment's club has the
// module off; the proxy counts every module as on when it can't read the
// switches, which is why the handler checks too. It answers with a count only.
export async function GET(request: Request) {
  if (!cronAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!marketplaceAnywhere()) return NextResponse.json({ ok: true, off: true });
  const expired = await expireListings(sql, new Date());
  const trades = await settleTrades(sql);
  let asked = 0;
  for (const tradeId of trades.toAsk) asked += await tellAboutTrade(sql, { type: "completed", tradeId });
  // Counts only: no ids, names or words.
  return NextResponse.json({ ok: true, expired, tradesCompleted: trades.completed, ratingsPublished: trades.published, rateRequests: asked });
}
