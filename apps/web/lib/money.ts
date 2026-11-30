// Money for the app (Phase 3 step 7): the helpers of @luvallplay/core/money,
// plus short forms that use the club's currency.
//
// Until reads are tenant-aware (step 11) a deployment holds one club, and
// its currency is the one of the club's applied brand (lib/club-brand.ts):
// the built-in CLUB_CURRENCY on Three Wolves' deployment, the club's own
// `currency` setting once its settings are applied. Code that already has
// the club's settings passes `config.currency` to the core helpers instead.
//
// Nothing outside packages/core/src/money.ts multiplies or divides by 100:
// tests/money-scan.test.ts fails on a new one.
import { formatMoney, fromMinor, roundToMinor, type FormatOptions } from "@luvallplay/core/money";
import { currentClubBrand } from "./club-brand.ts";

const currency = () => currentClubBrand().currency;

export * from "@luvallplay/core/money";

/** Minor units → "$10" / "$10.50" in the club's currency (whole amounts without decimals). */
export function clubMoney(minor: number, options: FormatOptions = {}): string {
  return formatMoney(minor, currency(), { trimZeros: true, ...options });
}

/** Minor units → the amount in major units, as a number (form defaults, exports, charts). */
export function clubMajor(minor: number): number {
  return fromMinor(minor, currency());
}

/** An amount in major units → minor units, rounded to the nearest one. */
export function clubMinor(major: number): number {
  return roundToMinor(major, currency());
}

/** The club's currency as payment providers write it ("nzd"). */
export function clubCurrencyLower(): string {
  return currency().toLowerCase();
}
