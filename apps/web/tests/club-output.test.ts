// The shop emails and the admin's XLSX exports, character for character
// (Track A step A2, part 3; audit C4). tests/fixtures/club-output.json was
// captured from the code BEFORE the club's name, locale and currency moved
// out of those files and into the club's brand (lib/club-brand.ts), so the
// first test proves Three Wolves' emails and spreadsheets are exactly what
// they were. The second builds the same things for a second club and finds
// its own words in them and none of Three Wolves'.
//
//   UPDATE_CLUB_OUTPUT=1 pnpm test    rewrites the saved copy, on purpose
//                                     (a change members or admins see)
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import * as F from "./fixtures/club-exports.ts";

process.env.RESEND_API_KEY = "re_test_captured";
process.env.EMAIL_FROM = "club@output.test";
process.env.NEXT_PUBLIC_SITE_URL = F.ORIGIN;
delete process.env.VERCEL_ENV;
delete process.env.CLUB_ROSTER_EMAIL;
delete process.env.POSTGRES_URL;
delete process.env.TENANT_SLUG;
delete process.env.CLUB_SETTINGS_SOURCE;

const FIXTURE = new URL("./fixtures/club-output.json", import.meta.url);

type Sent = { to: string[]; from: string; subject: string; text: string; html: string };

const brandLib = await import("../lib/club-brand.ts");
const { capturedOutbox, clearCapturedOutbox } = await import("../lib/side-effects.ts");
const shop = await import("../lib/shop-notify.ts");
const { sendAdminAlertEmail, sendPlayerNoticeEmail } = await import("../lib/player-email.ts");
const { shopWorkbook } = await import("../app/api/admin/shop/export/workbook.ts");
const { jerseyWorkbook } = await import("../app/api/admin/jersey/export/workbook.ts");
const { financeWorkbook } = await import("../app/api/admin/finance/export/workbook.ts");
const { parseFinanceFilters } = await import("../lib/finance.ts");

/** Every workbook, from the fixed data, for one club. */
async function allExports(brand: import("../lib/club-brand.ts").ClubBrand): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  const save = async (name: string, made: { buffer: ArrayBuffer; filename: string }) => {
    out[name] = { status: 200, disposition: `attachment; filename="${made.filename}"`, workbook: await F.dumpWorkbook(new Uint8Array(made.buffer)) };
  };
  // The capture ran on 30 Nov ("this month" ends then); the date only moves the period's text.
  const today = "2026-11-30";
  for (const q of F.FINANCE_QUERIES) {
    const filters = parseFinanceFilters(Object.fromEntries(new URLSearchParams(q)), today);
    await save(`finance ${q}`, await financeWorkbook(brand, F.FINANCE, filters, { origin: F.ORIGIN, today, now: F.NOW }));
  }
  for (const f of F.SHOP_FILTERS) await save(`shop ${f}`, await shopWorkbook(brand, f as "open" | "all", F.ORDERS, F.PRODUCTS));
  for (const f of F.JERSEY_FILTERS) await save(`jersey ${f || "everything"}`, await jerseyWorkbook(brand, F.JERSEY, f, "2026-11-27", F.NOW));
  return out;
}

/**
 * Every shop email. runShopDailyUpkeep reads the database, so the upkeep's
 * two emails are sent here the way it sends them: the same builders, through
 * the same helpers.
 */
async function allShopEmails({ adminInbox = true } = {}): Promise<Record<string, Sent[]>> {
  const got: Record<string, Sent[]> = {};
  const run = async (name: string, send: () => Promise<unknown>) => {
    clearCapturedOutbox();
    await send();
    got[name] = capturedOutbox().map(({ to, from, subject, text, html }) => ({ to, from, subject, text, html }));
    // The oversold email goes to the admins only.
    if (adminInbox || name !== "oversold") assert.ok(got[name].length > 0, `${name} sent nothing`);
  };
  for (const lang of ["en", "vi"] as const) {
    const as = (o: (typeof F.ORDERS)[number]) => ({ ...o, email: lang === "vi" ? `vi.${o.email}` : o.email });
    await run(`order placed, cash (${lang})`, () => shop.notifyOrderPlaced(as(F.ORDERS[0]), lang));
    await run(`order placed, card (${lang})`, () => shop.notifyOrderPlaced(as(F.ORDERS[1]), lang));
    await run(`daily upkeep (${lang})`, async () => {
      await sendPlayerNoticeEmail(shop.shopReminderEmail(as(F.ORDERS[0]), lang === "vi"));
      await sendPlayerNoticeEmail(shop.shopReleasedEmail(as(F.ORDERS[0]), lang === "vi"));
    });
  }
  await run("oversold", () => shop.notifyOversold(F.ORDERS[1]));
  void sendAdminAlertEmail;
  return got;
}

