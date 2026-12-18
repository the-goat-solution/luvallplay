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
import { resolveClubTheme } from "@luvallplay/ui";
import {
  CLUB_BANK_ACCOUNT_NAME,
  CLUB_BANK_ACCOUNT_NUMBER,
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
import { BUILT_IN_CLUB, DeploymentSettingsError, otherClubInContext, tenantSlugSetting } from "./tenant-settings.ts";

/** The colours and type an email is drawn in (lib/email-layout.ts). */
export type EmailPalette = {
  /** Headings, the header band. */
  primary: string;
  /** The footer band. */
  primaryStrong: string;
  /** Buttons. */
  accent: string;
  /** Links in the text (readable on the card). */
  link: string;
  /** Text on a button. */
  onAccent: string;
  /** The card, and the page around it. */
  surface: string;
  surfaceSunken: string;
  ink: string;
  inkMuted: string;
  /** Text on the footer band. */
  footerInk: string;
  font: string;
};

/** Three Wolves' emails, exactly as they have always been drawn. */
export const BUILT_IN_EMAIL_PALETTE: EmailPalette = Object.freeze({
  primary: "#184467",
  primaryStrong: "#0e2c3f",
  accent: "#C4892A",
  link: "#C4892A",
  onAccent: "#fcfbf2",
  surface: "#fcfbf2",
  surfaceSunken: "#f2efe3",
  ink: "#0d1b26",
  inkMuted: "#3a526a",
  footerInk: "#b4ccd9",
  font: "'Montserrat','Helvetica Neue',Helvetica,Arial,sans-serif",
}) as EmailPalette;

/** A club's email palette from its stored theme: its scheme or imported brand, in the light mode. */
export function emailPaletteOf(storedTheme: unknown, slug: string): EmailPalette {
  const t = resolveClubTheme(storedTheme, slug).light;
  return {
    primary: t.primary,
    primaryStrong: t["primary-strong"] ?? t.primary,
    accent: t.accent,
    // A scheme's accent is a bright highlight (lime, yellow): fine as a button, too light as text.
    link: t.primary,
    onAccent: t["on-accent"],
    surface: t.surface,
    surfaceSunken: t["surface-sunken"] ?? t.surface,
    ink: t.ink,
    inkMuted: t["ink-muted"],
    footerInk: t["on-primary-strong"] ?? t["on-primary"],
    // The club's text font where the reader has it, then the email-safe ones.
    // Single quotes only: the font goes inside an HTML style="…" attribute.
    font: `${t["font-text"].replace(/"/g, "'")}, Helvetica, Arial, sans-serif`,
  };
}

/** True when the club stored a look of its own (a scheme or an imported brand). */
function hasOwnLook(theme: unknown): boolean {
  if (!theme || typeof theme !== "object" || Array.isArray(theme)) return false;
  const t = theme as Record<string, unknown>;
  return typeof t.scheme === "string" || (typeof t.light === "object" && t.light !== null);
}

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
  /** The account members pay by bank transfer; both empty when the club hasn't said. */
  bankAccountName: string;
  bankAccountNumber: string;
  /** Logo paths under the site for emails; empty until the club has a theme (step A3). */
  emailLogoPath: string;
  emailLogoDarkPath: string;
  /** The colours and font of its emails. */
  email: EmailPalette;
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
  bankAccountName: CLUB_BANK_ACCOUNT_NAME,
  bankAccountNumber: CLUB_BANK_ACCOUNT_NUMBER,
  emailLogoPath: CLUB_EMAIL_LOGO_PATH,
  emailLogoDarkPath: CLUB_EMAIL_LOGO_DARK_PATH,
  email: BUILT_IN_EMAIL_PALETTE,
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
 * A club's brand from its settings. The inbox and place are the club's
 * settings (the built-in club falls back to its own, any other club to none);
 * the email logo and colours come from its theme. Never Three Wolves' for
 * another club.
 */
export function brandOf(config: ClubConfig): ClubBrand {
  const builtIn = config.slug === BUILT_IN_BRAND.slug;
  const theme = config.theme;
  const stored = theme && typeof theme === "object" && !Array.isArray(theme) ? (theme as Record<string, unknown>) : {};
  const ownLook = hasOwnLook(theme);
  const path = (v: unknown) => (typeof v === "string" && /^(https:\/\/|\/)[^\s"'<>]+$/.test(v) ? v : "");
  // The email logo: the theme's own, else (another club) its main logo; Three Wolves keeps its email files.
  const logo = path(stored.emailLogoUrl) || (builtIn ? BUILT_IN_BRAND.emailLogoPath : path(stored.logoUrl));
  const logoDark = path(stored.emailLogoDarkUrl) || (builtIn ? BUILT_IN_BRAND.emailLogoDarkPath : logo);
  return {
    slug: config.slug,
    name: config.name,
    shortName: config.shortName || config.name,
    locale: localeOf(config.languages[0], config.country),
    currency: config.currency,
    timeZone: config.timezone,
    country: config.country,
    place: config.place ?? (builtIn ? BUILT_IN_BRAND.place : ""),
    contactEmail: config.contactEmail ?? (builtIn ? BUILT_IN_BRAND.contactEmail : ""),
    bankAccountName: config.bankAccountName ?? (builtIn ? BUILT_IN_BRAND.bankAccountName : ""),
    bankAccountNumber: config.bankAccountNumber ?? (builtIn ? BUILT_IN_BRAND.bankAccountNumber : ""),
    emailLogoPath: logo,
    emailLogoDarkPath: logoDark,
    email: builtIn && !ownLook ? BUILT_IN_EMAIL_PALETTE : emailPaletteOf(theme, config.slug),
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
  return neutralBrand(slug);
}

/** A club's brand before its settings are applied: its slug for a name, and nothing of Three Wolves' but for Three Wolves. */
function neutralBrand(slug: string): ClubBrand {
  if (slug === BUILT_IN_CLUB) return BUILT_IN_BRAND;
  return { ...BUILT_IN_BRAND, slug, name: slug, shortName: slug, place: "", contactEmail: "", bankAccountName: "", bankAccountNumber: "", emailLogoPath: "", emailLogoDarkPath: "", email: emailPaletteOf(null, slug) };
}

let current: ClubBrand = startingBrand();

// Several clubs per deployment (MULTI_CLUB, Phase 3 step 11): work running as
// a club other than the deployment's own (otherClubInContext) reads and
// applies that club's brand here, never `current`, which stays the
// deployment's club's. A club whose brand hasn't been applied in this
// process gets its neutral brand: never another club's name, inbox or bank
// account.
const others = new Map<string, ClubBrand>();

/** Use this club's brand from now on (one club per deployment; see the top of the file). */
export function applyClubBrand(brand: ClubBrand): void {
  const other = otherClubInContext();
  if (other) {
    // Only the brand of the club the work runs as is kept for it.
    if (brand.slug !== other) return;
    if (others.size >= 1000) others.clear();
    others.set(other, brand);
    return;
  }
  current = brand;
}

/** The brand the helpers below answer with. */
export function currentClubBrand(): ClubBrand {
  const other = otherClubInContext();
  if (other) return others.get(other) ?? neutralBrand(other);
  return current;
}

/** The club's full name ("… Badminton Club"): letterheads, report headers, file authors. */
export function clubName(): string {
  return currentClubBrand().name;
}

/** The club's short name: the admin's top-left corner, email subjects, payment descriptions. */
export function clubShortName(): string {
  return currentClubBrand().shortName;
}

/** Where the club is, as an email footer says it ("Christchurch, NZ"). */
export function clubPlace(): string {
  return currentClubBrand().place;
}

/** The club's public inbox: shown to members, and where alerts go when no other address is set. */
export function clubContactEmail(): string {
  return currentClubBrand().contactEmail;
}

/** The account members pay by bank transfer, or null when the club hasn't given both its name and number. */
export function clubBankAccount(): { name: string; number: string } | null {
  return currentClubBrand().bankAccountName && currentClubBrand().bankAccountNumber ? { name: currentClubBrand().bankAccountName, number: currentClubBrand().bankAccountNumber } : null;
}

/** The club's logo for emails, as a path under the site ("/uploads/…"); `dark` is the one for dark backgrounds. */
export function clubEmailLogoPath(dark = false): string {
  return dark ? currentClubBrand().emailLogoDarkPath : currentClubBrand().emailLogoPath;
}

/** An amount in major units with the currency code, as receipts and emails write it: "NZD $33.00". */
export function clubAmountWithCode(major: number): string {
  return `${currentClubBrand().currency} ${new Intl.NumberFormat(clubLocale(), { style: "currency", currency: currentClubBrand().currency }).format(major)}`;
}

/** The club's slug, for file names ("<slug>-financials.xlsx"). */
export function clubSlug(): string {
  return currentClubBrand().slug;
}

/** The locale the club's dates and numbers are written in. */
export function clubLocale(): string {
  return currentClubBrand().locale;
}

/** The club's currency code as people read it ("NZD"), for field labels. */
export function clubCurrencyCode(): string {
  return currentClubBrand().currency;
}

/** A round amount in major units, written for a sentence: "$0", "$1,000,000". */
export function clubRoundAmount(major: number): string {
  return new Intl.NumberFormat(clubLocale(), { style: "currency", currency: currentClubBrand().currency, maximumFractionDigits: 0 }).format(major);
}

/** A date in the club's locale. Pass `timeZone: "UTC"` for a calendar day key, nothing for an instant (the club's time zone). */
export function clubDate(value: Date | string | number, options: Intl.DateTimeFormatOptions = {}): string {
  return new Date(value).toLocaleDateString(clubLocale(), { timeZone: currentClubBrand().timeZone, ...options });
}

/** A date and time in the club's locale and time zone. */
export function clubDateTime(value: Date | string | number, options: Intl.DateTimeFormatOptions = {}): string {
  return new Date(value).toLocaleString(clubLocale(), { timeZone: currentClubBrand().timeZone, ...options });
}

// ── Membership days ─────────────────────────────────────────────────────────

/** The weekdays a membership can be for, in the club's order. */
export function membershipDays(): MembershipDay[] {
  return [...currentClubBrand().membershipDays];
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
