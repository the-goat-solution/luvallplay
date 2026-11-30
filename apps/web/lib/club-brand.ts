// The club's name, locale and membership days, for wording (Track A step A2,
// build plan §6.2.4 layer 3: "nothing club-specific is written in admin
// code"). Like lib/money.ts for the currency: one place answers, so pages,
// emails, exports and payment descriptions stop typing "Three Wolves",
// "en-NZ", "NZD" and "Friday" themselves. tests/club-literals.test.ts fails
// on a new copy.
//
// Which club answers (A2 part 3): a deployment serves one club, like the
// club's terms (lib/club-terms.ts). Three Wolves' deployment starts from the
// built-in values (lib/constants.ts); the root layout, ClubProvider and
// lib/club.ts's clubBrand() then apply the brand of the club's settings
// (brandOf), so another club's emails, receipts and exports say its own
// name, short name, locale, currency and days. Server code that has the
// club's brand in hand passes it (the exports do); the helpers below read
// the applied one.
//
// Synchronous on purpose: client components use it too. No database here.
import type { ClubConfig } from "@luvallplay/core/club-config";
import {
  CLUB_CONTACT_EMAIL,
  CLUB_COUNTRY,
  CLUB_CURRENCY,
  CLUB_EMAIL_LOGO_DARK_PATH,
  CLUB_EMAIL_LOGO_PATH,
  CLUB_LOCALE,
  CLUB_NAME,
  CLUB_PLACE,
  CLUB_SHORT_NAME,
  CLUB_SLUG,
  CLUB_TIME_ZONE,
  MEMBERSHIP_ACCESS_DAYS,
  type MembershipDay,
} from "./constants.ts";
import { BUILT_IN_CLUB, DeploymentSettingsError, tenantSlugSetting } from "./tenant-settings.ts";

/** Everything a club's wording needs: what lib/club-brand.ts answers with. */
export type ClubBrand = {
  slug: string;
  /** The full name ("… Badminton Club"). */
  name: string;
  /** The short name (email subjects, payment descriptions). */
  shortName: string;
  /** BCP 47, for dates and numbers ("en-NZ"). */
  locale: string;
  /** ISO 4217 ("NZD"). */
  currency: string;
  /** IANA time zone. */
  timeZone: string;
  /** ISO country code, as "… time" is written ("NZ time"). */
  country: string;
  /** Where the club is ("Christchurch, NZ"); empty when the club hasn't said. */
  place: string;
  /** The club's public inbox; empty when the club hasn't said. */
  contactEmail: string;
  /** Logo paths under the site for emails; empty until the club has a theme (step A3). */
  emailLogoPath: string;
  emailLogoDarkPath: string;
  /** The weekdays a membership can be for, in the club's order. */
  membershipDays: MembershipDay[];
};

/** Three Wolves' brand: the built-in values. */
export const BUILT_IN_BRAND: ClubBrand = Object.freeze({
  slug: CLUB_SLUG,
  name: CLUB_NAME,
  shortName: CLUB_SHORT_NAME,
  locale: CLUB_LOCALE,
  currency: CLUB_CURRENCY,
  timeZone: CLUB_TIME_ZONE,
  country: CLUB_COUNTRY,
  place: CLUB_PLACE,
  contactEmail: CLUB_CONTACT_EMAIL,
  emailLogoPath: CLUB_EMAIL_LOGO_PATH,
  emailLogoDarkPath: CLUB_EMAIL_LOGO_DARK_PATH,
  membershipDays: [...MEMBERSHIP_ACCESS_DAYS],
}) as ClubBrand;

/** "en" + "NZ" → "en-NZ"; anything Intl can't read → "en". */
function localeOf(language: string | undefined, country: string): string {
  try {
    return Intl.getCanonicalLocales(`${language || "en"}-${country}`)[0];
  } catch {
    return "en";
  }
}

/**
 * A club's brand from its settings. The place, inbox and logo have no
 * setting yet: only the built-in club has them (another club's are empty,
 * never Three Wolves').
 */
export function brandOf(config: ClubConfig): ClubBrand {
  const builtIn = config.slug === BUILT_IN_BRAND.slug;
  return {
    slug: config.slug,
    name: config.name,
    shortName: config.shortName || config.name,
    locale: localeOf(config.languages[0], config.country),
    currency: config.currency,
    timeZone: config.timezone,
    country: config.country,
    place: builtIn ? BUILT_IN_BRAND.place : "",
    contactEmail: builtIn ? BUILT_IN_BRAND.contactEmail : "",
    emailLogoPath: builtIn ? BUILT_IN_BRAND.emailLogoPath : "",
    emailLogoDarkPath: builtIn ? BUILT_IN_BRAND.emailLogoDarkPath : "",
    membershipDays: config.memberships.days as MembershipDay[],
  };
}

// Three Wolves' brand only on Three Wolves' deployment (audit C7), as with the
// club's terms. Any other club starts with its slug for a name and nothing
// else of Three Wolves', until its settings are applied.
function startingBrand(): ClubBrand {
  let slug: string;
  try {
    slug = tenantSlugSetting();
  } catch (err) {
    if (!(err instanceof DeploymentSettingsError)) throw err;
    slug = "";
  }
  if (slug === BUILT_IN_CLUB) return BUILT_IN_BRAND;
  return { ...BUILT_IN_BRAND, slug, name: slug, shortName: slug, place: "", contactEmail: "", emailLogoPath: "", emailLogoDarkPath: "" };
}

