// What the server sends that isn't a page: emails, payment descriptions,
// webhook headers, redirects, operator hints. Three Wolves' stay exactly as
// they were (tests/email-wording.test.ts holds its emails word for word);
// another club's — here a Vietnamese club with no bank account, inbox or
// place stored — never carry Three Wolves' name, account, inbox or headers.
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.RESEND_API_KEY = "re_test_captured";
process.env.EMAIL_FROM = "club@server.test";
process.env.NEXT_PUBLIC_SITE_URL = "https://one-day-or-day-one.luvallplay.com";
delete process.env.VERCEL_ENV;
delete process.env.POSTGRES_URL;
delete process.env.TENANT_SLUG;
delete process.env.CLUB_SETTINGS_SOURCE;
delete process.env.CUTOVER_REPLY_TO;

const brandLib = await import("../lib/club-brand.ts");
const { DEFAULT_CLUB_CONFIG } = await import("../lib/club-config.ts");
const { parseClubConfig, diffClubConfig } = await import("@luvallplay/core/club-config");
const { capturedOutbox, clearCapturedOutbox } = await import("../lib/side-effects.ts");

const SLUG = "one-day-or-day-one";
const THREE_WOLVES_WORDS = [/three ?wolves/i, /threewolves/i, /\bwol(f|ves)\b/i, /0949150/, /01-0798/, /Christchurch/i, /Pacific\/Auckland/];

/** The Vietnamese club as parseClubConfig gives it with nothing but its name stored. */
function oneDay(over: Partial<import("@luvallplay/core/club-config").ClubConfig> = {}) {
  const row = { id: 2, slug: SLUG, name: "One day or day one", country: "VN", region: "sin", timezone: "Asia/Ho_Chi_Minh", currency: "VND", languages: ["vi", "en"], terms: {}, theme: { scheme: "sunset-smash" }, bank_details: { cash_at_hall: true } };
  return { ...parseClubConfig(row, [], DEFAULT_CLUB_CONFIG).config, ...over };
}

async function asOtherClub<T>(config: ReturnType<typeof oneDay>, run: () => Promise<T>): Promise<T> {
  process.env.TENANT_SLUG = SLUG;
  brandLib.applyClubBrand(brandLib.brandOf(config));
  try {
    return await run();
  } finally {
    delete process.env.TENANT_SLUG;
    brandLib.applyClubBrand(brandLib.BUILT_IN_BRAND);
  }
}

test("the bank account: stored in bank_details; the built-in one for Three Wolves only; none for another club", () => {
  const row = (slug: string, bank: unknown) => ({ id: 1, slug, name: "A club", country: "NZ", region: "syd", timezone: "Pacific/Auckland", currency: "NZD", languages: ["en"], terms: {}, bank_details: bank });
  const parsed = (slug: string, bank: unknown) => parseClubConfig(row(slug, bank), [], DEFAULT_CLUB_CONFIG).config;
  // Three Wolves: its stored row (migration 0003) and no row at all give the same account.
  const tw = parsed(DEFAULT_CLUB_CONFIG.slug, { account_name: "THREE WOLVES BADMINTON CLUB INC", account_number: "01-0798-0949150-00", cash_at_hall: true });
  assert.equal(tw.bankAccountName, "THREE WOLVES BADMINTON CLUB INC");
  assert.equal(tw.bankAccountNumber, "01-0798-0949150-00");
  assert.deepEqual([parsed(DEFAULT_CLUB_CONFIG.slug, null).bankAccountName, parsed(DEFAULT_CLUB_CONFIG.slug, null).bankAccountNumber], [tw.bankAccountName, tw.bankAccountNumber]);
  assert.ok(!diffClubConfig(DEFAULT_CLUB_CONFIG, tw).some((d) => d.startsWith("bankAccount")));
  // Another club: its own, else nothing (never Three Wolves').
  const own = parsed(SLUG, { account_name: "CLB ONE DAY", account_number: "0123456789", cash_at_hall: true });
  assert.deepEqual([own.bankAccountName, own.bankAccountNumber], ["CLB ONE DAY", "0123456789"]);
  for (const bank of [null, {}, { cash_at_hall: true }, { account_name: "  ", account_number: "<b>" }]) {
    const c = parsed(SLUG, bank);
    assert.deepEqual([c.bankAccountName, c.bankAccountNumber], ["", ""], JSON.stringify(bank));
  }
  // The brand: Three Wolves' built-in account; another club's own or none.
  assert.deepEqual(brandLib.brandOf(DEFAULT_CLUB_CONFIG), brandLib.BUILT_IN_BRAND);
  assert.deepEqual([brandLib.brandOf(oneDay()).bankAccountName, brandLib.brandOf(oneDay()).bankAccountNumber], ["", ""]);
});

