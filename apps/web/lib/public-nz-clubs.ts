// The website's free NZ badminton club directory reads this (apps/site, build sheet 3.7): the clubs on the platform
// that chose to be listed (lib/app-club-directory.ts: theme.directory.listed, active, not private), in New Zealand and
// playing badminton. It is served without a sign-in (app/api/public/nz-clubs/route.ts), so it is a short allow-list:
// what the directory already shows anyone who is signed in to the app, minus everything else.
//
// Never here: a person, a member count (even a rounded one), a junior, a club's settings, a numeric id, a position,
// the club's theme or fonts. Only: name, city, a logo that is an https address, the slug (the public address of the
// club's page in the app: /c/<slug>), the sport and the country.
import { listDirectory as realListDirectory, type DirectoryClub, type DirectoryPage } from "./app-club-directory.ts";

export const PUBLIC_NZ_SPORT = "badminton";
export const PUBLIC_NZ_COUNTRY = "NZ";
/** One page of the directory, and the most pages read: a bound on the work and on the answer (100 clubs). */
const PAGE = 30;
const MAX_PAGES = 4;
export const PUBLIC_NZ_MAX_CLUBS = 100;

export type PublicNzClub = { name: string; city: string | null; logoUrl: string | null; slug: string; sport: "badminton"; country: "NZ" };
export type PublicNzClubs = { clubs: PublicNzClub[] };

/** The exact keys a club in the answer has: the privacy test pins them. */
export const PUBLIC_NZ_CLUB_KEYS = ["city", "country", "logoUrl", "name", "slug", "sport"] as const;

export function toPublicNzClub(c: DirectoryClub): PublicNzClub | null {
  if (c.country !== PUBLIC_NZ_COUNTRY) return null;
  if (!c.sports.some((s) => typeof s === "string" && s.toLowerCase() === PUBLIC_NZ_SPORT)) return null;
  if (typeof c.name !== "string" || !c.name.trim() || !/^[a-z0-9][a-z0-9-]{0,62}$/.test(c.slug)) return null;
  return {
    name: c.name.trim().slice(0, 120),
    city: c.city ? c.city.slice(0, 100) : null,
    // The directory has already limited a logo to an https address; the logo of a club's own look (a path) never gets here.
    logoUrl: typeof c.logoUrl === "string" && c.logoUrl.startsWith("https://") ? c.logoUrl : null,
    slug: c.slug,
    sport: PUBLIC_NZ_SPORT,
    country: PUBLIC_NZ_COUNTRY,
  };
}

type List = (input: { q?: string; limit?: number; cursor?: string }) => Promise<DirectoryPage | null>;

/** Listed NZ badminton clubs, by name; the directory does the "listed, active, not private" filtering. */
export async function publicNzClubs(list: List = (i) => realListDirectory(i)): Promise<PublicNzClubs> {
  const out: PublicNzClub[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    // "nz" as the search matches a country code typed whole, so this narrows the read; the filter below is what decides.
    const r = await list({ q: "nz", limit: PAGE, ...(cursor ? { cursor } : {}) });
    if (!r) break;
    for (const c of r.clubs) {
      const club = toPublicNzClub(c);
      if (club && !seen.has(club.slug)) {
        seen.add(club.slug);
        out.push(club);
      }
    }
    if (!r.nextCursor) break;
    cursor = r.nextCursor;
  }
  return { clubs: out.slice(0, PUBLIC_NZ_MAX_CLUBS) };
}
