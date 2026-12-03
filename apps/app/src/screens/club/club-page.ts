// The club page's small rules (screens/club/ClubSpace.tsx), pure so they are tested (tests/nav-v2.test.ts).
import { sportName } from "@luvallplay/i18n/club-page";

/**
 * The club's cover picture (build sheet C3: set by a club admin in the admin portal, shown here): `coverUrl` on the
 * club's theme or on the club, when the config carries one and it is an https address. Null otherwise: the page draws
 * the court-line motif instead, never a stock photo. (The API's config schema doesn't list the field yet: until it
 * does, this stays null and the fallback shows.)
 */
export function coverOf(config: { theme: object; club: object } | null): string | null {
  const read = (o: object | undefined) => (o as { coverUrl?: unknown } | undefined)?.coverUrl;
  const url = read(config?.theme) ?? read(config?.club);
  return typeof url === "string" && /^https:\/\/[^\s"'()]+$/.test(url) ? url : null;
}

/**
 * Where the club plays, as far as its config says: the country's name. (`club.region` is the server region that holds
 * its data, never a place.) Null for a missing or unreadable code.
 */
export function clubCountryName(country: string, lang: "en" | "vi"): string | null {
  if (!/^[A-Z]{2}$/.test(country)) return null;
  return new Intl.DisplayNames([lang], { type: "region" }).of(country) ?? null;
}

/** The club's sport in words (its first sport the app knows a name for), or null: shown only for a known club. */
export function clubSportName(sports: readonly string[], lang: "en" | "vi"): string | null {
  for (const s of sports) {
    const name = sportName(s, lang);
    if (name) return name;
  }
  return null;
}
