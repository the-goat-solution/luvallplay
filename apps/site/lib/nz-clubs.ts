// The free NZ badminton club directory (build sheet 3.7). Two sources, nothing else (no scraped data, no outside
// list): the clubs of the site's own club list (the one Find a club shows) that play badminton in New Zealand, and the
// clubs on the platform that chose to be listed in its directory, read from the platform's public endpoint
// (apps/web/app/api/public/nz-clubs). A club is here only because it said so. The platform source is optional: if the
// endpoint is slow, down or odd, the page shows the site's list alone and never breaks or waits (fetchPlatformClubs).
// The words are in lib/messages.ts (`nzclubs`); the page is components/NzClubs.tsx.
import { messages } from "./messages.ts";
import { appApiBase } from "./delete-account.ts";
import { appUrl, fold, originFor } from "./site.ts";
import type { Club, Content, Lang } from "./types";

export const NZ_PATH = "/nz-badminton-clubs";
export const NZ_COUNTRY = "New Zealand";
export const NZ_SPORT = "badminton";

/** The badminton clubs in New Zealand, by name. */
export function nzBadmintonClubs(clubs: readonly Club[]): Club[] {
  return clubs.filter((c) => c.sportKey === NZ_SPORT && c.country === NZ_COUNTRY).sort((a, b) => a.name.localeCompare(b.name, "en"));
}

// ---------------------------------------------------------------------------
// Clubs from the platform
// ---------------------------------------------------------------------------

export const PLATFORM_FEED_PATH = "/api/public/nz-clubs";
/** Longer than this and the page goes ahead without the platform's clubs. */
export const PLATFORM_TIMEOUT_MS = 3000;
/** The page and the fetch are rebuilt this often (seconds): a club that opts out is gone within it, plus the endpoint's cache. */
export const PLATFORM_REVALIDATE = 600;
const MAX_PLATFORM_CLUBS = 100;
const MAX_FEED_CHARS = 60_000;

/** What the site keeps of a platform club: its name, city and slug (the address of its page in the app). No logo: the site's content policy loads images only from its own origin and Sanity. */
export type PlatformClub = { name: string; city: string | null; slug: string };

/** The endpoint's answer, checked field by field. Anything that is not a well-formed NZ badminton club is dropped; never throws. */
export function parsePlatformClubs(json: unknown): PlatformClub[] {
  const list = json && typeof json === "object" ? (json as { clubs?: unknown }).clubs : null;
  if (!Array.isArray(list)) return [];
  const out: PlatformClub[] = [];
  const seen = new Set<string>();
  for (const c of list.slice(0, MAX_PLATFORM_CLUBS)) {
    if (!c || typeof c !== "object") continue;
    const { name, city, slug, sport, country } = c as Record<string, unknown>;
    if (typeof name !== "string" || !name.trim() || name.length > 120) continue;
    if (typeof slug !== "string" || !/^[a-z0-9][a-z0-9-]{0,62}$/.test(slug) || seen.has(slug)) continue;
    if (sport !== NZ_SPORT || country !== "NZ") continue;
    seen.add(slug);
    out.push({ name: name.trim(), city: typeof city === "string" && city.trim() && city.length <= 100 ? city.trim() : null, slug });
  }
  return out;
}

type Env = Record<string, string | undefined>;
type Fetch = (url: string, init: { signal: AbortSignal; headers: Record<string, string>; next?: { revalidate: number } }) => Promise<{ ok: boolean; text(): Promise<string> }>;

/**
 * The platform's listed NZ badminton clubs, or none. Server side only (page build and revalidation), with a short
 * timeout; a failure of any kind (no network, a slow or erroring endpoint, a body that is not JSON) is an empty list,
 * so the page falls back to the site's own clubs without a word and the build never waits on or fails for it.
 */
