// The new navigation (build sheet N0, behind lib/nav-flag.ts): global tabs under Luvallplay's look, a club's own
// features inside its club page, and the club in the address (/c/<club>/...), so switching tabs never changes it.
// Pure rules only (tests/nav-v2.test.ts); the shell (screens/Shell.tsx) and the routes (router.tsx) follow them.
import type { AppKey } from "@luvallplay/i18n/app";
import type { BackTarget } from "./nav.ts";

export type TabV2Id = "home" | "community" | "clubs" | "compete" | "me";
export type TabV2 = { id: TabV2Id; path: `/${TabV2Id}`; label: AppKey; needs: "social" | "arena" | null };

// Home · Community · Clubs · Compete · Me. Community needs Social in one of the person's clubs, Compete the Arena;
// Home, Clubs (with find-a-club) and Me are always there, also for someone in no club yet.
export const TABS_V2: readonly TabV2[] = [
  { id: "home", path: "/home", label: "nav_home", needs: null },
  { id: "community", path: "/community", label: "nav_community", needs: "social" },
  { id: "clubs", path: "/clubs", label: "nav_clubs", needs: null },
  { id: "compete", path: "/compete", label: "nav_compete", needs: "arena" },
  { id: "me", path: "/me", label: "nav_me", needs: null },
];

/**
 * The tabs to show, from each club's modules (null while a club's config is loading: its modules count as off until
 * known, so a tab never flashes up and goes). No clubs: Home, Clubs and Me.
 */
export function visibleTabsV2(modulesByClub: readonly (readonly string[] | null)[]): TabV2[] {
  const has = (m: string) => modulesByClub.some((mods) => !!mods?.includes(m));
  return TABS_V2.filter((t) => t.needs === null || has(t.needs));
}

export const SLUG = "[a-z0-9]+(?:-[a-z0-9]+)*";
const CLUB_PATH = new RegExp(`^/c/(${SLUG})(/.*)?$`);

/** The club in a club page's address (/c/<club>/...), or null elsewhere. */
export function clubOfPath(pathname: string): string | null {
  return CLUB_PATH.exec(pathname.replace(/\/+$/, "") || "/")?.[1] ?? null;
}

