// Finding a club (screens/club): what matches what was typed, how far each club is, what to suggest before anything
// is typed and what might finish the typing. Pure (tests/club-search.test.ts). Distances are worked out here, on the
// device: a person's position is never sent anywhere.
import type { Club } from "../hooks.tsx";
import { foldForSearch, foldedIncludes } from "@luvallplay/core/text-fold";
import { sportName } from "@luvallplay/i18n/club-page";

export type Position = { latitude: number; longitude: number };

export type FoundClub = {
  slug: string;
  name: string;
  logoUrl: string | null;
  sports: readonly string[];
  city: string | null;
  /** The club's country as two capital letters, when the list says (absent from an older server). */
  country?: string | null;
  memberCount: number | null;
  /** Where the club plays, when its public listing says. */
  position: Position | null;
  /** The club's look, as the list sent it (components/club-look.ts). */
  theme?: Club["theme"];
};

type Lang = "en" | "vi";

export function positionOf(c: { latitude?: number | null; longitude?: number | null }): Position | null {
  return typeof c.latitude === "number" && typeof c.longitude === "number" ? { latitude: c.latitude, longitude: c.longitude } : null;
}

/** Kilometres between two points over the earth's surface (haversine). */
export function distanceKm(a: Position, b: Position): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.latitude - a.latitude) / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(rad(b.longitude - a.longitude) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** One spelling for a sport, however it was written ("Table Tennis", "table_tennis" → "table-tennis"). */
export const sportKey = (sport: string): string => sport.trim().toLowerCase().replace(/[\s_]+/g, "-");

/** What a country is called, in either language, and its code: "NZ New Zealand Niu Tơ-Di-Lân". Names come from the browser (Intl), so no list ships. */
export function countryWords(code: string | null | undefined): string[] {
  if (!code || !/^[A-Z]{2}$/.test(code)) return [];
  const names = (["en", "vi"] as const).map((l) => {
    try {
      return new Intl.DisplayNames([l], { type: "region" }).of(code);
    } catch {
      return undefined;
    }
  });
  return [code, ...names].filter((x): x is string => !!x && x !== code);
}

/** Whether every word typed is in the club's name, city, country or sports (in either language), accents or not. */
export function matchesClub(club: Pick<FoundClub, "name" | "city" | "sports" | "country">, typed: string): boolean {
  const sports = club.sports.flatMap((s) => [s, sportName(s, "en"), sportName(s, "vi")]);
  return foldedIncludes([club.name, club.city, ...countryWords(club.country), ...(club.country ? [club.country] : []), ...sports].filter(Boolean).join(" "), typed);
}

/** How far a club is, or null when either end is unknown. */
export const kmTo = (club: Pick<FoundClub, "position">, from: Position | null): number | null => (from && club.position ? distanceKm(from, club.position) : null);

/** Closest first; a club with no place on the map after them. By name where there is nothing to go by. */
export function nearestFirst<T extends Pick<FoundClub, "name" | "position">>(clubs: readonly T[], from: Position | null, lang: Lang): T[] {
  const byName = new Intl.Collator(lang).compare;
  return [...clubs].sort((a, b) => {
    const x = kmTo(a, from) ?? Infinity;
    const y = kmTo(b, from) ?? Infinity;
    return x === y ? byName(a.name, b.name) : x - y;
  });
}

/** Why a club is suggested. */
export type Reason = { kind: "play"; sport: string } | { kind: "like"; sport: string } | { kind: "city"; city: string };

export type Taste = {
  /** Sports the person says they play (their playing profile). */
  plays: readonly string[];
  /** The clubs they are already in. */
  clubs: readonly Pick<FoundClub, "slug" | "sports" | "city">[];
};

function reasonsFor(club: FoundClub, taste: Taste): Reason[] {
  const plays = new Set(taste.plays.map(sportKey));
  const theirs = new Set(taste.clubs.flatMap((c) => c.sports.map(sportKey)));
  const cities = new Set(taste.clubs.map((c) => foldForSearch(c.city ?? "")).filter(Boolean));
  const out: Reason[] = [];
  const played = club.sports.find((s) => plays.has(sportKey(s)));
  const like = played ? undefined : club.sports.find((s) => theirs.has(sportKey(s)));
  if (played) out.push({ kind: "play", sport: played });
  if (like) out.push({ kind: "like", sport: like });
  if (club.city && cities.has(foldForSearch(club.city))) out.push({ kind: "city", city: club.city });
  return out;
}

/**
 * Clubs to put forward before anything is typed: not already theirs, and sharing a sport they play (or their clubs
 * play) or a city with their clubs. Nearest first; without a position, the most reasons, then the biggest.
 */
export function suggestClubs(all: readonly FoundClub[], taste: Taste, from: Position | null, lang: Lang, max = 6): { club: FoundClub; reasons: Reason[] }[] {
  const mine = new Set(taste.clubs.map((c) => c.slug));
  const picked = all.filter((c) => !mine.has(c.slug)).map((club) => ({ club, reasons: reasonsFor(club, taste) })).filter((x) => x.reasons.length > 0);
  const byName = new Intl.Collator(lang).compare;
  // A sport they say they play counts for more than anything inferred.
  const weight = (rs: Reason[]) => rs.reduce((n, r) => n + (r.kind === "play" ? 2 : 1), 0);
  picked.sort((a, b) => {
    const x = kmTo(a.club, from) ?? Infinity;
    const y = kmTo(b.club, from) ?? Infinity;
    if (x !== y) return x - y;
    return weight(b.reasons) - weight(a.reasons) || (b.club.memberCount ?? 0) - (a.club.memberCount ?? 0) || byName(a.club.name, b.club.name);
  });
  return picked.slice(0, max);
}

/** Things that would finish what is being typed: sports, cities, then club names; those that begin with it first. */
export function completions(all: readonly FoundClub[], typed: string, lang: Lang, max = 5): string[] {
  const t = foldForSearch(typed);
  if (!t) return [];
  const words = [
    ...all.flatMap((c) => c.sports.map((s) => sportName(s, lang))),
    ...all.map((c) => c.city),
    ...all.map((c) => c.name),
  ];
  const seen = new Set<string>([t]);
  const starts: string[] = [];
  const holds: string[] = [];
  for (const word of words) {
    if (!word || !foldedIncludes(word, t)) continue;
    const key = foldForSearch(word);
    if (seen.has(key)) continue;
    seen.add(key);
    (key.startsWith(t) || key.includes(` ${t}`) ? starts : holds).push(word);
  }
  return [...starts, ...holds].slice(0, max);
}
