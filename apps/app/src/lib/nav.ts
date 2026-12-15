// The app's tabs, and which of them a club shows (a module that is off
// takes its screens away: build plan §6.2.3).
import type { AppKey } from "@luvallplay/i18n/app";

export type TabId = "home" | "player" | "arena" | "leaderboard" | "vision";
export type Tab = { id: TabId; path: `/${TabId}`; label: AppKey; module: string | null };

// Home · Player · Arena · Leaderboard · Vision: the website's My Profile
// order, with Home first. The person's own page (My profile: memberships,
// photos and settings) isn't a tab: it is their picture in the top bar.
export const TABS: readonly Tab[] = [
  { id: "home", path: "/home", label: "nav_home", module: null },
  { id: "player", path: "/player", label: "nav_player", module: null },
  { id: "arena", path: "/arena", label: "nav_arena", module: "arena" },
  { id: "leaderboard", path: "/leaderboard", label: "nav_leaderboard", module: "arena" },
  { id: "vision", path: "/vision", label: "nav_vision", module: "vision" },
];

/**
 * The tabs to show. `modules` is the club's list of modules that are on, or
 * null while it isn't known yet: then only the tabs every club has are
 * shown, so a module's tab never flashes up for a club that has it off.
 */
export function visibleTabs(modules: readonly string[] | null): Tab[] {
  return TABS.filter((t) => t.module === null || (modules !== null && modules.includes(t.module)));
}

export function tabForPath(pathname: string): Tab | null {
  return TABS.find((t) => pathname === t.path || pathname.startsWith(`${t.path}/`)) ?? null;
}

/** The name of the screen at a path, for the page's title (the tab's own name, else the screen's). */
export function titleKeyForPath(pathname: string): AppKey | null {
  const tab = tabForPath(pathname);
  if (tab) return tab.label;
  if (/^\/(profile|settings)(\/|$)/.test(pathname)) return "nav_profile";
  if (/^\/inbox(\/|$)/.test(pathname)) return "msg_title";
  const space = /^\/(community|market)(\/|$)/.exec(pathname);
  if (space) return `nav_${space[1] as "community" | "market"}`;
  if (pathname === "/membership") return "me_membership";
  if (pathname === "/shop") return "shop_title";
  if (/^\/polls(\/|$)/.test(pathname)) return "polls_title";
  if (pathname === "/family") return "nav_family";
  if (pathname === "/calendar") return "cal_title";
  if (/^\/day\/[^/]+$/.test(pathname)) return "day_title";
  return null;
}

// ── Back: every screen that isn't a tab or Home has a way back ───────────

export type BackTarget = { to: string; parent: AppKey };

/**
 * The screen a page opens from, for the top bar's Back button (Shell.tsx), which shows its name as iOS's own bars do (‹ Home). Back goes to the screen the person came from when there is one (the router's history), else to this parent,
 * so a link from outside the app (a notification, an email) still has a way back inside. Tabs and Home have none:
 * they are where you start. `parent` names the screen Back leads to, for its accessible name.
 */
export function backTarget(pathname: string): BackTarget | null {
  const p = pathname.replace(/\/+$/, "") || "/";
  if (p === "/community") return { to: "/home", parent: "nav_home" };
  if (/^\/community\/(join|rules|people\/[^/]+|posts\/[^/]+)$/.test(p)) return { to: "/community", parent: "nav_community" };
  if (p === "/calendar" || /^\/day\/[^/]+$/.test(p)) return { to: "/home", parent: "nav_home" };
  // The shop and the polls are club pages reached from My profile's "Club pages" (Home no longer has a strip or buttons for them).
  if (p === "/shop" || p === "/polls") return { to: "/profile", parent: "nav_profile" };
  if (p === "/inbox") return { to: "/home", parent: "nav_home" };
  // Open matches (item 1.6) open from a card on the polls page: Back leads there too.
  if (/^\/(polls\/[^/]+|open-matches(\/[^/]+)?)$/.test(p)) return { to: "/polls", parent: "polls_title" };
  // Skill ratings (item 2.2): the board opens from a card on the leaderboard / My stats; a profile opens from the board.
  if (p.startsWith("/ratings")) return p === "/ratings" ? { to: "/home", parent: "nav_home" } : { to: "/ratings", parent: "nav_back" };
  if (/^\/inbox\/[^/]+$/.test(p)) return { to: "/inbox", parent: "msg_title" };
  if (p === "/profile") return { to: "/home", parent: "nav_home" };
  if (p === "/membership") return { to: "/profile", parent: "nav_profile" };
  if (p === "/family") return { to: "/profile", parent: "nav_profile" };
  if (p === "/welcome") return { to: "/home", parent: "nav_home" };
  if (p === "/vision/track" || p === "/vision/label") return { to: "/vision", parent: "nav_vision" };
  return null;
}