export async function fetchPlatformClubs(opts: { env?: Env; fetchImpl?: Fetch; timeoutMs?: number } = {}): Promise<PlatformClub[]> {
  const env = opts.env ?? process.env;
  const doFetch: Fetch = opts.fetchImpl ?? ((url, init) => fetch(url, init));
  try {
    const res = await doFetch(`${appApiBase(env)}${PLATFORM_FEED_PATH}`, {
      signal: AbortSignal.timeout(opts.timeoutMs ?? PLATFORM_TIMEOUT_MS),
      headers: { Accept: "application/json" },
      next: { revalidate: PLATFORM_REVALIDATE },
    });
    if (!res.ok) return [];
    const text = await res.text();
    if (text.length > MAX_FEED_CHARS) return [];
    return parsePlatformClubs(JSON.parse(text));
  } catch {
    return [];
  }
}

/** A club of the page: from the site's list (its own site and details) or from the platform (its page in the app). */
export type NzEntry =
  | { source: "curated"; key: string; name: string; club: Club }
  | { source: "platform"; key: string; name: string; city: string | null; url: string };

const sameClub = (a: { name: string; city?: string | null }, b: { name: string; city?: string | null }) =>
  fold(a.name) === fold(b.name) && (!a.city || !b.city || fold(a.city) === fold(b.city));

/**
 * The site's NZ badminton clubs and the platform's, by name. A platform club that is already in the site's list (same
 * name, and the same city when both have one) is not shown twice: the site's own entry stays, with its details.
 */
export function nzEntries(curated: readonly Club[], platform: readonly PlatformClub[], env: Env = process.env): NzEntry[] {
  const own = nzBadmintonClubs(curated);
  const entries: NzEntry[] = own.map((club) => ({ source: "curated", key: club._id, name: club.name, club }));
  const base = appUrl(env);
  for (const p of platform) {
    if (own.some((c) => sameClub(c, p)) || entries.some((e) => e.source === "platform" && sameClub(e, p))) continue;
    entries.push({ source: "platform", key: `platform:${p.slug}`, name: p.name, city: p.city, url: `${base}/c/${p.slug}` });
  }
  return entries.sort((a, b) => a.name.localeCompare(b.name, "en"));
}

/** CollectionPage, ItemList of SportsClub (only what is held for each club) and BreadcrumbList, as one JSON-LD graph. */
export function nzSchema(lang: Lang, content: Content, platform: readonly PlatformClub[] = []) {
  const m = messages[lang];
  const origin = originFor(lang);
  const url = `${origin}/${lang}${NZ_PATH}`;
  const clubs = nzEntries(content.clubs, platform);
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "CollectionPage",
        "@id": `${url}#page`,
        url,
        name: m.nzclubs.title,
        description: m.nzclubs.seoDescription,
        inLanguage: lang,
        ...(clubs.length ? { mainEntity: { "@id": `${url}#clubs` } } : {}),
      },
      ...(clubs.length
        ? [
            {
              "@type": "ItemList",
              "@id": `${url}#clubs`,
              name: m.nzclubs.listTitle,
              numberOfItems: clubs.length,
              itemListElement: clubs.map((c, i) => ({
                "@type": "ListItem",
                position: i + 1,
                item:
                  c.source === "curated"
                    ? {
                        "@type": "SportsClub",
                        name: c.name,
                        sport: "Badminton",
                        url: c.club.url,
                        address: { "@type": "PostalAddress", addressLocality: c.club.city, addressCountry: "NZ" },
                      }
                    : {
                        "@type": "SportsClub",
                        name: c.name,
                        sport: "Badminton",
                        url: c.url,
                        address: { "@type": "PostalAddress", ...(c.city ? { addressLocality: c.city } : {}), addressCountry: "NZ" },
                      },
              })),
            },
          ]
        : []),
      {
        "@type": "BreadcrumbList",
        "@id": `${url}#breadcrumb`,
        itemListElement: [
          { "@type": "ListItem", position: 1, name: m.nzclubs.home, item: `${origin}/${lang}` },
          { "@type": "ListItem", position: 2, name: m.nav.findClub, item: `${origin}/${lang}/find-a-club` },
          { "@type": "ListItem", position: 3, name: m.nzclubs.title, item: url },
        ],
      },
    ],
  };
}
