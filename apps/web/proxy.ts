// First: choose the database before any import below can connect.
import "@/lib/db-env";
import { NextResponse, type NextRequest } from "next/server";
import { audit, resolveAdmin } from "@/lib/admin-access";
import { summarizeAdminRequest } from "@/lib/admin-roles";
import { moduleBlocking } from "@/lib/club-modules";
import { sql } from "@/lib/database";
import { recordShadow } from "@/lib/shadow-log";
import { firstRefusalOf, isOtherClubHome, routeHost, routingMode, verdictForPath } from "@/lib/tenant-routing";
import { CLUB_WEBSITE_PATH } from "@/lib/club-website-path";
import { multiClubActive } from "@/lib/tenant-settings";
import { LOOPED_CRONS } from "@/lib/looped-crons";
import { playerAppUrl } from "@/lib/app-cutover";
import { currentCutoverStage } from "@/lib/cutover-state";
import { closedToChanges, isProfilePage, movedToAppBody, profileForward } from "@/lib/cutover-routes";
import { PLAYER_COOKIE } from "@/lib/player-auth";

// The proxy (Next.js 16's name for middleware) runs on the Node runtime: the
// admin check reads the player's session and role from the database, and it
// has to happen here, because admin Server Actions post straight to the page
// URL.
//
// Phase 3 step 5: it also stops a path whose module is switched off for the
// club (packages/modules/src/routes.ts says who owns what). The matcher has
// to be written out literally; tests/module-enforcement.test.ts checks that
// it covers every prefix a module owns.
export const config = {
  matcher: [
    "/admin",
    "/admin/:path*",
    "/profile",
    "/profile/:path*",
    "/api/:path*",
    "/challenges",
    "/challenges/:path*",
    "/casual-play",
    "/casual-play/:path*",
    "/mini-game",
    "/mini-game/:path*",
    "/gallery",
    "/gallery/:path*",
    "/jersey",
    "/jersey/:path*",
    "/renew-membership",
    "/renew-membership/:path*",
    "/cancel-membership",
    "/cancel-membership/:path*",
    // Step 6: every page, so a host can be refused (lib/tenant-routing.ts).
    // Not the framework's own files or anything with a file extension.
    "/((?!_next/|.*\\.[a-zA-Z0-9]+$).*)",
  ],
};

