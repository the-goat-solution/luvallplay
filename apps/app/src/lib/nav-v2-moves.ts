// Where the addresses of today's navigation go in the new one (build sheet N0, lib/nav-flag.ts), and back: apart
// from lib/nav-v2.ts so the first screen doesn't carry it (it loads with screens/Moved.tsx, or when a new address is
// opened with the flag off). Pure (tests/nav-v2.test.ts).
import { clubOfPath, clubPath, clubRest, SLUG } from "./nav-v2.ts";

/**
 * Picks the club an old address (without the club in it) means: `explicit` (its ?club=) when given, else the
 * person's last club when it has `module` on, else the first club that does; null when none does (or isn't known yet).
 */
export type ClubPicker = (module: string | null, explicit: string | null) => string | null;

type Search = Record<string, unknown>;

function query(search: Search, drop: readonly string[] = []): string {
  const parts = Object.entries(search)
    .filter(([k, v]) => !drop.includes(k) && (typeof v === "string" || typeof v === "number" || typeof v === "boolean"))
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  return parts.length ? `?${parts.join("&")}` : "";
}

const slugOr = (v: unknown): string | null => (typeof v === "string" && new RegExp(`^${SLUG}$`).test(v) ? v : null);

/**
 * Where an address of today's navigation goes in the new one (deep links, push and email links, store links, links
 * inside screens not yet moved), or null when it stays as it is. Club screens go into the club's page; with no club
 * that has the screen, to the Clubs tab.
 */
export function redirectV2(pathname: string, search: Search, hash: string, pick: ClubPicker): string | null {
  const p = pathname.replace(/\/+$/, "") || "/";
  const h = hash ? `#${hash.replace(/^#/, "")}` : "";
  if (p === "/profile") return `/me${query(search)}${h}`;
  if (p === "/settings") return "/me#settings";
  if (p === "/player") return "/me/stats";
  if (p === "/compete") return null;
  const into = (module: string | null, sub: string, keep = true, explicit: string | null = null): string => {
    const club = pick(module, explicit);
    return club ? `${clubPath(club, sub)}${keep ? query(search, ["club"]) : ""}${h}` : "/clubs";
  };
  const explicit = slugOr(search.club);
  if (p === "/membership") return into("memberships", "about");
  if (p === "/family") return into("juniors", "family");
  if (p === "/shop") return into("shop", "shop", true, explicit);
  if (p === "/calendar") return into(null, "play");
  const day = /^\/day\/([^/]+)$/.exec(p);
  if (day) return into(null, `day/${day[1]}`, true, explicit);
  const polls = /^\/polls(\/[^/]+)?$/.exec(p);
  if (polls) return into("polls", `polls${polls[1] ?? ""}`);
  const matches = /^\/open-matches(\/[^/]+)?$/.exec(p);
  if (matches) return into("polls", `open-matches${matches[1] ?? ""}`);
  const ratings = /^\/ratings(\/[^/]+)?$/.exec(p);
  if (ratings) return into("ratings", `ratings${ratings[1] ?? ""}`);
  const vision = /^\/vision(\/(track|label))?$/.exec(p);
  if (vision) return into("vision", `vision${vision[1] ?? ""}`);
  return null;
}

/** The addresses of today's navigation that redirectV2 moves (each is a route in router.tsx: tests check both agree). */
export const MOVED_PATHS = ["/profile", "/settings", "/player", "/membership", "/family", "/shop", "/calendar", "/day/$date", "/polls", "/polls/new", "/polls/$id", "/open-matches", "/open-matches/$id", "/ratings", "/ratings/$id", "/vision", "/vision/track", "/vision/label"] as const;

/**
 * The other way: a new address opened while the new navigation is off (a link shared from a device that has it): the
 * screen of today's navigation that shows the same, and the club it is for. Null when there is none.
 */
export function oldRouteFor(pathname: string, search: Search = {}): { href: string; club: string | null } | null {
  const p = pathname.replace(/\/+$/, "") || "/";
  if (p === "/me") return { href: "/home", club: null };
  if (p === "/me/stats") return { href: "/player", club: null };
  if (p === "/clubs" || p === "/clubs/find") return { href: "/home", club: null };
  if (p === "/compete") return { href: "/arena", club: null };
  // A club's page in Community: today's navigation shows its posts in Community itself.
  if (/^\/community\/clubs\/[^/]+$/.test(p)) return { href: "/community", club: null };
  const club = clubOfPath(p);
  const rest = clubRest(p);
  if (!club || rest === null || rest === "") return null;
  const q = query(search);
  const map: Record<string, string> = { play: "/calendar", shop: `/shop?club=${club}`, about: "/membership", vision: `/vision${q}`, family: "/family", polls: "/polls", "polls/new": "/polls/new", "open-matches": "/open-matches", ratings: "/ratings", "vision/track": `/vision/track${q}`, "vision/label": "/vision/label" };
  if (map[rest]) return { href: map[rest], club };
  const day = /^day\/([^/]+)$/.exec(rest);
  if (day) return { href: `/day/${day[1]}?club=${club}`, club };
  const match = /^open-matches\/([^/]+)$/.exec(rest);
  if (match) return { href: `/open-matches/${match[1]}`, club };
  const rated = /^ratings\/([^/]+)$/.exec(rest);
  if (rated) return { href: `/ratings/${rated[1]}`, club };
  const poll = /^polls\/([^/]+)$/.exec(rest);
  if (poll) return { href: `/polls/${poll[1]}`, club };
  return { href: "/home", club };
}

