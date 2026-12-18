// The club's settings (build plan §6.2 "Settings replacing constants";
// Phase 3 step 4).
//
// Until now every setting was a constant in lib/constants.ts and the club's
// time zone a literal in lib/dates.ts. Migration 0003 copied those values
// into the database (tenants, tenant_modules.settings). This file is the
// one place the app asks for them, and CLUB_SETTINGS_SOURCE decides which
// copy answers:
//
//   constants  (default)  the built-in values, exactly as before.
//   shadow                the built-in values still answer, and the stored
//                         ones are read beside them; any difference is
//                         logged ("[shadow] club settings"). This is the
//                         shadow read: seven clean days before switching.
//   database              the stored values answer. Anything missing or
//                         malformed falls back to the built-in value for
//                         that field, with a warning.
//
// A database error never breaks a page: the built-in values answer. Except
// for a club other than the built-in one (audit C7): the built-in values are
// Three Wolves' name, time zone and currency, so such a club always reads its
// stored settings, and getClubConfig throws when it has none rather than
// serve Three Wolves' values under another club's name.
import {
  type ClubConfig,
  type ModuleSettingsRow,
  type TenantRow,
  diffClubConfig,
  parseClubConfig,
} from "@luvallplay/core/club-config";
import * as C from "./constants.ts";
import { defaultTenantSlug } from "./tenant-members.ts";
import { BUILT_IN_CLUB, settingsSourceSetting } from "./tenant-settings.ts";

export type { ClubConfig } from "@luvallplay/core/club-config";

export type Db = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> };

/** Today's constants, in the shape of a club's settings. */
export const DEFAULT_CLUB_CONFIG: ClubConfig = {
  tenantId: null,
  slug: C.CLUB_SLUG,
  name: C.CLUB_NAME,
  shortName: C.CLUB_SHORT_NAME,
  contactEmail: C.CLUB_CONTACT_EMAIL,
  place: C.CLUB_PLACE,
  bankAccountName: C.CLUB_BANK_ACCOUNT_NAME,
  bankAccountNumber: C.CLUB_BANK_ACCOUNT_NUMBER,
  theme: {},
  country: C.CLUB_COUNTRY,
  region: "syd",
  timezone: C.CLUB_TIME_ZONE,
  currency: C.CLUB_CURRENCY,
  languages: ["en", "vi"],
  terms: {
    pointsName: C.CLUB_TERMS.pointsName, visionName: C.CLUB_TERMS.visionName, alphaName: C.CLUB_TERMS.alphaName, silverName: C.CLUB_TERMS.silverName,
    playerName: C.CLUB_TERMS.playerName, playersName: C.CLUB_TERMS.playersName, pairName: C.CLUB_TERMS.pairName,
    localized: { vi: { ...C.CLUB_TERMS.localized.vi } },
  },
  playDays: {
    courtsToMaxPlayers: C.COURTS_TO_MAX_PLAYERS,
    sessionCapacity: C.SESSION_CAPACITY,
    casualOnlyDefaultCourts: C.CASUAL_ONLY_DEFAULT_COURTS,
    bookingWindowDays: C.BOOKING_WINDOW_DAYS,
    bookingCutoffHour: C.BOOKING_CUTOFF_HOUR,
  },
  roundRobin: { miniGameMaxPlayers: C.MINI_GAME_MAX_PLAYERS },
  memberships: {
    days: C.MEMBERSHIP_ACCESS_DAYS,
    defaultCourts: C.MEMBERSHIP_DAY_DEFAULT_COURTS,
    cycleDays: C.MEMBERSHIP_CYCLE_DAYS,
    startSearchDays: C.MEMBERSHIP_START_SEARCH_DAYS,
    pendingHoldMinutes: C.PENDING_MEMBERSHIP_HOLD_MINUTES,
  },
  donations: { minAmount: C.DONATION_MIN_CENTS, maxAmount: C.DONATION_MAX_CENTS },
};

export type SettingsSource = "constants" | "shadow" | "database";
/** CLUB_SETTINGS_SOURCE. Production must set it; a value it doesn't know is refused (lib/tenant-settings.ts). */
export function settingsSource(): SettingsSource {
  return settingsSourceSetting();
}

function isMissingTable(err: unknown): boolean {
  for (let e = err as { code?: string; cause?: unknown } | undefined, i = 0; e && i < 4; e = e.cause as typeof e, i++) {
    if (e.code === "42P01") return true;
  }
  return false;
}

export type StoredConfig = { config: ClubConfig; problems: string[] };