/** What follows /c/<club> ("" for the club page itself, "play", "day/2026-12-04", ...), or null outside a club page. */
export function clubRest(pathname: string): string | null {
  const m = CLUB_PATH.exec(pathname.replace(/\/+$/, "") || "/");
  return m ? (m[2] ?? "").replace(/^\//, "") : null;
}

/** The Compete tab's two views (the Arena's challenges and the Leaderboard), and /compete, which opens one of them. */
export function isCompetePath(pathname: string): boolean {
  return /^\/(compete|arena|leaderboard)(\/|$)/.test(pathname);
}

/** The tab a screen belongs to (the one shown as current), or null. */
export function tabV2ForPath(pathname: string): TabV2 | null {
  const p = pathname.replace(/\/+$/, "") || "/";
  const id: TabV2Id | null =
    p === "/home" ? "home"
    : /^\/community(\/|$)/.test(p) ? "community"
    : /^\/clubs(\/|$)/.test(p) || clubOfPath(p) ? "clubs"
    : isCompetePath(p) ? "compete"
    : p === "/me" ? "me"
    : null;
  return TABS_V2.find((t) => t.id === id) ?? null;
}

// ── The club page's sections ─────────────────────────────────────────────

export type ClubSectionId = "posts" | "play" | "shop" | "about" | "vision";
export type ClubSection = { id: ClubSectionId; sub: "" | "play" | "shop" | "about" | "vision"; label: AppKey; module: string | null };

// At the top of the club page (not the bottom bar). A section whose module the club has off isn't there.
export const CLUB_SECTIONS: readonly ClubSection[] = [
  { id: "posts", sub: "", label: "club_posts", module: "social" },
  { id: "play", sub: "play", label: "club_play", module: null },
  { id: "shop", sub: "shop", label: "club_shop", module: "shop" },
  { id: "about", sub: "about", label: "club_about", module: null },
  { id: "vision", sub: "vision", label: "nav_vision", module: "vision" },
];

/** The sections a club has (its modules, with the product rules applied: lib/modules.ts). */
export function clubSections(modules: readonly string[]): ClubSection[] {
  return CLUB_SECTIONS.filter((s) => s.module === null || modules.includes(s.module));
}

/** The section a club page's address shows (its own page is Posts), or null for a page inside one (a play day, a poll). */
export function sectionOfPath(pathname: string): ClubSectionId | null {
  const rest = clubRest(pathname);
  if (rest === null) return null;
  return CLUB_SECTIONS.find((s) => s.sub === rest)?.id ?? null;
}

/** A club page's address: /c/<club>, or one of its sections or pages. */
export function clubPath(club: string, sub = ""): string {
  return sub ? `/c/${club}/${sub}` : `/c/${club}`;
}

// ── Back, titles and pages of their own ──────────────────────────────────

/**
 * Where the top bar's Back leads (as lib/nav.ts backTarget). Tabs have none. A club page and its sections are the
 * Clubs tab's own screen with one club (the tab opens straight onto it), so none then; with several, back to the list.
 */
export function backTargetV2(pathname: string, multi: boolean): BackTarget | null {
  const p = pathname.replace(/\/+$/, "") || "/";
  const club = clubOfPath(p);
  if (club) {
    const rest = clubRest(p) ?? "";
    if (sectionOfPath(p)) return multi ? { to: "/clubs", parent: "nav_clubs" } : null;
    if (/^day\/[^/]+$/.test(rest) || rest === "polls") return { to: clubPath(club, "play"), parent: "club_play" };
    if (/^polls\/[^/]+$/.test(rest)) return { to: clubPath(club, "polls"), parent: "polls_title" };
    // Open matches (item 1.6): the card on the club's Play page leads in, and Back leads there.
    if (/^open-matches(\/[^/]+)?$/.test(rest)) return { to: clubPath(club, "play"), parent: "club_play" };
    if (/^vision\/(track|label)$/.test(rest)) return { to: clubPath(club, "vision"), parent: "nav_vision" };
    if (rest === "family") return { to: "/me", parent: "nav_me" };
    return null;
  }
  if (p === "/clubs/find") return { to: "/clubs", parent: "nav_clubs" };
  if (/^\/community\/(join|rules|people\/[^/]+|posts\/[^/]+)$/.test(p)) return { to: "/community", parent: "nav_community" };
  if (p === "/settings") return { to: "/me", parent: "nav_me" };
  if (p === "/inbox" || p === "/welcome") return { to: "/home", parent: "nav_home" };
  if (/^\/inbox\/[^/]+$/.test(p)) return { to: "/inbox", parent: "ann_title" };
  return null;
}

/** Pages of their own (the tab bar and the top buttons step aside on a phone, as lib/nav.ts isFocusPath). */
export function isFocusPathV2(pathname: string): boolean {
  const rest = clubRest(pathname);
  if (rest !== null) return /^(day\/[^/]+|polls(\/[^/]+)?|open-matches(\/[^/]+)?|family)$/.test(rest);
  return /^\/(inbox|settings)(\/|$)/.test(pathname);
}

/** The name of the screen at a path, for the page's title and a page of its own's top bar. */
export function titleKeyForPathV2(pathname: string): AppKey | null {
  const p = pathname.replace(/\/+$/, "") || "/";
  const section = sectionOfPath(p);
  if (section) return CLUB_SECTIONS.find((s) => s.id === section)!.label;
  const rest = clubRest(p);
  if (rest !== null) {
    if (/^day\//.test(rest)) return "day_title";
    if (/^polls/.test(rest)) return "polls_title";
    if (rest === "family") return "nav_family";
    if (/^vision\//.test(rest)) return "nav_vision";
    return null;
  }
  if (p === "/clubs/find") return "clubs_find";
  if (/^\/(arena|leaderboard)$/.test(p)) return "nav_compete";
  const tab = tabV2ForPath(p);
  if (tab && p === tab.path) return tab.label;
  if (/^\/inbox(\/|$)/.test(p)) return "ann_title";
  if (p === "/settings") return "nav_settings";
  if (/^\/community(\/|$)/.test(p)) return "nav_community";
  if (/^\/market(\/|$)/.test(p)) return "nav_market";
  return null;
}

