import { NextResponse } from "next/server";
import { publicNzClubs } from "@/lib/public-nz-clubs";
import { checkRateLimit, getClientIp } from "@/lib/security";

// Public and read only: the New Zealand badminton clubs that chose to be listed in the platform's directory, for the
// website's NZ club directory page (apps/site). No sign-in, GET (and the browser's OPTIONS) only, no input read: the
// query string is ignored, so nothing a caller sends comes back. What it holds is a short allow-list (name, city,
// https logo, slug, sport, country): lib/public-nz-clubs.ts. It is not part of the players' app API (packages/api's
// contract): nothing in the app calls it.
//
// Cached at the edge for ten minutes (a club that opts out is gone from the website within that and the site's own
// revalidation); an error is never cached. Anyone may read it from a browser (CORS "*"): it is the same list the
// website prints.
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, OPTIONS" };
const CACHE = "public, max-age=60, s-maxage=600, stale-while-revalidate=3600";

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: { ...CORS, "Access-Control-Max-Age": "86400" } });
}

export async function GET(request: Request) {
  const ip = getClientIp(request);
  if (!checkRateLimit(`nzclubs:${ip}`, 60)) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { ...CORS, "Cache-Control": "no-store", "Retry-After": "60" } });
  }
  if (!process.env.POSTGRES_URL) {
    return NextResponse.json({ error: "unavailable" }, { status: 503, headers: { ...CORS, "Cache-Control": "no-store" } });
  }
  try {
    return NextResponse.json(await publicNzClubs(), { headers: { ...CORS, "Cache-Control": CACHE } });
  } catch (e) {
    console.error("Public NZ club list failed", e);
    return NextResponse.json({ error: "unavailable" }, { status: 503, headers: { ...CORS, "Cache-Control": "no-store" } });
  }
}
