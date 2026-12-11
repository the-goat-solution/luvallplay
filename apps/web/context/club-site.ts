// What the website shows of the club it serves (one club per deployment):
// its name and town in the text ({clubName}, {city}), its logo, its page
// titles, and which content is Three Wolves' own (its photos, venue, address,
// reviews, phone and Facebook page) and so shown on Three Wolves' site only.
// Pure: tests run it as is.
import type { ClubWords } from "@luvallplay/i18n";
import type { ClubBrand } from "../lib/club-brand.ts";
import { CLUB_SLUG, GALLERY_IMAGES } from "../lib/constants.ts";

type Brand = Pick<ClubBrand, "slug" | "name" | "shortName" | "place" | "country"> & { currency?: string };

/** True on Three Wolves' own site: its photos, venue, reviews and contact show there only. */
export function isThreeWolves(brand: Pick<ClubBrand, "slug">): boolean {
  return brand.slug === CLUB_SLUG;
}

/** The town for a sentence: the club's place without its country code ("Christchurch, NZ" → "Christchurch"), else its country's name. */
export function cityOf(place: string, country: string): string {
  const town = place.replace(/,\s*[A-Z]{2}\s*$/, "").trim();
  if (town) return town;
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(country) ?? "";
  } catch {
    return "";
  }
}

/** {clubName} (the short name) and {city}, for the website's translated text. */
export function clubWordsOf(brand: Brand): ClubWords {
  return { clubName: brand.shortName || brand.name, city: cityOf(brand.place, brand.country), currency: brand.currency ?? "" };
}

/**
 * The club's logo for the website, or null when it has none (a wordmark of
 * its name stands in). `onDark` is the one drawn on dark backgrounds. Three
 * Wolves keeps its own files; another club's comes from its theme.
 */
export function clubLogoUrl(brand: Pick<ClubBrand, "slug" | "emailLogoPath" | "emailLogoDarkPath">, onDark = false): string | null {
  if (isThreeWolves(brand)) return onDark ? "/uploads/three-wolves-logo-white-mini.png" : "/uploads/three-wolves-logo-transparent.svg";
  return (onDark ? brand.emailLogoDarkPath : brand.emailLogoPath) || null;
}

const THREE_WOLVES_PHOTOS = new Set<string>(GALLERY_IMAGES.map((img) => img.src));

/** The photos a club's site shows: Three Wolves' bundled photos stay on its own site. */
export function clubPhotos<T extends { src: string }>(photos: T[], brand: Pick<ClubBrand, "slug">): T[] {
  return isThreeWolves(brand) ? photos : photos.filter((p) => !THREE_WOLVES_PHOTOS.has(p.src));
}

/** The titles and descriptions of the club's standalone pages. */
export function clubPageMeta(brand: Pick<ClubBrand, "name" | "shortName">, visionName = "") {
  const short = brand.shortName || brand.name;
  return {
    miniGame: { title: `Mini Game — Round Robin | ${short}`, description: `${short} doubles round robin: teams, games and live standings.` },
    casualPlay: { title: `Casual Play — Court Board | ${short}`, description: `${short} casual play: live courts, who's up next and the waiting queue.` },
    gallery: { title: `Gallery — ${brand.name}`, description: `Photos from ${short} play days, shared by the club and its players.` },
    profile: { title: `My ${short}` },
    label: { title: `${visionName} labelling | ${short}` },
  };
}
