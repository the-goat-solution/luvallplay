import { apiBaseForRegion, appRoute, fail, requestOrigin } from "@/lib/app-api";
import { listDirectory } from "@/lib/app-club-directory";
import { defaultTenantSlug } from "@/lib/tenant-members";
import { multiClubActive } from "@/lib/tenant-settings";
import { verifiedClubApiBases } from "@/lib/club-api-host";
import { sql } from "@/lib/database";

// The Clubs tab's "find a club": publicly listed clubs by name or city. No
// person, member list or junior data; the member count is rounded and hidden
// for small clubs (lib/app-club-directory.ts).
//
// Each club carries the API that serves it when this deployment can say: its
// own club, and with MULTI_CLUB any club of its region (lib/app-api.ts
// clubForPath). Otherwise none, and the app asks its own host as before (and
// shows the club's website when that host doesn't serve it). A club whose own
// API host (api.<its domain>) is verified to be served here gets that host.
const route = appRoute("clubs.directory", async ({ query, request }) => {
  const own = defaultTenantSlug();
  const multi = multiClubActive();
  const page = await listDirectory(query, requestOrigin(request), (club) => (club.slug === own || multi ? apiBaseForRegion(club.region, request) : null));
  if (!page) return fail(400, "bad_request");
  // A club's own API host where it is verified to be served here (MULTI_CLUB; lib/club-api-host.ts).
  const verified = await verifiedClubApiBases(sql, page.clubs.filter((c) => c.apiBase).map((c) => c.slug)).catch(() => new Map<string, string>());
  return verified.size ? { ...page, clubs: page.clubs.map((c) => (c.apiBase && verified.has(c.slug) ? { ...c, apiBase: verified.get(c.slug)! } : c)) } : page;
});

export const GET = route.handle;
export const OPTIONS = route.preflight;
