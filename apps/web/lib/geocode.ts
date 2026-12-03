// Looking an address up (the club page's "Where", set by an owner or admin in the players' app): words in, at most
// five places out (address, latitude, longitude). OpenStreetMap's Nominatim, called from our server only, never from
// the phone: so the person's address (IP) and device never reach it, and the request carries our own User-Agent, as
// Nominatim's usage policy asks (https://operations.osmfoundation.org/policies/nominatim/).
//
// The policy also asks for at most one request a second and for answers to be cached: requests here go out one at a
// time with a second between them (this server instance; the endpoint's own rate limit holds across instances), and
// an answer is kept for a day (the same words in the same country give the same places).
//
// GEOCODER_URL points it at another Nominatim (a self-hosted one); VITE_MAP_OFF=1 or PLACE_SEARCH_OFF=1 switch it off
// (a region that may not use it: packages/core/src/regional-services.ts, "openstreetmap-nominatim"), and the admin
// is told the lookup isn't available.
import { getSiteUrl } from "./email-layout";

export type Place = { address: string; latitude: number; longitude: number };

const DEFAULT_URL = "https://nominatim.openstreetmap.org/search";
const GAP_MS = 1100;
const TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_MAX = 500;
const LIMIT = 5;

export function geocoderOn(env: Record<string, string | undefined> = process.env): boolean {
  return env.VITE_MAP_OFF !== "1" && env.PLACE_SEARCH_OFF !== "1";
}

/** The words as they are looked up and cached: one space between words, lower case. */
export function normaliseWords(q: string): string {
  return q.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase().slice(0, 120);
}

/** Nominatim's answer (jsonv2) to our places: only rows with a name and a position that make sense. */
export function placesOf(body: unknown): Place[] {
  if (!Array.isArray(body)) return [];
  const out: Place[] = [];
  for (const row of body) {
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    const address = typeof r.display_name === "string" ? r.display_name.trim().slice(0, 200) : "";
    const latitude = Number(r.lat);
    const longitude = Number(r.lon);
    if (!address || !Number.isFinite(latitude) || !Number.isFinite(longitude)) continue;
    if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) continue;
    // 6 decimals is about 10 cm: no need for more.
    out.push({ address, latitude: Math.round(latitude * 1e6) / 1e6, longitude: Math.round(longitude * 1e6) / 1e6 });
    if (out.length >= LIMIT) break;
  }
  return out;
}

/** The request: the words, the club's country first (not only), the answer in the asker's language. */
export function searchUrl(q: string, opts: { country?: string; lang?: string; base?: string } = {}): string {
  const url = new URL(opts.base || DEFAULT_URL);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("q", q);
  url.searchParams.set("limit", String(LIMIT));
  url.searchParams.set("addressdetails", "0");
  if (opts.country && /^[A-Z]{2}$/.test(opts.country)) url.searchParams.set("countrycodes", opts.country.toLowerCase());
  if (opts.lang && /^[a-z]{2}$/.test(opts.lang)) url.searchParams.set("accept-language", opts.lang);
  return url.toString();
}

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export type Geocoder = {
  search: (q: string, opts?: { country?: string; lang?: string }) => Promise<Place[] | "unavailable">;
};

/** A geocoder with its own queue and cache (one per server instance; the tests make their own). */
export function makeGeocoder(deps: { fetch?: Fetch; now?: () => number; wait?: (ms: number) => Promise<void>; env?: Record<string, string | undefined> } = {}): Geocoder {
  const doFetch: Fetch = deps.fetch ?? ((url, init) => fetch(url, init));
  const now = deps.now ?? (() => Date.now());
  const wait = deps.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const env = deps.env ?? process.env;
  const cache = new Map<string, { at: number; places: Place[] }>();
  let queue: Promise<unknown> = Promise.resolve();
  let last = 0;

  const ask = async (url: string): Promise<Place[] | "unavailable"> => {
    const gap = last + GAP_MS - now();
    if (gap > 0) await wait(gap);
    last = now();
    try {
      const res = await doFetch(url, {
        headers: { "user-agent": `Luvallplay/1.0 (+${getSiteUrl()})`, accept: "application/json" },
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) return "unavailable";
      return placesOf(await res.json());
    } catch {
      return "unavailable";
    }
  };

  return {
    async search(q, opts = {}) {
      if (!geocoderOn(env)) return "unavailable";
      const words = normaliseWords(q);
      if (words.length < 3) return [];
      const key = `${opts.country ?? ""}|${opts.lang ?? ""}|${words}`;
      const hit = cache.get(key);
      if (hit && now() - hit.at < TTL_MS) return hit.places;
      const url = searchUrl(words, { ...opts, base: env.GEOCODER_URL?.trim() || undefined });
      // One at a time: the next waits for this one (and its gap) whatever happens to it.
      const answer = queue.then(() => ask(url));
      queue = answer.catch(() => undefined);
      const places = await answer;
      if (places !== "unavailable") {
        if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string);
        cache.set(key, { at: now(), places });
      }
      return places;
    },
  };
}

let shared: Geocoder | null = null;
/** This server instance's geocoder. */
export function geocoder(): Geocoder {
  return (shared ??= makeGeocoder());
}