// A module that is off isn't there: the same answer as a page that doesn't
// exist. Its data is kept and comes back when the module is switched on.
// (Admin pages get the admin's own 404 instead: see proxy() below.)
function notFound(api: boolean): NextResponse {
  if (api) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Page not found</title><style>body{font:16px/1.5 system-ui,sans-serif;max-width:420px;margin:15vh auto;padding:0 20px}</style></head>
<body><h1 style="font-size:20px">Page not found</h1>
<p>This page isn't available.</p>
<p lang="vi">Trang này hiện không có.</p>
<p><a href="/">← Home</a></p></body></html>`;
  return new NextResponse(html, { status: 404, headers: { "Content-Type": "text/html; charset=utf-8" } });
}

// The members' move to the app (the sunset plan's T2.1; lib/cutover-routes.ts):
// from stage 2 every /profile… page forwards to the same screen in the app,
// before anything else looks at it. Null below stage 2.
async function forwardProfile(request: NextRequest): Promise<NextResponse | null> {
  const forward = profileForward(
    {
      pathname: request.nextUrl.pathname,
      search: request.nextUrl.search,
      method: request.method,
      hasSessionCookie: Boolean(request.cookies.get(PLAYER_COOKIE)?.value),
      appUrl: playerAppUrl(),
    },
    await currentCutoverStage(),
  );
  if (!forward) return null;
  const response = NextResponse.redirect(new URL(forward.location, request.url), forward.status);
  response.headers.set("Cache-Control", "no-store");
  return response;
}

// Player profile pages: only checks a session cookie is present, so signed-
// out visitors go straight to sign-in. The session itself is verified (and
// refreshed) by the page against the database.
function guardProfile(request: NextRequest): NextResponse {
  if (request.cookies.get(PLAYER_COOKIE)?.value) return NextResponse.next();
  const loginUrl = new URL("/login", request.url);
  loginUrl.searchParams.set("next", request.nextUrl.pathname + request.nextUrl.search);
  return NextResponse.redirect(loginUrl, request.method === "GET" ? 307 : 303);
}

// Reached with a handoff token instead of a cookie; they check it themselves.
const ADMIN_EXEMPT = new Set(["/admin/handoff", "/api/admin/handoff"]);

// 303 on a non-GET so the browser retries as a GET. A default 307 preserves
// the method, which would POST an expired form (or a Server Action) at a
// page route that only answers GET.
function redirectTo(request: NextRequest, url: URL): NextResponse {
  return NextResponse.redirect(url, request.method === "GET" ? 307 : 303);
}

function loginRedirect(request: NextRequest, stepUp: boolean): NextResponse {
  const url = new URL("/login", request.url);
  url.searchParams.set("next", request.nextUrl.pathname + request.nextUrl.search);
  if (stepUp) url.searchParams.set("stepup", "1");
  return redirectTo(request, url);
}

// A signed-in person without admin access: the 403 page is the admin's own
// (app/admin/(console)/forbidden/page.tsx: the shell, the club's colours, the
// person's language), served in place so the address stays. Only a page read
// gets it; a posted form or a data call gets a bare 403.
function forbidden(request: NextRequest, api: boolean): NextResponse {
  if (api) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new NextResponse("Forbidden", { status: 403, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
  return NextResponse.rewrite(new URL("/admin/forbidden", request.url), { status: 403 });
}

/** Form fields of an admin POST for the audit log (small bodies only; uploads are skipped). */
async function postedFields(request: NextRequest): Promise<[string, string][]> {
  const type = request.headers.get("content-type") ?? "";
  const length = Number(request.headers.get("content-length") ?? "0");
  if (length > 64_000) return [];
  try {
    if (type.includes("multipart/form-data") || type.includes("application/x-www-form-urlencoded")) {
      const form = await request.clone().formData();
      return [...form.entries()].filter(([, v]) => typeof v === "string").map(([k, v]) => [k, v as string]);
    }
    if (type.includes("json") || type.includes("text/plain")) {
      const body = JSON.parse(await request.clone().text()) as unknown;
      if (body && typeof body === "object") {
        return Object.entries(Array.isArray(body) ? { ...body } : body).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v) ?? ""]);
      }
    }
  } catch {
    // Unreadable body: the action is still logged, just without fields.
  }
  return [];
}

async function guardAdmin(request: NextRequest): Promise<NextResponse> {
  const path = request.nextUrl.pathname;
  const api = path.startsWith("/api/admin");

  // The old password page: admin is reached by signing in as yourself.
  if (path === "/admin/login") {
    const url = new URL("/login", request.url);
    url.searchParams.set("next", "/admin");
    return redirectTo(request, url);
  }
  if (ADMIN_EXEMPT.has(path)) return NextResponse.next();

  const verdict = await resolveAdmin((name) => request.cookies.get(name)?.value, path, api);
  if (!verdict.ok) {
    if (verdict.reason === "signed_out") {
      return api ? NextResponse.json({ error: "unauthorized" }, { status: 401 }) : loginRedirect(request, false);
    }
    if (verdict.reason === "step_up") {
      return api ? NextResponse.json({ error: "step_up" }, { status: 401 }) : loginRedirect(request, true);
    }
    return forbidden(request, api);
  }

  // Every admin action (anything but a read) is on record.
  if (request.method !== "GET" && request.method !== "HEAD") {
    const summary = summarizeAdminRequest({
      method: request.method,
      path,
      actionId: request.headers.get("next-action"),
      fields: await postedFields(request),
    });
    await audit(verdict.ctx, summary);
  }

  return NextResponse.next();
}

// Step 6: is this host this deployment's club, in this region? Off unless
// TENANT_ROUTING says otherwise; "shadow" only records what would be refused.
// Answers a refusal, the rewrite to another club's home page (MULTI_CLUB), or
// null to go on.
async function guardHost(request: NextRequest, api: boolean): Promise<NextResponse | null> {
  const mode = routingMode();
  if (mode === "off") return null;
  const host = request.headers.get("host");
  const routed = await routeHost(sql, host);
  // Another club's home page (MULTI_CLUB): its own page from the club website templates (lib/club-website.ts looks the
  // club up again from the host). In shadow mode too: better than the deployment's club's page on another club's host.
  if (isOtherClubHome(routed, request.nextUrl.pathname, request.method)) {
    const url = request.nextUrl.clone();
    url.pathname = CLUB_WEBSITE_PATH;
    return NextResponse.rewrite(url);
  }
  const verdict = verdictForPath(routed, request.nextUrl.pathname);
  if (verdict.serve) return null;
  if (mode === "shadow") {
    if (firstRefusalOf(host ?? "")) {
      console.warn(`[shadow] routing would refuse ${host}: ${verdict.reason}`);
      await recordShadow(sql, "routing", "differ", { host, reason: verdict.reason, status: verdict.status });
    }
    return null;
  }
  // Nothing about the club (or whether there is one) is said to an unknown host.
  if (api) return NextResponse.json({ error: verdict.status === 503 ? "unavailable" : "not_found" }, { status: verdict.status });
  return new NextResponse(verdict.status === 503 ? "Service unavailable" : "Not found", { status: verdict.status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

// Scheduled jobs (MULTI_CLUB): a job runs for every club of the region, and
// the loop asks each club's own switch (lib/tenant-context.ts forEachClub),
// so the deployment's own club's switch doesn't decide for the others (H2's
// open item). One club per deployment: the proxy's gate, as before.
function cronGatedInLoop(path: string): boolean {
  return LOOPED_CRONS.has(path.replace(/\/+$/, "")) && multiClubActive();
}

function isAdminPageRead(request: NextRequest): boolean {
  const path = request.nextUrl.pathname;
  return (path === "/admin" || path.startsWith("/admin/")) && (request.method === "GET" || request.method === "HEAD");
}

export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const refused = await guardHost(request, path.startsWith("/api/"));
  if (refused) return refused;
  // From stage 2 the old members' pages are the app's (before the module check: the app answers for its own modules).
  if (isProfilePage(path)) {
    const forwarded = await forwardProfile(request);
    if (forwarded) return forwarded;
  }
  // From stage 4 the old members' API routes refuse changes (T4.1). The stage is read only for such a request.
  if (closedToChanges(path, request.method, 4) && closedToChanges(path, request.method, await currentCutoverStage())) {
    return NextResponse.json(movedToAppBody(playerAppUrl()), { status: 410, headers: { "Cache-Control": "no-store" } });
  }
  // First: is this path's module on for the club? (Never throws; a database
  // problem counts every module as on.)
  if (!cronGatedInLoop(path) && (await moduleBlocking(sql, path))) {
    // An admin page whose module is off: the admin's own 404, inside the frame, for a signed-in
    // admin who could have opened the page (anyone else gets what the admin guard says).
    if (isAdminPageRead(request)) {
      const verdict = await guardAdmin(request);
      return verdict.headers.get("x-middleware-next") ? NextResponse.rewrite(new URL("/admin/not-found", request.url), { status: 404 }) : verdict;
    }
    return notFound(path.startsWith("/api/"));
  }

  if (path === "/profile" || path.startsWith("/profile/")) return guardProfile(request);
  if (path === "/admin" || path.startsWith("/admin/") || path.startsWith("/api/admin/")) return guardAdmin(request);
  return NextResponse.next();
}