/** The club's stored settings, or null when it has none yet (tables or row missing). */
export async function loadClubConfigFromDb(db: Db, slug = defaultTenantSlug()): Promise<StoredConfig | null> {
  try {
    const t = await db.query(`SELECT id, slug, name, country, region, timezone, currency, languages, terms, theme, bank_details FROM tenants WHERE slug = $1`, [slug]);
    if (!t.rows[0]) return null;
    const tenant = t.rows[0] as unknown as TenantRow;
    const m = await db.query(`SELECT module_id, settings FROM tenant_modules WHERE tenant_id = $1`, [tenant.id]);
    return parseClubConfig(tenant, m.rows as unknown as ModuleSettingsRow[], DEFAULT_CLUB_CONFIG);
  } catch (err) {
    if (isMissingTable(err)) return null;
    throw err;
  }
}

export type ShadowReport = {
  source: SettingsSource;
  /** False when the club has no stored settings to compare with. */
  stored: boolean;
  /** Stored values that were missing or malformed. */
  problems: string[];
  /** Settings where the stored value isn't the built-in one. */
  differences: string[];
};

/** Built-in settings beside the stored ones: what would change if the source switched. */
export async function compareClubConfig(db: Db, slug = defaultTenantSlug()): Promise<ShadowReport> {
  const stored = await loadClubConfigFromDb(db, slug);
  if (!stored) return { source: settingsSource(), stored: false, problems: [], differences: [] };
  return { source: settingsSource(), stored: true, problems: stored.problems, differences: diffClubConfig(DEFAULT_CLUB_CONFIG, stored.config) };
}

// One answer per server instance per minute: settings are read on most
// requests and change a few times a year.
const TTL_MS = 60_000;
// Keyed by the club, so a cached answer is never another club's (audit C7),
// and one per club, so several clubs served by one process (MULTI_CLUB,
// step 11) each keep theirs.
const cached = new Map<string, { at: number; config: ClubConfig }>();
const CACHE_MAX_CLUBS = 1000;
let lastLogged = "";

/** For tests, and after an admin saves settings. */
export function resetClubConfigCache(): void {
  cached.clear();
  lastLogged = "";
}

/** True the first time this exact message is seen (per server instance). */
function logOnce(kind: string, lines: string[]): boolean {
  const key = `${kind}:${lines.join("|")}`;
  if (key === lastLogged) return false;
  lastLogged = key;
  console.warn(`[shadow] club settings ${kind}: ${lines.join("; ")}`);
  return true;
}

// Set by the app (lib/club.ts) to put a difference on the durable record
// (lib/shadow-log.ts). Kept as a hook so this file has no dependency on it.
let onDifference: ((db: Db, differences: string[]) => Promise<void>) | null = null;
export function onClubConfigDifference(fn: typeof onDifference): void {
  onDifference = fn;
}

/**
 * The settings the app should use right now. Never throws for the built-in
 * club. For any other club it always reads the stored settings (whatever
 * CLUB_SETTINGS_SOURCE says) and throws when they are missing or unreadable:
 * the built-in values are Three Wolves' (audit C7).
 * `db` is injected (lib/database's sql in the app), so this file stays free
 * of the database client and usable from scripts and tests.
 */
export async function getClubConfig(db: Db, now = Date.now()): Promise<ClubConfig> {
  const slug = defaultTenantSlug();
  const builtIn = slug === BUILT_IN_CLUB;
  const source = builtIn ? settingsSource() : "database";
  if (source === "constants") return DEFAULT_CLUB_CONFIG;
  const hit = cached.get(slug);
  if (hit && now - hit.at < TTL_MS) return hit.config;
  let config = DEFAULT_CLUB_CONFIG;
  try {
    const stored = await loadClubConfigFromDb(db, slug);
    if (!stored) {
      if (!builtIn) throw new Error(`The club "${slug}" has no stored settings.`);
      logOnce("missing", ["the club has no stored settings; using the built-in values"]);
    } else {
      if (stored.problems.length) logOnce("problems", stored.problems);
      if (builtIn) {
        const differences = diffClubConfig(DEFAULT_CLUB_CONFIG, stored.config);
        if (differences.length && logOnce("differ", differences)) await onDifference?.(db, differences);
      }
      if (source === "database") config = stored.config;
    }
  } catch (err) {
    if (!builtIn) throw err;
    logOnce("unreadable", [String((err as Error)?.message ?? err).slice(0, 200)]);
  }
  if (cached.size >= CACHE_MAX_CLUBS) cached.clear();
  cached.set(slug, { at: now, config });
  return config;
}
