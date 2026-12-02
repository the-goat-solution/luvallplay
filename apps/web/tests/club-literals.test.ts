// Phase 3 step 4: club-specific values live in one place each, so they can
// become settings (build plan §6.2). This scan fails when a new copy of one
// is typed into the app.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const WEB = new URL("..", import.meta.url).pathname;
const ROOT = join(WEB, "../..");

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === ".next" || name.startsWith(".")) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) sourceFiles(full, out);
    else if (/\.(ts|tsx|mjs)$/.test(name)) out.push(full);
  }
  return out;
}

test("the club's time zone is written once (lib/constants.ts), not typed into pages and helpers", () => {
  const dirs = ["app", "lib", "components", "context", "hooks"].map((d) => join(WEB, d)).concat(join(ROOT, "packages"));
  // The new-club wizard's country list names each country's time zones (a choice offered, not a club's own).
  const allowed = new Set(["apps/web/lib/constants.ts", "packages/core/src/onboarding/countries.ts"]);
  const offenders: string[] = [];
  for (const dir of dirs) {
    for (const file of sourceFiles(dir)) {
      const rel = relative(ROOT, file);
      if (allowed.has(rel)) continue;
      // A quoted literal; mentions in comments are fine.
      if (/["'`]Pacific\/Auckland["'`]/.test(readFileSync(file, "utf8"))) offenders.push(rel);
    }
  }
  assert.deepEqual(offenders, [], "use CLUB_TIME_ZONE from lib/constants (or the club's settings) instead of the literal");
});

test("the club's clock is passed to every call of the date helpers", () => {
  // getClubToday() and clubDateKeyForInstant() without the club's clock would
  // use the built-in one. Nothing does any more; a new call without it fails here.
  const allowed: Record<string, number> = {};
  const found: Record<string, number> = {};
  for (const dir of ["app", "lib", "components"].map((d) => join(WEB, d))) {
    for (const file of sourceFiles(dir)) {
      const rel = relative(ROOT, file);
      if (rel === "apps/web/lib/dates.ts") continue;
      for (const line of readFileSync(file, "utf8").split("\n")) {
        if (/^\s*(\/\/|\*)/.test(line)) continue;
        // One argument or none: no clock was passed.
        if (/(?<![\w.])(getClubToday|getClubTodayDate)\(\w*\)/.test(line) || /(?<![\w.])clubDateKeyForInstant\((?:[^(),]|\([^()]*\))*\)/.test(line)) found[rel] = (found[rel] ?? 0) + 1;
      }
    }
  }
  assert.deepEqual(found, allowed, "pass the club's clock: getClubToday(now, await clubClock()), or useClub().clock in the browser");
});

// Track A step A2 (build plan §6.2.4 layer 3; audit C4): nothing club-specific
// is typed into the app's code. The club's name, locale, currency code and
// weekdays come from lib/club-brand.ts (and lib/money.ts, the club's terms),
// so another club never sees "Three Wolves", "NZD" or "Friday". Comments are
// exempt; so are tests and fixtures (they aren't scanned).
//
// Part 1 scanned the admin, part 2 the email files, part 3 (this) all of
// lib/ and app/api/: shop emails, receipts, exports, payment descriptions.
const SCAN_DIRS = ["app/admin", "components/admin", "lib", "app/api"];

// What may still name a club, file by file, with the number of lines and
// why. A new literal in any file (one of these included) fails the scan; a
// file with fewer lines than listed fails too, so the list only shrinks.
const ALLOWED: Record<string, { lines: number; why: string }> = {
  // The one place each built-in value is typed (lib/club-brand.ts reads them).
  "lib/constants.ts": { lines: 46, why: "the built-in values themselves: Three Wolves' name, slug, locale, currency, days, terms, plan prices" },
  // Not the club's words.
  "lib/dates.ts": { lines: 7, why: "the names of all seven weekdays, for any club's dates" },
  "lib/arena-db.ts": { lines: 1, why: "en-US only to read a time zone's offset out of Intl's parts, never shown" },
  "lib/payments/stripe-provider.ts": { lines: 1, why: "the currencies Stripe's card provider supports, not the club's" },
  "lib/payments/fake-provider.ts": { lines: 2, why: "the test providers' supported currencies" },
  "lib/tenant-settings.ts": { lines: 1, why: "the built-in club's identity: which tenant the built-in values belong to (lane T)" },
  "lib/webhooks.ts": { lines: 4, why: "the webhook headers (X-ThreeWolves-*) are a published contract consumers verify; renaming is a versioned API change (lane H)" },
  // Stored keys, fixed by the schema until the schema part of A2 (lane T's queue).
  "lib/pricing-plans.ts": { lines: 4, why: "plan ids (fridayMonthly…) are stored keys behind the pricing_plans CHECK" },
  "lib/payments/index.ts": { lines: 1, why: "the free-period coupon's id in Three Wolves' Stripe account (changing it touches Stripe)" },
  // Three Wolves' own content and deployment, not code for every club.
  "lib/welcome-email-template.ts": { lines: 2, why: "Three Wolves' own launch email (its jersey, its price); becomes a stored template per club (lane W)" },
  "lib/jersey.ts": { lines: 1, why: "Three Wolves' jersey campaign's bank account name; becomes the club's payout details (lane W, Payments)" },
  "lib/jersey-server.ts": { lines: 1, why: "the jersey hashes' fallback secret; changing it would orphan existing duplicate checks" },
  "lib/notify.ts": { lines: 1, why: "the default alert sender on Three Wolves' domain when ALERT_FROM_EMAIL is unset; a club's sender comes with its email domain (lane W)" },
  "lib/redirects.ts": { lines: 4, why: "Three Wolves' website's /studio redirect to its Sanity studio (decision D moves content per club, lane W), and the old URL of its renamed logo file (unit U17)" },
  "lib/setup-check.ts": { lines: 1, why: "an operator hint naming Three Wolves' site address; per-club addresses come with custom domains (lane W)" },
  "lib/sms.ts": { lines: 1, why: "an operator hint naming Three Wolves' domains for Firebase; per-club domains come with custom domains (lane W)" },
  "lib/cutover-emails.ts": { lines: 1, why: "the owner's choice (D5, 2 Dec 2026) of the sender name and reply-to Gmail for Three Wolves' own move to the app; any other club gets its own name and inbox" },
  // Another lane's files: the owner makes the change (§9.4 rule 2). Each entry goes when its lane cleans the file.
  "lib/app-membership.ts": { lines: 1, why: "lane W: one membership path (H5) replaces this list" },
  "lib/membership-self-service.ts": { lines: 9, why: "lane W: the Stripe description strings, the renewal email and its days" },
  "lib/payments/membership.ts": { lines: 2, why: "lane W: the membership's Stripe description (use membershipDescription())" },
  "app/api/create-donation-intent/route.ts": { lines: 1, why: "lane W: the donation's Stripe description" },
  "app/api/create-subscription/route.ts": { lines: 1, why: "lane W: the membership days the route accepts" },
  "lib/match-stats-db.ts": { lines: 3, why: "lane H: the tracker's word for an unnamed player (use playerWord())" },
  "lib/wolf-vision-share.ts": { lines: 2, why: "lane H: the share's locale and its fallback sender name" },
};

const CLUB_LITERALS: [name: string, pattern: RegExp][] = [
  ["the club's name", /Three Wolves|three-?wolves|3 ?Wolves/i],
  ["a club word (use the club's terms)", /\bWol(f|ves)\b/],
  ["a locale (use clubLocale(), clubDate())", /["'`]en-(NZ|AU|US|GB)["'`]/],
  ["a currency code (use clubCurrencyCode(), clubMoney())", /\b(NZD|AUD|USD|VND)\b|NZ\$/],
  ["a weekday (use membershipDays(), weekdayName())", /\b(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)days?\b|["'`](mon|tues|wednes|thurs|fri|satur|sun)day["'`]/],
  // "$10" typed into wording. Not SQL placeholders ("$1", removed below) or
  // a spreadsheet's absolute references ("A$2", "${col}$2").
  ["a fixed price (use clubMoney(), clubRoundAmount())", /(?<![}!:$A-Z])\$\d/],
];

function stripComments(src: string): string {
  // Comments go, keeping the line count so line numbers stay right.
  return src
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, (m) => m.replace(/[^\n]/g, ""))
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ""))
    .replace(/^\s*\/\/.*$/gm, "");
}

/**
 * SQL keeps its words, but its placeholders ($1) aren't prices: in a quoted
 * string that holds SQL, one that is only a placeholder ("$2", a parameter's
 * name), and a comparison with one (`phone_index_kid = $1`).
 */
function hideSqlPlaceholders(src: string): string {
  const sql = /\b(SELECT|INSERT INTO|UPDATE|DELETE FROM|WHERE|RETURNING|VALUES)\b/;
  return src
    // An escaped dollar in a pattern (/^\$[1-9]/), and wording about one ("a parameter like $1").
    .replace(/\\\$/g, "\\#")
    .replace(/\blike \$\d/g, "like #n")
    // A placeholder with a cast ($2::int[]).
    .replace(/\$\d+::/g, "#n::")
    .replace(/`(?:[^`\\]|\\[\s\S])*`/g, (m) => (sql.test(m) ? m.replace(/\$\d/g, "#n") : m))
    .replace(/"\$\d+"/g, '"#n"')
    .replace(/"(?:[^"\\\n]|\\.)*"/g, (m) => (sql.test(m) ? m.replace(/\$\d/g, "#n") : m))
    .replace(/([\w)]\s*[=<>]=?\s+)\$(\d)/g, "$1#n");
}

/** Every line that names a club, by file (relative to apps/web). */
function clubLiterals(): Record<string, string[]> {
  const found: Record<string, string[]> = {};
  for (const dir of SCAN_DIRS) {
    for (const file of sourceFiles(join(WEB, dir))) {
      const rel = relative(WEB, file);
      hideSqlPlaceholders(stripComments(readFileSync(file, "utf8"))).split("\n").forEach((line, i) => {
        // Trailing comments on a line of code.
        const code = line.replace(/\s\/\/ .*$/, "");
        const names = CLUB_LITERALS.filter(([, pattern]) => pattern.test(code)).map(([name]) => name);
        if (names.length) (found[rel] ??= []).push(`${rel}:${i + 1}: ${names.join(", ")}: ${code.trim().slice(0, 100)}`);
      });
    }
  }
  return found;
}

test("A2: no club name, locale, currency code, weekday or fixed price is typed into the admin, lib/ or app/api/", () => {
  const found = clubLiterals();
  const offenders = Object.entries(found)
    .filter(([file, lines]) => lines.length > (ALLOWED[file]?.lines ?? 0))
    .flatMap(([file, lines]) => (ALLOWED[file] ? [`${file}: ${lines.length} lines, ${ALLOWED[file].lines} allowed (${ALLOWED[file].why})`, ...lines] : lines));
  assert.deepEqual(offenders, [], "take it from lib/club-brand.ts, lib/money.ts or the club's terms instead of typing it");
});

test("A2: the allow-list only shrinks (a cleaned file leaves it)", () => {
  const found = clubLiterals();
  const stale = Object.entries(ALLOWED)
    .filter(([file, { lines }]) => (found[file]?.length ?? 0) < lines)
    .map(([file, { lines }]) => `${file}: ${found[file]?.length ?? 0} lines now, ${lines} allowed: lower the number (or remove the entry)`);
  assert.deepEqual(stale, []);
  for (const { why } of Object.values(ALLOWED)) assert.ok(why.length > 20, "every allowed file says why");
});

test("A2: the club-brand helpers give Three Wolves exactly the wording it had", async () => {
  const b = await import("../lib/club-brand.ts");
  assert.equal(b.clubName(), "Three Wolves Badminton Club");
  assert.equal(b.clubShortName(), "Three Wolves");
  assert.equal(b.clubLocale(), "en-NZ");
  assert.equal(b.clubCurrencyCode(), "NZD");
  assert.equal(`${b.clubSlug()}-financials.xlsx`, "three-wolves-financials.xlsx");
  assert.deepEqual(b.membershipDays(), ["friday", "wednesday"]);
  assert.equal(b.membershipDayList(), "Friday and Wednesday");
  assert.equal(b.weekdayPlural("wednesday"), "Wednesdays");
  // Posted values: exactly the old rule (anything but "wednesday" was Friday).
  assert.equal(b.parseMembershipDay("wednesday"), "wednesday");
  assert.equal(b.parseMembershipDay("friday"), "friday");
  assert.equal(b.parseMembershipDay(null), "friday");
  assert.equal(b.parseMembershipDay("sunday"), "friday");
  // What members read on receipts and statements.
  assert.equal(b.membershipDescription("monthly", "friday"), "Three Wolves — Monthly Membership (Friday)");
  assert.equal(b.membershipDescription("quarterly", "wednesday"), "Three Wolves — Quarterly Membership (Wednesday)");
  assert.equal(b.shopDescription("Club tee (M)", "cash"), "Three Wolves shop — Club tee (M) — cash");
  assert.equal(b.clubRoundAmount(0), "$0");
  assert.equal(b.clubRoundAmount(1_000_000), "$1,000,000");
  assert.equal(b.clubDate("2026-11-27T00:00:00Z", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }), "Fri, 27 Nov");
});
