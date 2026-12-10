// The new navigation (build sheet N0, behind lib/nav-flag.ts): global tabs under Luvallplay's look, a club's own
// features inside its club page, and the club in the address (/c/<club>/...), so switching tabs never changes it.
// Pure rules only (tests/nav-v2.test.ts); the shell (screens/Shell.tsx) and the routes (router.tsx) follow them.
import type { AppKey } from "@luvallplay/i18n/app";
import type { BackTarget } from "./nav.ts";

export type TabV2Id = "home" | "community" | "clubs" | "compete" | "me";
export type TabV2 = { id: TabV2Id; path: `/${TabV2Id}`; label: AppKey; needs: "social" | "arena" | null };

// Home · Community · Clubs · Compete · Me. Community needs Social or the Marketplace in one of the person's clubs (its
// two tabs, Posts and Marketplace: with only the Marketplace, /community opens that), Compete the Arena;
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
  return TABS_V2.filter((t) => t.needs === null || has(t.needs) || (t.id === "community" && has("marketplace")));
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
    // The Marketplace is Community's second tab (screens/community/Hub.tsx), and its pages belong under it.
    : /^\/(community|market)(\/|$)/.test(p) ? "community"
    : /^\/clubs(\/|$)/.test(p) || clubOfPath(p) ? "clubs"
    : isCompetePath(p) ? "compete"
    : p === "/me" || p === "/me/stats" ? "me"
    : null;
  return TABS_V2.find((t) => t.id === id) ?? null;
}

// ── The club page's sections ─────────────────────────────────────────────

export type ClubSectionId = "play" | "about" | "shop" | "vision";
export type ClubSection = { id: ClubSectionId; sub: ClubSectionId; label: AppKey; module: string | null };

// At the top of the club page (not the bottom bar): Play, Membership (its address is still /about), Shop, Vision. A
// section whose module the club has off isn't there. A club's posts are in Community (/community/clubs/<club>), not
// here; /c/<club> itself opens Play.
export const CLUB_SECTIONS: readonly ClubSection[] = [
  { id: "play", sub: "play", label: "club_play", module: null },
  { id: "about", sub: "about", label: "mem_title", module: null },
  { id: "shop", sub: "shop", label: "club_shop", module: "shop" },
  { id: "vision", sub: "vision", label: "club_vision", module: "vision" },
];

/** The sections a club has (its modules, with the product rules applied: lib/modules.ts). */
export function clubSections(modules: readonly string[]): ClubSection[] {
  return CLUB_SECTIONS.filter((s) => s.module === null || modules.includes(s.module));
}

/** The section a club page's address shows (its own page opens Play), or null for a page inside one (a play day, a poll). */
export function sectionOfPath(pathname: string): ClubSectionId | null {
  const rest = clubRest(pathname);
  if (rest === null) return null;
  return rest === "" ? "play" : (CLUB_SECTIONS.find((s) => s.sub === rest)?.id ?? null);
}

/** A club page's address: /c/<club>, or one of its sections or pages. */
export function clubPath(club: string, sub = ""): string {
  return sub ? `/c/${club}/${sub}` : `/c/${club}`;
}

// ── Back, titles and pages of their own ──────────────────────────────────

/**
 * Which pages have a Back, and where it leads when there is no page before this one (a link from outside opened it):
 * otherwise Back returns to the page the person came from (screens/Shell.tsx). Tabs have none. A club page and its
 * sections belong under the Clubs tab.
 */