let current: ClubBrand = startingBrand();

/** Use this club's brand from now on (one club per deployment; see the top of the file). */
export function applyClubBrand(brand: ClubBrand): void {
  current = brand;
}

/** The brand the helpers below answer with. */
export function currentClubBrand(): ClubBrand {
  return current;
}

/** The club's full name ("… Badminton Club"): letterheads, report headers, file authors. */
export function clubName(): string {
  return current.name;
}

/** The club's short name: the admin's top-left corner, email subjects, payment descriptions. */
export function clubShortName(): string {
  return current.shortName;
}

/** Where the club is, as an email footer says it ("Christchurch, NZ"). */
export function clubPlace(): string {
  return current.place;
}

/** The club's public inbox: shown to members, and where alerts go when no other address is set. */
export function clubContactEmail(): string {
  return current.contactEmail;
}

/** The club's logo for emails, as a path under the site ("/uploads/…"); `dark` is the one for dark backgrounds. */
export function clubEmailLogoPath(dark = false): string {
  return dark ? current.emailLogoDarkPath : current.emailLogoPath;
}

/** An amount in major units with the currency code, as receipts and emails write it: "NZD $33.00". */
export function clubAmountWithCode(major: number): string {
  return `${current.currency} ${new Intl.NumberFormat(clubLocale(), { style: "currency", currency: current.currency }).format(major)}`;
}

/** The club's slug, for file names ("<slug>-financials.xlsx"). */
export function clubSlug(): string {
  return current.slug;
}

/** The locale the club's dates and numbers are written in. */
export function clubLocale(): string {
  return current.locale;
}

/** The club's currency code as people read it ("NZD"), for field labels. */
export function clubCurrencyCode(): string {
  return current.currency;
}

/** A round amount in major units, written for a sentence: "$0", "$1,000,000". */
export function clubRoundAmount(major: number): string {
  return new Intl.NumberFormat(clubLocale(), { style: "currency", currency: current.currency, maximumFractionDigits: 0 }).format(major);
}

/** A date in the club's locale. Pass `timeZone: "UTC"` for a calendar day key, nothing for an instant (the club's time zone). */
export function clubDate(value: Date | string | number, options: Intl.DateTimeFormatOptions = {}): string {
  return new Date(value).toLocaleDateString(clubLocale(), { timeZone: current.timeZone, ...options });
}

/** A date and time in the club's locale and time zone. */
export function clubDateTime(value: Date | string | number, options: Intl.DateTimeFormatOptions = {}): string {
  return new Date(value).toLocaleString(clubLocale(), { timeZone: current.timeZone, ...options });
}

// ── Membership days ─────────────────────────────────────────────────────────

/** The weekdays a membership can be for, in the club's order. */
export function membershipDays(): MembershipDay[] {
  return [...current.membershipDays];
}

/** A posted value as one of the club's membership days (the first one when it isn't). */
export function parseMembershipDay(value: unknown): MembershipDay {
  const days = membershipDays();
  return days.find((d) => d === value) ?? days[0];
}

/** "Friday" */
export function weekdayName(day: string): string {
  return day.charAt(0).toUpperCase() + day.slice(1);
}

/** "Fridays" */
export function weekdayPlural(day: string): string {
  return `${weekdayName(day)}s`;
}

/** "Friday and Wednesday" */
export function membershipDayList(): string {
  const names = membershipDays().map(weekdayName);
  return names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

// ── Payment descriptions (what the member sees on a receipt or statement) ───

/** "Three Wolves — Monthly Membership (Friday)" */
export function membershipDescription(plan: "monthly" | "quarterly", day: string): string {
  return `${clubShortName()} — ${plan === "monthly" ? "Monthly" : "Quarterly"} Membership (${weekdayName(day)})`;
}

/** "Three Wolves shop — Club tee (M) — cash" */
export function shopDescription(items: string, how?: string): string {
  return `${clubShortName()} shop — ${items}${how ? ` — ${how}` : ""}`;
}

// ── Spreadsheets (the admin's XLSX exports) ─────────────────────────────────

/** An Excel number format for amounts in the club's currency: '"$"#,##0.00', with red negatives when asked. */
export function excelMoneyFormat(brand: ClubBrand = current, { negativeRed = false } = {}): string {
  const nf = new Intl.NumberFormat(brand.locale, { style: "currency", currency: brand.currency });
  const symbol = nf.formatToParts(0).find((p) => p.type === "currency")?.value ?? brand.currency;
  const digits = nf.resolvedOptions().maximumFractionDigits ?? 2;
  const amount = `"${symbol}"#,##0${digits > 0 ? `.${"0".repeat(digits)}` : ""}`;
  return negativeRed ? `${amount};[Red]-${amount}` : amount;
}

/** A moment as the club writes it in a spreadsheet: "27 Nov 2026, 8:30 pm" in its locale and time zone. */
export function brandDateTime(brand: ClubBrand, value: Date | string | number): string {
  return new Intl.DateTimeFormat(brand.locale, { timeZone: brand.timeZone, dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

/** How the club's clock is named next to a time: "NZ time". */
export function clubTimeLabel(brand: ClubBrand = current): string {
  return `${brand.country} time`;
}
