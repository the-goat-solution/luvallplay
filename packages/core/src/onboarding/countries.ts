// The countries a new club can be started in from the platform console, with
// what each one sets by itself (build plan §7.2 step ②: "country sets region,
// currency, payment flow"). Pure data.
//
// Only countries whose region exists are offered: every club lives in one
// region (§6.9), and Sydney is the only one running. Vietnam's clubs wait for
// the Hanoi region (decision Y), so it isn't in this list yet.

export type OnboardingCountry = {
  /** ISO 3166-1 alpha-2. */
  code: string;
  /** The region the club's data lives in. */
  region: string;
  /** The usual time zone; the first of `timezones`. */
  timezone: string;
  /** Time zones a club in this country can pick. */
  timezones: readonly string[];
  /** ISO 4217. */
  currency: string;
  /** Telephone country code, for numbers written the local way (021…, 0412…). */
  callingCode: string;
  /** The club's first language. */
  language: "en" | "vi";
};

export const ONBOARDING_COUNTRIES: readonly OnboardingCountry[] = [
  { code: "NZ", region: "syd", timezone: "Pacific/Auckland", timezones: ["Pacific/Auckland", "Pacific/Chatham"], currency: "NZD", callingCode: "64", language: "en" },
  {
    code: "AU",
    region: "syd",
    timezone: "Australia/Sydney",
    timezones: ["Australia/Sydney", "Australia/Melbourne", "Australia/Brisbane", "Australia/Adelaide", "Australia/Perth", "Australia/Hobart", "Australia/Darwin"],
    currency: "AUD",
    callingCode: "61",
    language: "en",
  },
];

export function countryOf(code: string | null | undefined): OnboardingCountry | null {
  return ONBOARDING_COUNTRIES.find((c) => c.code === code) ?? null;
}

/** Sports a club can say it plays (tenants.sports). The Arena's scoring is badminton's. */
export const ONBOARDING_SPORTS = ["badminton", "pickleball", "tennis", "table-tennis", "squash", "volleyball"] as const;
export type OnboardingSport = (typeof ONBOARDING_SPORTS)[number];

/** Weekdays, in the words the database stores (memberships.days, play-day templates). */
export const WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;
export type Weekday = (typeof WEEKDAYS)[number];
