// The club settings the browser needs (Phase 3 step 4): the clock that
// decides when booking opens and closes, and the capacities shown in text.
// Nothing here is private. Built on the server from the club's settings
// (app/layout.tsx) and handed to client components through ClubProvider
// (context/ClubContext.tsx → useClub()).
import type { ClubConfig } from "@luvallplay/core/club-config";
import { MODULES, blockedByModule } from "@luvallplay/modules";
import { CLUB_CURRENCY, CLUB_TERMS, MINI_GAME_MAX_PLAYERS, SESSION_CAPACITY } from "./constants.ts";
import { DEFAULT_CLUB_CLOCK, type ClubClock } from "./dates.ts";
import { BUILT_IN_BRAND, brandOf, type ClubBrand } from "./club-brand.ts";

export type PublicClub = {
  clock: ClubClock;
  currency: string;
  /** The club's name, short name, locale and days (lib/club-brand.ts). */
  brand: ClubBrand;
  /** The club's own names for points and the match tracker. */
  terms: {
    pointsName: string; visionName: string; alphaName: string; silverName: string;
    playerName?: string; playersName?: string; pairName?: string;
    localized: Record<string, { pointsName?: string; visionName?: string; alphaName?: string; silverName?: string; playerName?: string; playersName?: string; pairName?: string }>;
  };
  sessionCapacity: number;
  miniGameMaxPlayers: number;
  /** The modules switched on for the club (every module when that can't be read). */
  modules: readonly string[];
  /** The members' move to the players' app (the sunset plan): the stage in force (lib/cutover-state.ts) and the app's address. */
  app: { stage: 0 | 1 | 2 | 3 | 4; url: string | null };
};

/** Every module a club could have on: not the ones the platform keeps hidden. */
const OPEN_MODULE_IDS: string[] = MODULES.filter((m) => m.availability !== "hidden").map((m) => m.id);

/** The built-in values: what a client component sees outside a provider (tests, stories). */
export const DEFAULT_PUBLIC_CLUB: PublicClub = {
  clock: DEFAULT_CLUB_CLOCK,
  currency: CLUB_CURRENCY,
  brand: { ...BUILT_IN_BRAND, bankAccountName: "", bankAccountNumber: "" },
  terms: {
    pointsName: CLUB_TERMS.pointsName, visionName: CLUB_TERMS.visionName, alphaName: CLUB_TERMS.alphaName, silverName: CLUB_TERMS.silverName,
    playerName: CLUB_TERMS.playerName, playersName: CLUB_TERMS.playersName, pairName: CLUB_TERMS.pairName,
    localized: { vi: { ...CLUB_TERMS.localized.vi } },
  },
  sessionCapacity: SESSION_CAPACITY,
  miniGameMaxPlayers: MINI_GAME_MAX_PLAYERS,
  modules: OPEN_MODULE_IDS,
  app: { stage: 0, url: null },
};

export function clockOf(config: ClubConfig): ClubClock {
  return {
    timezone: config.timezone,
    bookingWindowDays: config.playDays.bookingWindowDays,
    bookingCutoffHour: config.playDays.bookingCutoffHour,
  };
}

export function publicClub(config: ClubConfig, enabled?: ReadonlySet<string>, app: PublicClub["app"] = { stage: 0, url: null }): PublicClub {
  return {
    clock: clockOf(config),
    currency: config.currency,
    brand: brandOf(config),
    terms: config.terms,
    sessionCapacity: config.playDays.sessionCapacity,
    miniGameMaxPlayers: config.roundRobin.miniGameMaxPlayers,
    modules: enabled ? [...enabled].sort() : OPEN_MODULE_IDS,
    app,
  };
}

/**
 * What goes to the browser inside every page (the root layout's provider). The
 * club's bank account is for the places that print it (emails, the payment
 * pages that read it on the server), never for the page data every visitor,
 * and every page of the platform's own hosts, receives.
 */
export function forBrowser(club: PublicClub): PublicClub {
  return { ...club, brand: { ...club.brand, bankAccountName: "", bankAccountNumber: "" } };
}

/** "5PM", "9AM", "12PM": the cut-off hour as the booking messages say it. */
export function hourLabel(hour: number): string {
  const h = ((hour % 24) + 24) % 24;
  return `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? "AM" : "PM"}`;
}

/** Whether a link to `path` should be shown: false when its module is off for the club. */
export function linkShown(club: Pick<PublicClub, "modules">, path: string): boolean {
  return blockedByModule(path.split(/[?#]/)[0], new Set(club.modules)) === null;
}

/** Whether a module is on for the club. */
export function moduleOn(club: Pick<PublicClub, "modules">, moduleId: string): boolean {
  return club.modules.includes(moduleId);
}
