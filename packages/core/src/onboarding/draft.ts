// A new club's answers in the platform console's wizard (lane O), and the
// rows a club is made of. Pure: no database, no framework.
//
// The answers are saved as the admin goes (the club_onboardings row, a
// platform table); nothing of the club itself exists until Create. The rows
// built here are the same columns the seeds write (scripts/db/
// seed-five-foxes.mjs writeClub), with every setting parseClubConfig asks
// for, so a new club's settings load with no "problems".
import { WEEKDAYS, countryOf, DEFAULT_COUNTRY, isTimeZone, ONBOARDING_SPORTS, type Weekday } from "./countries.ts";

export const PRESETS = ["free-social", "social", "competitive", "academy"] as const;
export type Preset = (typeof PRESETS)[number];

/** Modules each starter preset switches on beyond the core (build plan §6.2.3). */
export const PRESET_MODULES: Record<Preset, readonly string[]> = {
  "free-social": [],
  social: ["court-board", "casual-play"],
  competitive: ["court-board", "casual-play", "round-robin", "arena", "gallery"],
  academy: ["court-board", "casual-play", "memberships", "day-requests"],
};

export type PlayDay = { day: Weekday; start: string; end: string; venue: string; courts: number };

export type Draft = {
  club: {
    name: string;
    shortName: string;
    slug: string;
    sport: string;
    country: string;
    city: string;
    timezone: string;
    contactEmail: string;
    languages: ("en" | "vi")[];
  };
  owner: { name: string; email: string };
  look: {
    /** One of the 12 schemes, or null for the club's own two colours. */
    scheme: string | null;
    primary: string;
    accent: string;
    logoUrl: string | null;
    font: { family: string; src: string } | null;
  };
  setup: {
    preset: Preset;
    paymentMode: "free" | "offline";
    playDays: PlayDay[];
    /** Memberships (offline clubs only): monthly and quarterly cycles on the play days. */
    memberships: boolean;
    /**
     * The account members pay by bank transfer (offline clubs), as the bank
     * writes it; tenants.bank_details account_name and account_number. Both
     * optional: without them the club's emails ask members to contact it.
     */
    bankAccountName: string;
    bankAccountNumber: string;
  };
};

export const EMPTY_DRAFT: Draft = {
  club: { name: "", shortName: "", slug: "", sport: "badminton", country: DEFAULT_COUNTRY.code, city: "", timezone: DEFAULT_COUNTRY.timezone, contactEmail: "", languages: ["en"] },
  owner: { name: "", email: "" },
  look: { scheme: "court-green", primary: "", accent: "", logoUrl: null, font: null },
  setup: { preset: "social", paymentMode: "free", playDays: [], memberships: false, bankAccountName: "", bankAccountNumber: "" },
};

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** "Kea Shuttlers Badminton Club" → "kea-shuttlers-badminton-club" (what tenants_slug_check allows). */
export function slugify(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
}

export const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** Hosts the platform keeps for itself (build plan §6.4), never a club's subdomain. */
export const RESERVED_SLUGS = new Set(["www", "app", "api", "admin", "mail", "help", "status", "static", "assets", "luvallplay", "platform", "support", "login", "auth"]);
const EMAIL_RE = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