test("another club's jersey email gives no account but its own, and nothing of Three Wolves'", async () => {
  const e = await import("../lib/email.ts");
  const send = async (lang: "en" | "vi") => {
    clearCapturedOutbox();
    await e.sendJerseyRegistrationEmail({ to: "mai@server.test", firstName: "Mai", refCode: "OD-ABC1", priceCents: 150_000, earlyBird: true, lang, deadline: new Date("2026-12-01T10:00:00Z") });
    return capturedOutbox().map(({ subject, text, html }) => ({ subject, text, html }));
  };
  // No account stored: the member is asked to contact the club.
  await asOtherClub(oneDay(), async () => {
    for (const lang of ["en", "vi"] as const) {
      const sent = await send(lang);
      assert.equal(sent.length, 1);
      const all = JSON.stringify(sent);
      for (const banned of THREE_WOLVES_WORDS) assert.doesNotMatch(all, banned, `${lang}: ${banned}`);
      assert.match(sent[0].text, lang === "vi" ? /liên hệ câu lạc bộ để nhận thông tin chuyển khoản/ : /Contact the club for its bank details\./);
      assert.match(sent[0].subject, /One day or day one/);
      // Its own clock: 10:00 UTC is 5 pm in Ho Chi Minh City.
      assert.match(sent[0].text, /17:00|5:00\spm/i);
    }
  });
  // Its own account stored: that one is printed.
  await asOtherClub(oneDay({ bankAccountName: "CLB ONE DAY", bankAccountNumber: "0123456789" }), async () => {
    const [en] = await send("en");
    assert.match(en.text, /Please transfer .* to CLB ONE DAY, 0123456789\./);
    assert.match(en.html, /<strong>CLB ONE DAY<\/strong><br\/>0123456789/);
    for (const banned of THREE_WOLVES_WORDS) assert.doesNotMatch(JSON.stringify(en), banned);
  });
});

test("Three Wolves' jersey email still prints its own account", async () => {
  const e = await import("../lib/email.ts");
  brandLib.applyClubBrand(brandLib.BUILT_IN_BRAND);
  clearCapturedOutbox();
  await e.sendJerseyRegistrationEmail({ to: "mia@server.test", firstName: "Mia", refCode: "TW-ABC1", priceCents: 4500, earlyBird: false, deadline: null });
  const [sent] = capturedOutbox();
  assert.match(sent.text, /Please transfer .* to THREE WOLVES BADMINTON CLUB INC, 01-0798-0949150-00\./);
  assert.ok(brandLib.clubBankAccount());
});

test("payment descriptions: Three Wolves' exactly as before; another club's own name", async () => {
  const { membershipDescription } = await import("../lib/payments/membership.ts");
  assert.equal(await membershipDescription("monthly", "friday", "one-time"), "Three Wolves — Monthly Membership (Friday) — one-time");
  assert.equal(await membershipDescription("quarterly", "wednesday"), "Three Wolves — Quarterly Membership (Wednesday)");
  await asOtherClub(oneDay(), async () => {
    // Its settings can't be read here (no database): the applied brand answers, as in the club-brand helpers.
    assert.equal(brandLib.membershipDescription("monthly", "friday"), "One day or day one — Monthly Membership (Friday)");
  });
});

