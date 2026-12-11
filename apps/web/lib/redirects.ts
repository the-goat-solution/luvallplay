// Permanent redirects for every URL that moved (build plan §2.2–2.3, test
// plan §4.5 "profile route merge"). Old bookmarks, home-screen shortcuts and
// links in emails already sent keep working. Next.js keeps the query string,
// so ?thread=12 (message emails) and ?source=…&period=… (old leaderboard
// links) still land in the right place.
//
// Plain data, so tests/redirects.test.ts checks it without starting Next.
import { BUILT_IN_CLUB, DeploymentSettingsError, tenantSlugSetting } from "./tenant-settings";

export type Redirect = {
  source: string;
  destination: string;
  permanent: true;
  has?: { type: "cookie"; key: string }[];
  missing?: { type: "cookie"; key: string }[];
};

const SIGNED_IN = [{ type: "cookie" as const, key: "tw_player" }];

// Three Wolves' own website only: no other club's /studio leads to Three
// Wolves' Sanity studio, and no other club has its old logo URL.
const BUILT_IN_CLUB_REDIRECTS: Redirect[] = [
  // The club logo lost its spaces (unit U17). Club themes saved before that
  // still name the old URL.
  { source: "/uploads/Three%20wolves%20logo%20transparent.svg", destination: "/uploads/three-wolves-logo-transparent.svg", permanent: true },
  { source: "/uploads/Three wolves logo transparent.svg", destination: "/uploads/three-wolves-logo-transparent.svg", permanent: true },
  // The Sanity Studio is its own app since Phase 2 (apps/studio), hosted by
  // Sanity. Bookmarks to the old in-site Studio land there.
  { source: "/studio", destination: "https://threewolves.sanity.studio", permanent: true },
  { source: "/studio/:path*", destination: "https://threewolves.sanity.studio", permanent: true },
];

// Every club's.
const CLUB_REDIRECTS: Redirect[] = [
  // Wolf Vision lives in the profile app now (query kept, so old Arena links
  // and payment returns still land on the right match).
  { source: "/match-analyzer/label", destination: "/profile/wolf-vision/label", permanent: true },
  { source: "/match-analyzer", destination: "/profile/wolf-vision", permanent: true },
  // Account + Membership became the Me page.
  { source: "/profile/account", destination: "/profile", permanent: true },
  { source: "/profile/membership", destination: "/profile", permanent: true },
  { source: "/profile/me", destination: "/profile", permanent: true },
  // The full leaderboard lives in the Arena; the public page became a
  // first-names-only teaser on the club home page.
  { source: "/leaderboard", destination: "/profile/leaderboard", permanent: true, has: SIGNED_IN },
  { source: "/leaderboard", destination: "/#leaderboard", permanent: true, missing: SIGNED_IN },
];

/** The redirects of the club `slug`'s website: Three Wolves' own first, then every club's. */
export function redirectsFor(slug: string): Redirect[] {
  return slug === BUILT_IN_CLUB ? [...BUILT_IN_CLUB_REDIRECTS, ...CLUB_REDIRECTS] : [...CLUB_REDIRECTS];
}

/** Three Wolves' website's redirects (the list as it has always been). */
export const REDIRECTS: Redirect[] = redirectsFor(BUILT_IN_CLUB);

/** This deployment's redirects (next.config.ts): its club's (TENANT_SLUG), or every club's when it names none. */
export function deploymentRedirects(): Redirect[] {
  try {
    return redirectsFor(tenantSlugSetting());
  } catch (err) {
    if (err instanceof DeploymentSettingsError) return redirectsFor("");
    throw err;
  }
}

/**
 * Luvallplay's own sign-up host (default start.luvallplay.com, PLATFORM_START_HOST
 * to change it) serves the public "Start your club" pages and nothing of any
 * club: every other page on it goes to /start. The site's "Start your club"
 * buttons lead here (NEXT_PUBLIC_START_URL), so the flow never begins on a
 * club's own address. Temporary: the host may later serve more of the platform.
 */
export function platformHostRedirects(env: Record<string, string | undefined> = process.env): { source: string; destination: string; permanent: false; has: { type: "host"; value: string }[] }[] {
  const host = (env.PLATFORM_START_HOST ?? "start.luvallplay.com").trim().toLowerCase();
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(host)) return [];
  // Everything but /start, the framework's files and the icons the pages name.
  return [{ source: "/:path((?!start(?:/|$)|_next/|api/health|icon|apple-icon|favicon|manifest|robots|uploads/).*)", destination: "/start", permanent: false, has: [{ type: "host", value: host }] }];
}
