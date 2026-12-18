// The shared pieces of every namespace: the languages the club speaks, the
// shape of a dictionary, and how {var} placeholders are filled.
//
// LANGS is the languages with COMPLETE text (every string required): English and Vietnamese. Te reo Maori ("mi")
// is deliberately not in it: it is optional and partial, only in the players' app, and only where
// packages/i18n/src/app-mi.ts has words (everything else falls back to English, key by key).
//
// Chinese, Simplified script ("zh", BCP-47 "zh-Hans") is on its way to being a FULL language (en, vi and zh all
// complete) but is rolled out in phases (docs/plans/build-sheet/3-week-build-sheet.md, Z1-Z6, docs/i18n/zh-chinese.md).
// Until it is complete it is typed like te reo Maori: PartialMessages, per-key fallback to English, players' app
// only, and NOT in LANGS, so the many Record<Lang, ...> dictionaries, the admin and the website keep treating it as
// unsupported (they read English). Flipping it to required later is one line: ZH_COMPLETE below.

export const LANGS = ["en", "vi"] as const;
export type Lang = (typeof LANGS)[number];

/**
 * The languages an ACCOUNT can have (`players.lang`, the API's `langSchema`): the complete ones plus Chinese, which a
 * person may save so their choice follows them to other devices. Server-sent text (notices, emails, the admin) is
 * written in `Lang` only: use `serverLang()` to turn an account's language into one of those.
 */
export const ACCOUNT_LANGS = [...LANGS, "zh"] as const;
export type AccountLang = (typeof ACCOUNT_LANGS)[number];

/** The language server-sent text (emails, notices, the admin) is written in for an account's language: Vietnamese for "vi", English for everything else (Chinese included: docs/NOTIFICATIONS.md, English-only for zh). */
export function serverLang(lang: string | null | undefined): Lang {
  return lang === "vi" ? "vi" : "en";
}

/**
 * Chinese is still being translated (Z1-Z4). While false, `zh` dictionaries are PartialMessages and a missing key
 * reads in English. When the last namespace is done (Z4), set this to true: apps/app/tests/zh-chinese.test.ts then
 * requires every zh key in every namespace, exactly as for Vietnamese. See docs/i18n/zh-chinese.md.
 */
export const ZH_COMPLETE: boolean = false;

/** Every key of a namespace, each a string. Vietnamese dictionaries use this so a missing key is a type error. */
export type Messages<K extends string> = { readonly [P in K]: string };

/**
 * A partial dictionary: any subset of a namespace's keys. Te reo Maori ("mi") uses this: it is an optional third
 * language that may have gaps, and a key it has no words for reads in English. English and Vietnamese keep
 * `Messages`, so a missing key there is still a type error. See docs/i18n/te-reo-maori.md.
 */
export type PartialMessages<K extends string> = { readonly [P in K]?: string };
// (Chinese, "zh", uses it too until ZH_COMPLETE is true.)

export type Vars = Record<string, string | number>;

/**
 * A club's own names for things (build plan §6.3: "Wolf Points" is Three
 * Wolves' term, not the platform's). Dictionaries write {pointsName} and
 * {visionName}; format() fills them. The neutral names are the platform's;
 * the app sets the club's (setTerms).
 */
export type Terms = {
  pointsName: string;
  visionName: string;
  /** The titles of the top seat and the seats below it on the points board. */
  alphaName?: string;
  silverName?: string;
  localized?: Readonly<Record<string, { pointsName?: string; visionName?: string; alphaName?: string; silverName?: string }>>;
};
export const NEUTRAL_TERMS: Required<Omit<Terms, "localized">> = { pointsName: "Points", visionName: "Vision", alphaName: "Top seat", silverName: "Runner-up seat" };
let terms: Required<Terms> = { ...NEUTRAL_TERMS, localized: {} };

/** Use this club's names in every translated string from now on. */
export function setTerms(next: Terms): void {
  terms = fullTerms(next);
}
/**
 * The terms (and, below, the club words) are one value per process: the
 * deployment's club. A server that runs work for several clubs (Phase 3
 * step 11, MULTI_CLUB) answers for the club the work runs as through this
 * hook; it returns undefined to keep the process's own value (the client,
 * and any work for the deployment's own club).
 */
let termsResolver: (() => Required<Terms> | undefined) | null = null;
let wordsResolver: (() => ClubWords | undefined) | null = null;
export function setClubResolvers(resolvers: { terms?: () => Required<Terms> | undefined; words?: () => ClubWords | undefined }): void {
  termsResolver = resolvers.terms ?? null;
  wordsResolver = resolvers.words ?? null;
}

/** A club's terms as setTerms() would store them (the neutral name where it has none). */
export function fullTerms(next: Terms): Required<Terms> {
  return {
    pointsName: next.pointsName || NEUTRAL_TERMS.pointsName,
    visionName: next.visionName || NEUTRAL_TERMS.visionName,
    alphaName: next.alphaName || NEUTRAL_TERMS.alphaName,
    silverName: next.silverName || NEUTRAL_TERMS.silverName,
    localized: next.localized ?? {},
  };
}

export function currentTerms(): Required<Terms> {
  return termsResolver?.() ?? terms;
}

/**
 * The club's own name and town in the website's text: {clubName} (its short
 * name, "Three Wolves") and {city} ("Christchurch"). Empty until the website
 * sets them (setClubWords, from the club's settings); an empty one leaves its
 * placeholder as it is.
 */
export type ClubWords = { clubName: string; city: string; currency?: string };
let clubWords: ClubWords = { clubName: "", city: "", currency: "" };

/** Use this club's name and town in every translated string from now on. */
export function setClubWords(next: ClubWords): void {
  clubWords = { clubName: next.clubName, city: next.city, currency: next.currency ?? "" };
}

/**
 * Fill {name} placeholders: the caller's values, then the club's name and
 * town, then the club's terms (in `lang`'s own wording when the club has
 * one). Placeholders without a value are left as they are.
 */
export function format(template: string, vars?: Vars, lang?: string): string {
  let s = template;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  const words = wordsResolver?.() ?? clubWords;
  for (const [k, v] of Object.entries(words)) if (v && typeof v === "string" && s.includes(`{${k}}`)) s = s.split(`{${k}}`).join(v);
  const terms = currentTerms();
  const own = lang ? terms.localized?.[lang] : undefined;
  if (s.includes("{pointsName}")) s = s.split("{pointsName}").join(own?.pointsName ?? terms.pointsName);
  if (s.includes("{visionName}")) s = s.split("{visionName}").join(own?.visionName ?? terms.visionName);
  if (s.includes("{alphaName}")) s = s.split("{alphaName}").join(own?.alphaName ?? terms.alphaName);
  if (s.includes("{silverName}")) s = s.split("{silverName}").join(own?.silverName ?? terms.silverName);
  return s;
}