test("Three Wolves' shop emails and exports are exactly the ones saved before A2 part 3", async () => {
  brandLib.applyClubBrand(brandLib.BUILT_IN_BRAND);
  const got = { emails: await allShopEmails(), exports: await allExports(brandLib.BUILT_IN_BRAND) };
  if (process.env.UPDATE_CLUB_OUTPUT === "1" || !existsSync(FIXTURE)) {
    writeFileSync(FIXTURE, `${JSON.stringify(got, null, 2)}\n`);
    return;
  }
  const saved = JSON.parse(readFileSync(FIXTURE, "utf8")) as typeof got;
  assert.deepEqual(Object.keys(got.emails).sort(), Object.keys(saved.emails).sort());
  for (const name of Object.keys(saved.emails)) assert.deepEqual(got.emails[name], saved.emails[name], `email: ${name}`);
  assert.deepEqual(Object.keys(got.exports).sort(), Object.keys(saved.exports).sort());
  for (const name of Object.keys(saved.exports)) assert.deepEqual(JSON.parse(JSON.stringify(got.exports[name])), saved.exports[name], `export: ${name}`);
});

test("a second club's shop emails and exports say its own name, locale and currency, and nothing of Three Wolves'", async () => {
  const { DEFAULT_CLUB_CONFIG } = await import("../lib/club-config.ts");
  const kea = brandLib.brandOf({
    ...DEFAULT_CLUB_CONFIG,
    tenantId: 2,
    slug: "kea-shuttlers",
    name: "Kea Shuttlers Sports Club",
    shortName: "Kea Shuttlers",
    // As parsing gives another club with no inbox or place stored (packages/core club-config).
    contactEmail: "",
    place: "",
    bankAccountName: "",
    bankAccountNumber: "",
    // Its own look: the Sunset Smash scheme, and its logo on its own site.
    theme: { scheme: "sunset-smash", logoUrl: "https://kea.example/logo.png" },
    country: "AU",
    timezone: "Australia/Sydney",
    currency: "AUD",
    languages: ["en"],
    memberships: { ...DEFAULT_CLUB_CONFIG.memberships, days: ["tuesday", "saturday"] },
  });
  assert.equal(kea.locale, "en-AU");
  // Kea's own deployment. Its stored settings can't be read here (no
  // database), so the emails keep the brand applied below, as they do in
  // production when the settings are unreadable for a moment.
  process.env.TENANT_SLUG = "kea-shuttlers";
  brandLib.applyClubBrand(kea);
  try {
    const exportsOut = await allExports(kea);
    const emails = await allShopEmails({ adminInbox: false });
    const all = JSON.stringify({ exportsOut, emails });
    for (const banned of [/three ?wolves/i, /\bwol(f|ves)\b/i, /NZD/, /NZ time/, /en-NZ/, /Pacific\/Auckland/, /Christchurch/i]) {
      assert.doesNotMatch(all, banned, `Kea's output mentions ${banned}`);
    }
    const finance = exportsOut["finance preset=all"] as { disposition: string; workbook: { creator: string; sheets: { cells: { ref: string; value: unknown }[] }[] } };
    assert.equal(finance.disposition, 'attachment; filename="kea-shuttlers-financials-all-time.xlsx"');
    assert.equal(finance.workbook.creator, "Kea Shuttlers Sports Club");
    const cell = (ref: string) => finance.workbook.sheets[0].cells.find((c) => c.ref === ref)?.value;
    assert.equal(cell("A1"), "Kea Shuttlers Sports Club — Financial report");
    assert.equal(cell("H6"), "Amount (AUD)");
    // Sydney's clock: 27 Nov 07:30 UTC is 6:30 pm there (8:30 pm in Christchurch).
    assert.match(String(cell("A4")), /^Generated: 27 Nov 2026, 6:30\spm \(AU time\)$/);
    const jersey = exportsOut["jersey everything"] as { disposition: string; workbook: { sheets: { name: string; cells: { ref: string; value: unknown }[] }[] } };
    assert.equal(jersey.disposition, 'attachment; filename="kea-shuttlers-jersey-2026-11-27.xlsx"');
    assert.equal(jersey.workbook.sheets[2].cells[0].value, "Kea Shuttlers jersey registrations — 2026-11-27");
    assert.equal((exportsOut["shop open"] as { disposition: string }).disposition, 'attachment; filename="kea-shuttlers-shop-open.xlsx"');
    // The emails: the club's name in the footer, its currency and its time zone in the text.
    const placed = emails["order placed, cash (en)"][0];
    assert.match(placed.html, /Kea Shuttlers Sports Club/);
    assert.match(placed.text, /Bring \$45 cash to your next play day\. Held until Fri, 4 Dec\./);
    // Its emails wear its scheme (burnt orange, sunny yellow) and its logo, not Three Wolves' navy and bronze.
    assert.match(placed.html, /#c2410c/i);
    assert.match(placed.html, /https:\/\/kea\.example\/logo\.png/);
    for (const navyOrBronze of [/#184467/i, /#C4892A/i, /#0e2c3f/i]) assert.doesNotMatch(placed.html, navyOrBronze);
    // Kea hasn't given its inbox yet: the shop's admin alert goes nowhere rather than to Three Wolves.
    assert.equal(emails["order placed, cash (en)"].length, 1);
    assert.equal(emails.oversold.length, 0);
    // Shop and membership receipts (what the member's statement says).
    assert.equal(brandLib.shopDescription("Club tee (M)", "cash"), "Kea Shuttlers shop — Club tee (M) — cash");
    assert.equal(brandLib.membershipDescription("monthly", "tuesday"), "Kea Shuttlers — Monthly Membership (Tuesday)");
    assert.equal(brandLib.membershipDayList(), "Tuesday and Saturday");
  } finally {
    delete process.env.TENANT_SLUG;
    brandLib.applyClubBrand(brandLib.BUILT_IN_BRAND);
  }
});

test("the short name: stored, else the built-in one for the built-in club only, else the club's own name", async () => {
  const { parseClubConfig } = await import("@luvallplay/core/club-config");
  const { DEFAULT_CLUB_CONFIG } = await import("../lib/club-config.ts");
  const row = (slug: string, name: string, terms: object) => ({ id: 2, slug, name, country: "NZ", region: "syd", timezone: "Pacific/Auckland", currency: "NZD", languages: ["en"], terms });
  const short = (slug: string, name: string, terms: object) => parseClubConfig(row(slug, name, terms), [], DEFAULT_CLUB_CONFIG).config.shortName;
  assert.equal(short("kea-shuttlers", "Kea Shuttlers Sports Club", { short_name: "Kea" }), "Kea");
  assert.equal(short("kea-shuttlers", "Kea Shuttlers Sports Club", {}), "Kea Shuttlers Sports Club");
  assert.equal(short("kea-shuttlers", "Kea Shuttlers Sports Club", { short_name: "  " }), "Kea Shuttlers Sports Club");
  assert.equal(short(DEFAULT_CLUB_CONFIG.slug, DEFAULT_CLUB_CONFIG.name, {}), "Three Wolves");
  assert.equal(short(DEFAULT_CLUB_CONFIG.slug, DEFAULT_CLUB_CONFIG.name, { short_name: "3W" }), "3W");
  // A club without its short name stored isn't reported as a problem, and Three Wolves' stored settings don't differ from the built-in ones.
  const { config, problems } = parseClubConfig(row(DEFAULT_CLUB_CONFIG.slug, DEFAULT_CLUB_CONFIG.name, {}), [], DEFAULT_CLUB_CONFIG);
  assert.ok(!problems.some((p) => p.includes("short")), problems.join("; "));
  const { diffClubConfig } = await import("@luvallplay/core/club-config");
  assert.ok(!diffClubConfig(DEFAULT_CLUB_CONFIG, config).some((d) => d.startsWith("shortName")));
  // The brand of the built-in settings is the built-in brand.
  assert.deepEqual(brandLib.brandOf(DEFAULT_CLUB_CONFIG), brandLib.BUILT_IN_BRAND);
});

test("the membership-day SQL is the text the queries had typed in", async () => {
  const { membershipDayOfDateSql } = await import("../lib/db.ts");
  assert.equal(membershipDayOfDateSql("sessions.date"), "CASE EXTRACT(DOW FROM sessions.date) WHEN 5 THEN 'friday' WHEN 3 THEN 'wednesday' END");
});
