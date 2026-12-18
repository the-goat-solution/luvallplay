// The club's own names in translated text (Phase 3 step 4; build plan §6.3).
//
// The dictionaries in @luvallplay/i18n say {pointsName} and {visionName}.
// Importing this file sets the built-in club's names, so every translated
// string has them wherever it is produced (pages, API routes, emails). The
// root layout and ClubProvider then set the names from the club's settings.
//
// One club per deployment (until step 11 gives each request its club), so
// one set of names per server process is correct today.
import { NEUTRAL_TERMS, currentTerms, format, fullTerms, setClubResolvers, setTerms, type ClubWords, type Terms } from "@luvallplay/i18n";
import { CLUB_TERMS } from "./constants.ts";
import { BUILT_IN_CLUB, DeploymentSettingsError, otherClubInContext, tenantSlugSetting } from "./tenant-settings.ts";

// Three Wolves' names only on Three Wolves' deployment (audit C7). Any other
// club starts from the neutral names ("Points", "Vision") until its settings
// are applied, never from Three Wolves'. With TENANT_SLUG missing on
// production the names stay neutral; the server refuses to start anyway.
function builtInClub(): boolean {
  try {
    return tenantSlugSetting() === BUILT_IN_CLUB;
  } catch (err) {
    if (err instanceof DeploymentSettingsError) return false;
    throw err;
  }
}
if (builtInClub()) setTerms(CLUB_TERMS);

// Several clubs per deployment (MULTI_CLUB, Phase 3 step 11): work running as
// a club other than the deployment's own (otherClubInContext) reads that
// club's names and words, kept here per club, never the process's one set
// (which stays the deployment's club's). Before a club's names are applied
// in this process it gets the neutral ones, never another club's.
const otherTerms = new Map<string, Required<Terms>>();
const otherWords = new Map<string, ClubWords>();
const NEUTRAL: Required<Terms> = { ...NEUTRAL_TERMS, localized: {} };
const NO_WORDS: ClubWords = { clubName: "", city: "", currency: "" };
setClubResolvers({
  terms: () => {
    const other = otherClubInContext();
    return other ? (otherTerms.get(other) ?? (other === BUILT_IN_CLUB ? fullTerms(CLUB_TERMS) : NEUTRAL)) : undefined;
  },
  words: () => {
    const other = otherClubInContext();
    return other ? (otherWords.get(other) ?? NO_WORDS) : undefined;
  },
});

/** Use the club's names from its settings. */
export function applyClubTerms(terms: Terms): void {
  const other = otherClubInContext();
  if (other) {
    if (otherTerms.size >= 1000) otherTerms.clear();
    otherTerms.set(other, fullTerms(terms));
    return;
  }
  setTerms(terms);
}

/** The club's name and town for the website's words ({clubName}, {city}), for work running as another club (server only). */
export function applyOtherClubWords(words: ClubWords): void {
  const other = otherClubInContext();
  if (!other) return;
  if (otherWords.size >= 1000) otherWords.clear();
  otherWords.set(other, words);
}

/** The club's name for its points ("Wolf Points" at Three Wolves), in `lang`'s own wording when it has one. */
export function pointsName(lang?: string): string {
  const t = currentTerms();
  return (lang ? t.localized?.[lang]?.pointsName : undefined) ?? t.pointsName;
}

/** The club's name for the match tracker ("Wolf Vision" at Three Wolves). */
export function visionName(lang?: string): string {
  const t = currentTerms();
  return (lang ? t.localized?.[lang]?.visionName : undefined) ?? t.visionName;
}

/** The title of the top seat on the points board ("Alpha Wolf" at Three Wolves). */
export function alphaName(lang?: string): string {
  const t = currentTerms();
  return (lang ? t.localized?.[lang]?.alphaName : undefined) ?? t.alphaName;
}

/** The title of the seats below it ("Silver Wolf" at Three Wolves). */
export function silverName(lang?: string): string {
  const t = currentTerms();
  return (lang ? t.localized?.[lang]?.silverName : undefined) ?? t.silverName;
}

/** Fills {pointsName}, {visionName}, {alphaName} and {silverName} in text that isn't in the dictionaries (emails, admin screens). */
export function withTerms(text: string, lang?: string): string {
  return format(text, undefined, lang);
}

function fill(value: unknown, lang?: string): unknown {
  if (typeof value === "string") return withTerms(value, lang);
  if (Array.isArray(value)) return value.map((item) => fill(item, lang));
  if (value && typeof value === "object") return termed(value as object, lang);
  return value;
}

/**
 * A copy table (an object of strings, functions that return strings, and
 * nested tables) with the club's terms filled in as each entry is read. For
 * tables written at module level, before the club is known.
 */
export function termed<T extends object>(table: T, lang?: string): T {
  return new Proxy(table, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value === "string") return withTerms(value, lang);
      if (typeof value === "function") {
        return (...args: unknown[]) => {
          const out = (value as (...a: unknown[]) => unknown).apply(target, args);
          return typeof out === "string" ? withTerms(out, lang) : out;
        };
      }
      if (Array.isArray(value)) return value.map((item) => fill(item, lang));
      if (value && typeof value === "object" && !Array.isArray(value)) return termed(value as object, lang);
      return value;
    },
  });
}

/** The club's word for one player ("Wolf" at Three Wolves; "Player" for a club without one). */
export function playerWord(lang?: string): string {
  const t = currentTerms() as ReturnType<typeof currentTerms> & { playerName?: string; localized?: Record<string, { playerName?: string }> };
  return (lang ? t.localized?.[lang]?.playerName : undefined) ?? t.playerName ?? "Player";
}
