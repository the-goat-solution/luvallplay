import { otherClubWebsite } from "@/lib/club-website";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Another club's home page (MULTI_CLUB; lib/club-website.ts). The request
// proxy rewrites "/" on another club's host here. The club is the request's
// host, looked up again here (never a header or anything the visitor sends),
// so this path opened on the deployment's own host, or on any host that isn't
// another active club of this region, is simply not found.
const notFound = () => new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });

async function page(request: Request, head: boolean): Promise<Response> {
  try {
    const html = await otherClubWebsite(request.headers.get("host"), new URL(request.url).searchParams.get("lang"));
    if (html === null) return notFound();
    // Not kept by a shared cache: one address can be several clubs' hosts on one deployment.
    return new Response(head ? null : html, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", Vary: "Host" } });
  } catch (err) {
    console.error("[club-website] failed:", err);
    return new Response("Service unavailable", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  }
}

export const GET = (request: Request) => page(request, false);
export const HEAD = (request: Request) => page(request, true);