/**
 * The screens that belong to the person, not to a club: their profile and settings, the messages, the club feed and the welcome that asks their name.
 * With one club they wear Luvallplay's look, as they do with several, and the club's own pages (Home, its tabs, the
 * shop) wear the club's. This is the one place that says which is which.
 */
export function isGenericPath(pathname: string): boolean {
  return /^\/(profile|settings|inbox|community|welcome)(\/|$)/.test(pathname);
}

/**
 * The screens the top bar's buttons open (Messages, My profile and its Settings). They open as a page of their own, as
 * the heart's does in Instagram: the buttons that led there and the tab bar step aside, leaving only Back, so the page
 * has the whole window.
 */
export function isFocusPath(pathname: string): boolean {
  // And the pages those open (Membership, Family) and the shop: a page reached from another, with Back and its name in the bar.
  // The calendar and a play day's page too, opened from Home's Play calendar; and the club's availability polls.
  return /^\/(inbox|profile|settings|polls|open-matches|ratings|welcome)(\/|$)/.test(pathname) || /^\/(membership|family|shop|calendar)\/?$/.test(pathname) || /^\/day\/[^/]+\/?$/.test(pathname);
}

// ── Several clubs (hooks.tsx explains the idea) ──────────────────────────

/**
 * Home: the person's own pages, for all their clubs at once (the club feed,
 * /community, is too: it spans the person's Social clubs; so is the
 * Marketplace, /market, across their Marketplace clubs; and /shop, Home's
 * strip opened out, one section per club). Everything else belongs to one club.
 */
export function isHomePath(pathname: string): boolean {
  return pathname === "/" || pathname === "/home" || pathname === "/me" || pathname === "/welcome" || pathname === "/shop" || pathname === "/calendar" || /^\/(inbox|settings|profile|community|market)(\/|$)/.test(pathname);
}

/** The module a club space needs (Arena, Leaderboard: "arena"; Vision: "vision"), or null when every club has it. */
export function moduleForPath(pathname: string): string | null {
  return tabForPath(pathname)?.module ?? null;
}

/** The tabs across clubs: a tab shows when at least one club has its module on. */
export function visibleTabsAcross(modulesByClub: readonly (readonly string[] | null)[]): Tab[] {
  const known = modulesByClub.filter((m): m is readonly string[] => m !== null);
  return TABS.filter((t) => t.module === null || known.some((m) => m.includes(t.module as string)));
}

/**
 * The club a club space shows: the chosen one when it has the space's
 * module, else the first club (in the person's order) that has it; null
 * when none does, or while a club before it is still loading (so the space
 * never opens as another club and then flips).
 */
export function spaceClub<C extends { slug: string }>(clubs: readonly C[], modules: (club: C) => readonly string[] | null, chosen: string | null, module: string | null): C | null {
  const picked = clubs.find((c) => c.slug === chosen);
  for (const c of picked ? [picked, ...clubs.filter((x) => x !== picked)] : clubs) {
    if (module === null) return c;
    const m = modules(c);
    if (m === null) return null;
    if (m.includes(module)) return c;
  }
  return null;
}
