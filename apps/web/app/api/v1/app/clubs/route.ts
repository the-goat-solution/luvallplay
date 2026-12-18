import { hasAdminAccess } from "@luvallplay/auth";
import { getAccess } from "@/lib/admin-roles";
import { apiBaseForRegion, appRoute, deploymentClub, fail, requestOrigin } from "@/lib/app-api";
import { appClubTheme } from "@/lib/app-club-look";
import { privacyBySlug } from "@/lib/club-join/guard";
import { sql } from "@/lib/database";
import { getClubPresentation, listAllClubsForPlayer, listClubsForPlayer } from "@/lib/repos/clubs";
import { multiClubActive } from "@/lib/tenant-settings";

const ROLES = new Set(["owner", "admin", "coach", "member", "guest"]);

// The clubs the signed-in person belongs to, each with where its API lives.
// The app shows a club switcher when there is more than one.
const route = appRoute("clubs.list", async ({ player, request }) => {
  const here = await deploymentClub();
  if (!here) return fail(503, "unavailable");
  const access = await getAccess(sql, player.id, player.email);
  // Several clubs per deployment (MULTI_CLUB): every club the person is in, each
  // answered by this deployment (lib/app-api.ts clubForPath). Else, or before
  // migration 0071, the clubs the connection can see, as before.
  const rows = await (multiClubActive() ? listAllClubsForPlayer(player.id) : Promise.resolve(null))
    .then((all) => all ?? listClubsForPlayer(player.id))
    .catch((err) => {
      console.error("[app-api] could not list clubs:", err);
      return [];
    });
  const clubs = rows.flatMap((r) => {
    const apiBase = apiBaseForRegion(r.region, request);
    if (!apiBase) return []; // A club in a region this deployment can't point to.
    const mine = r.slug === here.slug;
    return [{
      slug: r.slug,
      name: r.name,
      // club_roles is still the source for this club's roles (Phase 3 step 11 switches reads). Another club's (MULTI_CLUB)
      // is its club_members row, which mirrors its club_roles; what the person may do there is asked of that club's own
      // roles on every request (getAccess, run as that club).
      role: (mine && access.role ? access.role : ROLES.has(r.role) ? r.role : "member") as "owner" | "admin" | "coach" | "member" | "guest",
      status: (r.status === "disabled" ? "disabled" : "active") as "active" | "disabled",
      region: r.region,
      apiBase,
      // The web admin here is this deployment's club's only: never another club's, whatever its role there.
      canOpenAdmin: mine && hasAdminAccess(access),
      theme: appClubTheme(r.theme, r.slug, requestOrigin(request)),
    }];
  });
  // Every account on this deployment belongs to its club, even before the
  // club_members mirror has caught up: while the club is public, as every club
  // is until its owner or admin changes it (build sheet item 1.2). A
  // request-to-join or private club lists only the people it has (their
  // club_members row, above) and those holding a role in it.
  const open = access.role !== null || access.platformAdmin || (await privacyBySlug(sql, here.slug).catch(() => "public" as const)) === "public";
  if (open && !clubs.some((c) => c.slug === here.slug)) {
    const stored = await getClubPresentation(here.slug).catch(() => null);
    clubs.unshift({
      slug: here.slug,
      name: here.name,
      role: access.role ?? "member",
      status: "active",
      region: here.region,
      apiBase: apiBaseForRegion(here.region, request) ?? `${new URL(request.url).origin}/api/v1/app`,
      canOpenAdmin: hasAdminAccess(access),
      theme: appClubTheme(stored?.theme, here.slug, requestOrigin(request)),
    });
  }
  return { clubs };
});

export const GET = route.handle;
export const OPTIONS = route.preflight;
