// The current club's settings, for server code (Phase 3 step 4).
// lib/club-config.ts holds the logic and takes its database as a parameter;
// this binds it to the app's client.
import { sql } from "./database";
import { getClubConfig, onClubConfigDifference, settingsSource, type ClubConfig } from "./club-config";
import { recordShadow } from "./shadow-log";
import { clockOf } from "./club-public";
import type { ClubClock } from "./dates";
import { applyClubBrand, brandOf, type ClubBrand } from "./club-brand";

// A difference between the stored settings and the built-in ones goes on
// the durable shadow record, not only to the (short-lived) server log.
onClubConfigDifference((db, differences) => recordShadow(db, "settings", "differ", { source: settingsSource(), differences }));

/** The settings to use for this request. Never throws (built-in values on any error). */
export function clubConfig(): Promise<ClubConfig> {
  return getClubConfig(sql);
}

/** The club's clock (time zone, booking window, cut-off) for lib/dates.ts. */
export async function clubClock(): Promise<ClubClock> {
  return clockOf(await getClubConfig(sql));
}

/**
 * The club's brand (name, short name, locale, currency, days) from its
 * settings, for server code that writes to people: emails, receipts,
 * exports. Also applies it, so lib/club-brand.ts's helpers answer for this
 * club from here on (one club per deployment).
 */
export async function clubBrand(): Promise<ClubBrand> {
  const brand = brandOf(await getClubConfig(sql));
  applyClubBrand(brand);
  return brand;
}
