import { hasAdminAccess } from "@luvallplay/auth";
import { getAccess } from "@/lib/admin-roles";
import { apiBaseForRegion, appRoute, deploymentClub, fail, requestOrigin } from "@/lib/app-api";
import { appClubTheme } from "@/lib/app-club-look";
import { accessIn, setupClubsForPlayer } from "@/lib/app-club-list";
import { verifiedClubApiBases } from "@/lib/club-api-host";
import { privacyBySlug } from "@/lib/club-join/guard";
import { sql } from "@/lib/database";
import { getClubPresentation, listAllClubsForPlayer, listClubsForPlayer, type ClubMembershipRow } from "@/lib/repos/clubs";
import { multiClubActive } from "@/lib/tenant-settings";
import type { ResponseOf } from "@luvallplay/api/contract";

const ROLES = new Set(["owner", "admin", "coach", "member", "guest"]);
type Role = "owner" | "admin" | "coach" | "member" | "guest";

// The clubs the signed-in person belongs to, each with where its API lives.
// The app shows a club switcher when there is more than one.
const route = appRoute("clubs.list", async ({ player, request }) => {
  const here = await deploymentClub();
  if (!here) return fail(503, "unavailable");
  const access = await getAccess(sql, player.id, player.email);
  const multi = multiClubActive();
  // Several clubs per deployment (MULTI_CLUB): every club the person is in, each
  // answered by this deployment (lib/app-api.ts clubForPath). Else, or before
  // migration 0071, the clubs the connection can see, as before.
  const rows: (ClubMembershipRow & { access?: Awaited<ReturnType<typeof getAccess>> })[] = await (multi ? listAllClubsForPlayer(player.id) : Promise.resolve(null))
    .then((all) => all ?? listClubsForPlayer(player.id))
    .catch((err) => {
      console.error("[app-api] could not list clubs:", err);
      return [];
    });
  if (multi) {
    // Clubs being set up, for their own people only (owner's decision 2; lib/app-club-list.ts).
    const setup = await setupClubsForPlayer(player).catch((err) => {
      console.error("[app-api] could not list the clubs being set up:", err);
      return [];
    });
    for (const s of setup) if (!rows.some((r) => r.slug === s.slug)) rows.push(s);
  }
  // A club's own API host where it is verified to be served here (MULTI_CLUB; lib/club-api-host.ts). Empty otherwise.
  const ownApi = await verifiedClubApiBases(sql, [here.slug, ...rows.map((r) => r.slug)]).catch(() => new Map<string, string>());
  const clubs: ResponseOf<"clubs.list">["clubs"] = [];
  for (const r of rows) {
    const apiBase = ownApi.get(r.slug) ?? apiBaseForRegion(r.region, request);
    if (!apiBase) continue; // A club in a region this deployment can't point to.
    const mine = r.slug === here.slug;
    // Another club's (MULTI_CLUB): the person's role and admin tools there are asked of that club's own roles, as that
    // club (owner's decision 3). Its web admin isn't served here (the admin portal is the deployment's club's), so
    // `webAdmin` is false: the app shows its admin tools, not the "Club admin" button.
    const theirs = !mine && multi ? (r.access ?? (await accessIn(r.slug, player).catch(() => null))) : null;
    const role = (mine && access.role ? access.role : theirs?.role ? theirs.role : ROLES.has(r.role) ? r.role : "member") as Role;
    clubs.push({
      slug: r.slug,
      name: r.name,
      role,
      status: (r.status === "disabled" ? "disabled" : "active") as "active" | "disabled",
      region: r.region,
      apiBase,
      // The web admin here is this deployment's club's; with MULTI_CLUB another club's admins get its tools in the app.
      canOpenAdmin: mine ? hasAdminAccess(access) : theirs ? hasAdminAccess(theirs) : false,
      ...(multi ? { webAdmin: mine && hasAdminAccess(access) } : {}),
      theme: appClubTheme(r.theme, r.slug, requestOrigin(request)),
    });
  }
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
      apiBase: ownApi.get(here.slug) ?? apiBaseForRegion(here.region, request) ?? `${new URL(request.url).origin}/api/v1/app`,
      canOpenAdmin: hasAdminAccess(access),
      ...(multi ? { webAdmin: hasAdminAccess(access) } : {}),
      theme: appClubTheme(stored?.theme, here.slug, requestOrigin(request)),
    });
  }
  return { clubs };
});

export const GET = route.handle;
export const OPTIONS = route.preflight;