export function backTargetV2(pathname: string): BackTarget | null {
  const p = pathname.replace(/\/+$/, "") || "/";
  const club = clubOfPath(p);
  if (club) {
    const rest = clubRest(p) ?? "";
    if (sectionOfPath(p)) return { to: "/clubs", parent: "nav_clubs" };
    if (/^day\/[^/]+$/.test(rest) || rest === "polls") return { to: clubPath(club, "play"), parent: "club_play" };
    if (/^polls\/[^/]+$/.test(rest)) return { to: clubPath(club, "polls"), parent: "polls_title" };
    // Open matches (item 1.6): the card on the club's Play page leads in, and Back leads there.
    if (/^open-matches(\/[^/]+)?$/.test(rest)) return { to: clubPath(club, "play"), parent: "club_play" };
    // Skill ratings (item 2.2): the card on the club's Play page leads in; a profile's Back leads to the board.
    if (rest.startsWith("ratings")) return rest === "ratings" ? { to: clubPath(club, "play"), parent: "club_play" } : { to: clubPath(club, "ratings"), parent: "nav_back" };
    if (/^vision\/(track|label)$/.test(rest)) return { to: clubPath(club, "vision"), parent: "club_vision" };
    if (rest === "history") return { to: "/me/stats", parent: "nav_stats" };
    if (rest === "family" || rest === "photos") return { to: "/me", parent: "nav_me" };
    return null;
  }
  if (p === "/clubs/find") return { to: "/clubs", parent: "nav_clubs" };
  // /market is Community's Marketplace tab: a tab has no Back. Its pages lead back to it.
  if (/^\/market\/[^/]+$/.test(p)) return { to: "/market", parent: "nav_market" };
  if (/^\/community\/(join|rules|clubs\/[^/]+|people\/[^/]+|posts\/[^/]+)$/.test(p)) return { to: "/community", parent: "nav_community" };
  if (p === "/settings" || p === "/me/stats") return { to: "/me", parent: "nav_me" };
  if (p === "/inbox" || p === "/welcome") return { to: "/home", parent: "nav_home" };
  if (/^\/inbox\/[^/]+$/.test(p)) return { to: "/inbox", parent: "ann_title" };
  return null;
}

/**
 * What Back says: the page it returns to (`from`, the one before in the history), else the screen this one belongs
 * under. A club is named by its own name (the caller has it); a person's profile and a post are just "Back".
 */
export function backLabelV2(from: string | null, parent: AppKey): { key: AppKey } | { club: string } {
  if (from === null) return { key: parent };
  const p = from.replace(/\/+$/, "") || "/";
  const club = clubOfPath(p) ?? new RegExp(`^/community/clubs/(${SLUG})$`).exec(p)?.[1] ?? null;
  if (club && (sectionOfPath(p) || !clubRest(p))) return { club };
  // A page inside one of these is not that screen: naming it would promise somewhere else.
  if (/^\/(community|market|inbox)\/./.test(p) && !p.startsWith("/community/clubs/")) return { key: "nav_back" };
  if (p === "/clubs/find") return { key: "top_search" };
  if (p === "/leaderboard") return { key: "nav_leaderboard" };
  return { key: titleKeyForPathV2(p) ?? "nav_back" };
}

/** Pages of their own (the tab bar and the top buttons step aside on a phone, as lib/nav.ts isFocusPath). */
export function isFocusPathV2(pathname: string): boolean {
  const rest = clubRest(pathname);
  if (rest !== null) return /^(day\/[^/]+|polls(\/[^/]+)?|open-matches(\/[^/]+)?|ratings(\/[^/]+)?|family|history|photos)$/.test(rest);
  return /^\/(inbox|settings|welcome)(\/|$)/.test(pathname);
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
    if (rest === "history") return "pl_history_title";
    if (rest === "photos") return "ph_title";
    if (/^vision\//.test(rest)) return "club_vision";
    return null;
  }
  if (p === "/clubs/find") return "clubs_find";
  if (/^\/(arena|leaderboard)$/.test(p)) return "nav_compete";
  const tab = tabV2ForPath(p);
  if (tab && p === tab.path) return tab.label;
  if (/^\/inbox(\/|$)/.test(p)) return "ann_title";
  if (p === "/settings") return "nav_settings";
  if (p === "/me/stats") return "nav_stats";
  if (/^\/community(\/|$)/.test(p)) return "nav_community";
  if (/^\/market(\/|$)/.test(p)) return "nav_market";
  return null;
}