test("webhook headers: X-ThreeWolves-* for Three Wolves only; X-Luvallplay-* for any other club", async () => {
  const { webhookHeaders } = await import("../lib/webhooks.ts");
  assert.deepEqual(webhookHeaders("attendance.recorded", 7, "t=1,v1=ab", "three-wolves"), {
    "Content-Type": "application/json",
    "User-Agent": "ThreeWolves-Webhooks/1",
    "X-ThreeWolves-Event": "attendance.recorded",
    "X-ThreeWolves-Delivery": "7",
    "X-ThreeWolves-Signature": "t=1,v1=ab",
  });
  // The deployment's own club by default (three-wolves off production with no TENANT_SLUG).
  assert.equal(webhookHeaders("attendance.recorded", 7, "s")["User-Agent"], "ThreeWolves-Webhooks/1");
  const other = webhookHeaders("attendance.recorded", 7, "t=1,v1=ab", SLUG);
  assert.deepEqual(other, {
    "Content-Type": "application/json",
    "User-Agent": "Luvallplay-Webhooks/1",
    "X-Luvallplay-Event": "attendance.recorded",
    "X-Luvallplay-Delivery": "7",
    "X-Luvallplay-Signature": "t=1,v1=ab",
  });
  for (const banned of THREE_WOLVES_WORDS) assert.doesNotMatch(JSON.stringify(other), banned);
});

test("redirects: Three Wolves' studio and old logo URL on its site only", async () => {
  const { REDIRECTS, redirectsFor } = await import("../lib/redirects.ts");
  assert.deepEqual(redirectsFor("three-wolves"), REDIRECTS);
  assert.deepEqual(REDIRECTS.slice(0, 4).map((r) => [r.source, r.destination]), [
    ["/uploads/Three%20wolves%20logo%20transparent.svg", "/uploads/three-wolves-logo-transparent.svg"],
    ["/uploads/Three wolves logo transparent.svg", "/uploads/three-wolves-logo-transparent.svg"],
    ["/studio", "https://threewolves.sanity.studio"],
    ["/studio/:path*", "https://threewolves.sanity.studio"],
  ]);
  const other = redirectsFor(SLUG);
  assert.equal(other.length, REDIRECTS.length - 4);
  assert.ok(!other.some((r) => r.source.startsWith("/studio")));
  // (Route paths such as /profile/wolf-vision are the app's URLs, not wording.)
  for (const banned of [/three ?wolves/i, /threewolves/i, /sanity\.studio/]) assert.doesNotMatch(JSON.stringify(other), banned);
});

test("cutover emails: another club's replies never go to Three Wolves' Gmail", async () => {
  const { cutoverReplyTo, cutoverFrom } = await import("../lib/cutover-emails.ts");
  const gmail = brandLib.BUILT_IN_BRAND.contactEmail;
  // Three Wolves: exactly as before.
  assert.equal(cutoverReplyTo({}, "three-wolves"), gmail);
  assert.equal(cutoverReplyTo({ CUTOVER_REPLY_TO: "club@three.test" }, "three-wolves"), "club@three.test");
  assert.equal(cutoverFrom({ EMAIL_FROM: "noreply@club.test" }, "three-wolves"), "Three Wolves Badminton <noreply@club.test>");
  await asOtherClub(oneDay(), async () => {
    assert.equal(cutoverReplyTo({}, SLUG), null, "no inbox of its own: no reply-to");
    assert.equal(cutoverReplyTo({ CUTOVER_REPLY_TO: gmail }, SLUG), null, "a copied CUTOVER_REPLY_TO naming Three Wolves' Gmail is refused");
    assert.equal(cutoverReplyTo({ CUTOVER_REPLY_TO: "hello@oneday.test" }, SLUG), "hello@oneday.test");
    assert.equal(cutoverFrom({ EMAIL_FROM: "noreply@club.test" }, SLUG), "One day or day one <noreply@club.test>");
  });
  await asOtherClub(oneDay({ contactEmail: "hi@oneday.test" }), async () => {
    assert.equal(cutoverReplyTo({ CUTOVER_REPLY_TO: gmail.toUpperCase() }, SLUG), "hi@oneday.test");
  });
});

test("operator hints name the club's own site: Three Wolves' for Three Wolves only", async () => {
  // (lib/setup-check.ts's siteAddressHint follows the same rule; that file can't load outside Next: it imports JSON.)
  const { authorizedDomainsHint } = await import("../lib/sms.ts");
  assert.equal(authorizedDomainsHint("three-wolves"), "both threewolvesbadminton.org and www.threewolvesbadminton.org");
  assert.equal(authorizedDomainsHint(SLUG), "one-day-or-day-one.luvallplay.com");
});