/** Whatever was stored, as a complete draft (unknown or malformed values fall back to the empty draft's). */
export function readDraft(raw: unknown): Draft {
  const d = isObj(raw) ? raw : {};
  const club = isObj(d.club) ? d.club : {};
  const owner = isObj(d.owner) ? d.owner : {};
  const look = isObj(d.look) ? d.look : {};
  const setup = isObj(d.setup) ? d.setup : {};
  const country = countryOf(str(club.country, 2)) ?? DEFAULT_COUNTRY;
  const timezone = isTimeZone(str(club.timezone, 60)) ? str(club.timezone, 60) : country.timezone;
  const languages = (Array.isArray(club.languages) ? club.languages : []).filter((l): l is "en" | "vi" => l === "en" || l === "vi");
  const font = isObj(look.font) && str(look.font.family, 60) && str(look.font.src, 500) ? { family: str(look.font.family, 60), src: str(look.font.src, 500) } : null;
  const playDays = (Array.isArray(setup.playDays) ? setup.playDays : []).slice(0, 7).flatMap((p): PlayDay[] => {
    if (!isObj(p) || !(WEEKDAYS as readonly string[]).includes(String(p.day))) return [];
    const courts = Number(p.courts);
    return [{ day: p.day as Weekday, start: str(p.start, 5), end: str(p.end, 5), venue: str(p.venue, 120), courts: Number.isInteger(courts) && courts >= 1 && courts <= 40 ? courts : 2 }];
  });
  return {
    club: {
      name: str(club.name, 80),
      shortName: str(club.shortName, 40),
      slug: str(club.slug, 40).toLowerCase(),
      sport: (ONBOARDING_SPORTS as readonly string[]).includes(str(club.sport, 30)) ? str(club.sport, 30) : EMPTY_DRAFT.club.sport,
      country: country.code,
      city: str(club.city, 80),
      timezone,
      contactEmail: str(club.contactEmail, 254).toLowerCase(),
      languages: languages.length ? [...new Set(languages)] : [country.language],
    },
    owner: { name: str(owner.name, 80), email: str(owner.email, 254).toLowerCase() },
    look: {
      scheme: look.scheme === null ? null : typeof look.scheme === "string" && /^[a-z0-9-]{1,40}$/.test(look.scheme) ? look.scheme : EMPTY_DRAFT.look.scheme,
      primary: COLOR_RE.test(str(look.primary, 7)) ? str(look.primary, 7) : "",
      accent: COLOR_RE.test(str(look.accent, 7)) ? str(look.accent, 7) : "",
      logoUrl: /^https:\/\/[^\s"'<>]{1,490}$/.test(str(look.logoUrl, 500)) ? str(look.logoUrl, 500) : null,
      font: font && /^[A-Za-z0-9 -]{1,60}$/.test(font.family) && /^https:\/\/[^\s"'<>]+$/.test(font.src) ? font : null,
    },
    setup: {
      preset: (PRESETS as readonly string[]).includes(String(setup.preset)) ? (setup.preset as Preset) : EMPTY_DRAFT.setup.preset,
      paymentMode: setup.paymentMode === "offline" ? "offline" : "free",
      playDays,
      memberships: setup.memberships === true && setup.paymentMode === "offline",
      // Plain words for an email: no angle brackets (parseClubConfig refuses them too).
      bankAccountName: str(setup.bankAccountName, 80).replace(/[<>]/g, ""),
      bankAccountNumber: str(setup.bankAccountNumber, 40).replace(/[<>]/g, ""),
    },
  };
}

/** A problem with one answer: the field and a message key (the onboarding namespace's err_*). */
export type DraftProblem = { field: string; key: string };

/** What stops the club from being created. Empty: ready. */
export function draftProblems(d: Draft): DraftProblem[] {
  const out: DraftProblem[] = [];
  if (d.club.name.length < 2) out.push({ field: "club.name", key: "err_name" });
  if (!SLUG_RE.test(d.club.slug) || d.club.slug.length < 3) out.push({ field: "club.slug", key: "err_slug" });
  else if (RESERVED_SLUGS.has(d.club.slug)) out.push({ field: "club.slug", key: "err_slug_reserved" });
  if (!countryOf(d.club.country)) out.push({ field: "club.country", key: "err_country" });
  if (d.club.contactEmail && !EMAIL_RE.test(d.club.contactEmail)) out.push({ field: "club.contactEmail", key: "err_email" });
  if (!EMAIL_RE.test(d.owner.email)) out.push({ field: "owner.email", key: "err_owner_email" });
  if (d.look.scheme === null && (!COLOR_RE.test(d.look.primary) || !COLOR_RE.test(d.look.accent))) out.push({ field: "look.colors", key: "err_colors" });
  d.setup.playDays.forEach((p, i) => {
    if (!TIME_RE.test(p.start) || !TIME_RE.test(p.end) || p.end <= p.start) out.push({ field: `setup.playDays.${i}`, key: "err_play_day_time" });
  });
  return out;
}

/** The problems that belong to one screen of the wizard (1: club, 2: look and play). */
export function stepProblems(d: Draft, step: 1 | 2): DraftProblem[] {
  const mine = step === 1 ? /^(club|owner)\./ : /^(look|setup)\./;
  return draftProblems(d).filter((p) => mine.test(p.field));
}

// ── What a club is made of ─────────────────────────────────────────────────

/** The parts of a module manifest the wizard needs (from @luvallplay/modules). */
export type ModuleInfo = { id: string; core?: boolean; requires?: string[]; payments: "none" | "optional" | "required"; paymentModes?: readonly string[]; availability?: string };

function allowedIn(m: ModuleInfo, mode: string): boolean {
  if (m.paymentModes) return m.paymentModes.includes(mode);
  return m.payments === "required" ? mode !== "free" : true;
}

/** The modules the club has on: the core, the preset's, memberships when asked for, and what they need; never a hidden one or one the payment mode can't run. */
export function chosenModules(d: Draft, modules: readonly ModuleInfo[]): Set<string> {
  const byId = new Map(modules.map((m) => [m.id, m]));
  const want = new Set<string>(PRESET_MODULES[d.setup.preset]);
  if (d.setup.memberships) want.add("memberships");
  else if (d.setup.paymentMode === "free") want.delete("memberships");
  const on = new Set<string>(modules.filter((m) => m.core).map((m) => m.id));
  const add = (id: string, seen: Set<string>) => {
    const m = byId.get(id);
    if (!m || seen.has(id) || m.availability === "hidden" || !allowedIn(m, d.setup.paymentMode)) return false;
    seen.add(id);
    for (const r of m.requires ?? []) if (!on.has(r) && !add(r, seen)) return false;
    on.add(id);
    return true;
  };
  for (const id of want) add(id, new Set());
  return on;
}

/** Players allowed per number of courts (the seeds' table: 6 a court, 22 on four). */
export function courtsToMaxPlayers(maxCourts: number): Record<number, number> {
  const out: Record<number, number> = {};
  for (let c = 1; c <= Math.max(4, Math.min(maxCourts, 40)); c++) out[c] = c * 6;
  return out;
}

export type ClubRows = {
  tenant: {
    slug: string; name: string; status: "setup"; country: string; region: string; timezone: string; currency: string;
    languages: string[]; sports: string[]; payment_mode: string; incorporated: "unsure"; stripe_status: "none";
    bank_details: Record<string, unknown> | null; theme: Record<string, unknown>; terms: Record<string, unknown>;
  };
  modules: { module_id: string; enabled: boolean; settings: Record<string, unknown> }[];
  sessions: { date: string; courts: number; max_spots: number; start: string; end: string; venue: string }[];
};

/** The club's transfer account as tenants.bank_details stores it (parseClubConfig reads it): only the parts given. */
function bankAccountOf(d: Draft): Record<string, string> {
  return {
    ...(d.setup.bankAccountName ? { account_name: d.setup.bankAccountName } : {}),
    ...(d.setup.bankAccountNumber ? { account_number: d.setup.bankAccountNumber } : {}),
  };
}

const addDays = (key: string, n: number) => new Date(Date.parse(`${key}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const weekdayOf = (key: string): Weekday => WEEKDAYS[(new Date(`${key}T12:00:00Z`).getUTCDay() + 6) % 7];

/**
 * Every row of the new club, from its answers. `today` is the club's own date
 * (YYYY-MM-DD in its time zone): play days are made for the next `weeks` weeks
 * from it. `theme` is what tenants.theme stores (the caller resolves the
 * club's own colours with packages/ui importBrand).
 */
export function buildClubRows(d: Draft, modules: readonly ModuleInfo[], opts: { today: string; weeks?: number; theme: Record<string, unknown> }): ClubRows {
  const country = countryOf(d.club.country);
  if (!country) throw new Error(`No onboarding country "${d.club.country}"`);
  const shortName = d.club.shortName || d.club.name;
  const on = chosenModules(d, modules);
  const days = [...new Set(d.setup.playDays.map((p) => p.day))];
  const maxCourts = Math.max(1, ...d.setup.playDays.map((p) => p.courts));
  const table = courtsToMaxPlayers(maxCourts);
  const defaultCourts = Object.fromEntries(days.map((day) => [day, d.setup.playDays.find((p) => p.day === day)!.courts]));
  // The membership days are the play days; a club with none yet gets one so the setting is valid, changed later in Settings.
  const membershipDays = days.length ? days : [WEEKDAYS[0]];
  const settings: Record<string, Record<string, unknown>> = {
    "play-days": { sessionCapacity: table[Math.min(maxCourts, 4)] ?? maxCourts * 6, bookingCutoffHour: 17, bookingWindowDays: 30, courtsToMaxPlayers: table, casualOnlyDefaultCourts: Math.min(2, maxCourts) },
    memberships: {
      days: membershipDays,
      cycleDays: { monthly: 28, quarterly: 84 },
      defaultCourts: Object.keys(defaultCourts).length ? defaultCourts : { [membershipDays[0]]: 2 },
      startSearchDays: 90,
      pendingHoldMinutes: 30,
    },
    "round-robin": { miniGameMaxPlayers: 16 },
    // Minor units of the club's currency: 5 to 1,000 (the built-in club's range).
    donations: { minAmount: 500, maxAmount: 100_000 },
  };
  const theme: Record<string, unknown> = { ...opts.theme };
  if (d.look.logoUrl) theme.logoUrl = d.look.logoUrl;
  if (d.look.font) theme.fonts = [{ family: d.look.font.family, src: d.look.font.src, weight: 400, style: "normal" }];
  const sessions: ClubRows["sessions"] = [];
  const weeks = opts.weeks ?? 8;
  for (let i = 1; i <= weeks * 7; i++) {
    const date = addDays(opts.today, i);
    for (const p of d.setup.playDays.filter((x) => x.day === weekdayOf(date))) {
      if (sessions.some((s) => s.date === date)) continue; // one play day per date (sessions' key)
      sessions.push({ date, courts: p.courts, max_spots: table[p.courts] ?? p.courts * 6, start: p.start, end: p.end, venue: p.venue });
    }
  }
  return {
    tenant: {
      slug: d.club.slug,
      name: d.club.name,
      status: "setup",
      country: country.code,
      region: country.region,
      timezone: d.club.timezone,
      currency: country.currency,
      languages: d.club.languages,
      sports: [d.club.sport],
      payment_mode: d.setup.paymentMode,
      incorporated: "unsure",
      stripe_status: "none",
      bank_details: d.setup.paymentMode === "offline" ? { cash_at_hall: true, ...bankAccountOf(d) } : null,
      theme,
      terms: {
        short_name: shortName,
        ...(d.club.contactEmail ? { contact_email: d.club.contactEmail } : {}),
        ...(d.club.city ? { place: `${d.club.city}, ${country.code}` } : {}),
        points_name: "Points",
        vision_name: "Vision",
        alpha_name: "Champion",
        silver_name: "Runner-up",
        localized: { vi: { points_name: "Điểm", vision_name: "Vision", alpha_name: "Nhà vô địch", silver_name: "Á quân" } },
      },
    },
    modules: modules.map((m) => ({ module_id: m.id, enabled: on.has(m.id), settings: settings[m.id] ?? {} })),
    sessions,
  };
}
