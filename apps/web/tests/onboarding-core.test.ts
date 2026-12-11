// Club onboarding (lane O), the pure parts: the answers, the rows a club is
// made of, the column matcher, the normalisation of a spreadsheet's cells,
// CSV reading and what the AI is shown. packages/core/src/onboarding.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { MODULES } from "@luvallplay/modules";
import { parseClubConfig, type TenantRow } from "@luvallplay/core/club-config";
import {
  EMPTY_DRAFT,
  buildClubRows,
  chosenModules,
  cleanMapping,
  draftProblems,
  headerSignature,
  maskCell,
  maskHeader,
  maskedSample,
  matchByNames,
  normaliseDate,
  normaliseDay,
  normaliseEmail,
  normaliseName,
  normalisePhone,
  normalisePlan,
  normaliseRows,
  parseDelimited,
  readDraft,
  slugify,
  sniffDateOrder,
  sniffDelimiter,
  splitFullName,
  stepProblems,
  toSheet,
  type Draft,
  ONBOARDING_COUNTRIES,
  isTimeZone,
} from "@luvallplay/core/onboarding";
import { DEFAULT_CLUB_CONFIG } from "../lib/club-config.ts";

const MODS = MODULES.map((m) => ({ id: m.id, core: m.core, requires: m.requires, payments: m.payments, paymentModes: m.paymentModes, availability: m.availability }));

const kea: Draft = readDraft({
  club: { name: "Kea Shuttlers", shortName: "Kea", slug: "kea-shuttlers", sport: "badminton", country: "NZ", city: "Nelson", timezone: "Pacific/Auckland", contactEmail: "Hello@Kea.example", languages: ["en"] },
  owner: { name: "Aroha Ngata", email: "Aroha@Kea.example" },
  look: { scheme: "ocean-drive" },
  setup: {
    preset: "competitive",
    paymentMode: "offline",
    memberships: true,
    playDays: [
      { day: "tuesday", start: "19:00", end: "21:30", venue: "Saxton Stadium", courts: 3 },
      { day: "thursday", start: "18:30", end: "21:00", venue: "Saxton Stadium", courts: 4 },
    ],
  },
});

describe("the answers", () => {
  test("a slug from any name, in the form tenants_slug_check allows", () => {
    assert.equal(slugify("Kea Shuttlers Badminton Club"), "kea-shuttlers-badminton-club");
    assert.equal(slugify("  Câu lạc bộ Đà Nẵng!! "), "cau-lac-bo-da-nang");
    assert.equal(slugify("5 Foxes"), "5-foxes");
    assert.match(slugify("x".repeat(80) + " y"), /^[a-z0-9]+(-[a-z0-9]+)*$/);
    assert.ok(slugify("x".repeat(80)).length <= 40);
  });

  test("whatever was stored reads as a complete draft; unknown values fall back", () => {
    assert.deepEqual(readDraft(null), { ...EMPTY_DRAFT, club: { ...EMPTY_DRAFT.club, languages: ["en"] } });
    const odd = readDraft({ club: { country: "XX", timezone: "Mars/Base", sport: "quidditch", languages: ["fr"] }, look: { scheme: "<script>", logoUrl: "javascript:alert(1)" }, setup: { preset: "pro", paymentMode: "online", memberships: true, playDays: [{ day: "funday" }] } });
    assert.equal(odd.club.country, "NZ");
    assert.equal(odd.club.timezone, "Pacific/Auckland");
    assert.equal(odd.club.sport, "badminton");
    assert.deepEqual(odd.club.languages, ["en"]);
    assert.equal(odd.look.scheme, "court-green");
    assert.equal(odd.look.logoUrl, null);
    assert.equal(odd.setup.preset, "social");
    assert.equal(odd.setup.paymentMode, "free", "card payments aren't offered by the wizard");
    assert.equal(odd.setup.memberships, false, "a free club has no memberships");
    assert.deepEqual(odd.setup.playDays, []);
    assert.equal(kea.club.contactEmail, "hello@kea.example");
    assert.equal(kea.owner.email, "aroha@kea.example");
  });

  test("the problems that stop Create, by screen", () => {
    assert.deepEqual(draftProblems(kea), []);
    const empty = readDraft({});
    assert.deepEqual(stepProblems(empty, 1).map((p) => p.key).sort(), ["err_name", "err_owner_email", "err_slug"]);
    assert.deepEqual(stepProblems(empty, 2), []);
    const reserved = readDraft({ ...kea, club: { ...kea.club, slug: "admin" } });
    assert.deepEqual(draftProblems(reserved).map((p) => p.key), ["err_slug_reserved"]);
    const own = readDraft({ ...kea, look: { scheme: null, primary: "#123456", accent: "nope" } });
    assert.deepEqual(draftProblems(own).map((p) => p.key), ["err_colors"]);
    const late = readDraft({ ...kea, setup: { ...kea.setup, playDays: [{ day: "monday", start: "21:00", end: "19:00", venue: "", courts: 2 }] } });
    assert.deepEqual(draftProblems(late).map((p) => p.key), ["err_play_day_time"]);
  });
});

describe("the rows a club is made of", () => {
  test("modules: the core, the preset's, what they need; never a hidden one or one the money mode can't run", () => {
    const on = chosenModules(kea, MODS);
    for (const m of MODULES.filter((x) => x.core)) assert.ok(on.has(m.id), m.id);
    for (const id of ["court-board", "casual-play", "round-robin", "arena", "gallery", "memberships"]) assert.ok(on.has(id), id);
    for (const m of MODULES.filter((x) => x.availability === "hidden")) assert.ok(!on.has(m.id), m.id);
    const free = chosenModules(readDraft({ ...kea, setup: { ...kea.setup, preset: "academy", paymentMode: "free" } }), MODS);
    assert.ok(!free.has("memberships"), "memberships need a way to pay");
    assert.ok(free.has("day-requests"));
  });

  test("a new club's settings load with no problems, in its own words, currency and time zone", () => {
    const rows = buildClubRows(kea, MODS, { today: "2026-12-01", theme: { scheme: "ocean-drive" } });
    assert.equal(rows.tenant.status, "setup", "jobs skip it until it goes live");
    assert.equal(rows.tenant.currency, "NZD");
    assert.equal(rows.tenant.region, "syd");
    const tenant: TenantRow = { id: 7, ...rows.tenant };
    const { config, problems } = parseClubConfig(tenant, rows.modules, DEFAULT_CLUB_CONFIG);
    assert.deepEqual(problems, []);
    assert.equal(config.name, "Kea Shuttlers");
    assert.equal(config.shortName, "Kea");
    assert.equal(config.contactEmail, "hello@kea.example");
    assert.equal(config.place, "Nelson, NZ");
    assert.deepEqual(config.memberships.days, ["tuesday", "thursday"]);
    assert.ok(!JSON.stringify(rows).match(/Wol(f|ves)/), "nothing of Three Wolves");
    assert.equal(rows.modules.length, MODULES.length, "one row per module, on or off");
    // No bank account given: none at all, never the built-in club's.
    assert.deepEqual(rows.tenant.bank_details, { cash_at_hall: true });
    assert.deepEqual([config.bankAccountName, config.bankAccountNumber], ["", ""]);
  });

  test("the bank account given in the wizard is the club's account in its settings", () => {
    const d = readDraft({ ...kea, setup: { ...kea.setup, bankAccountName: "  KEA SHUTTLERS INC <b> ", bankAccountNumber: "12-3456-7890123-00" } });
    assert.equal(d.setup.bankAccountName, "KEA SHUTTLERS INC b");
    const rows = buildClubRows(d, MODS, { today: "2026-12-01", theme: {} });
    assert.deepEqual(rows.tenant.bank_details, { cash_at_hall: true, account_name: "KEA SHUTTLERS INC b", account_number: "12-3456-7890123-00" });
    const { config, problems } = parseClubConfig({ id: 7, ...rows.tenant }, rows.modules, DEFAULT_CLUB_CONFIG);
    assert.deepEqual(problems, []);
    assert.deepEqual([config.bankAccountName, config.bankAccountNumber], ["KEA SHUTTLERS INC b", "12-3456-7890123-00"]);
    // A free club takes no payments: no bank details stored.
    assert.equal(buildClubRows(readDraft({ ...d, setup: { ...d.setup, paymentMode: "free", memberships: false } }), MODS, { today: "2026-12-01", theme: {} }).tenant.bank_details, null);
  });

  test("play days: the next eight weeks of the template, one per date, in the club's courts", () => {
    const rows = buildClubRows(kea, MODS, { today: "2026-12-01", theme: {} });
    assert.equal(rows.sessions.length, 16);
    assert.equal(rows.sessions[0].date, "2026-12-03", "Thursday after Tuesday 1 Dec");
    assert.equal(rows.sessions[0].courts, 4);
    assert.equal(rows.sessions[0].max_spots, 24);
    assert.ok(rows.sessions.every((s) => s.date > "2026-12-01"));
    assert.deepEqual(buildClubRows(readDraft({ ...kea, setup: { ...kea.setup, playDays: [] } }), MODS, { today: "2026-12-01", theme: {} }).sessions, []);
  });

  test("the logo and font go into the theme", () => {
    const d = readDraft({ ...kea, look: { scheme: "ocean-drive", logoUrl: "https://x.public.blob.vercel-storage.com/kea.png", font: { family: "Kea Sans", src: "https://x.public.blob.vercel-storage.com/kea.woff2" } } });
    const t = buildClubRows(d, MODS, { today: "2026-12-01", theme: { scheme: "ocean-drive" } }).tenant.theme;
    assert.equal(t.logoUrl, "https://x.public.blob.vercel-storage.com/kea.png");
    assert.deepEqual(t.fonts, [{ family: "Kea Sans", src: "https://x.public.blob.vercel-storage.com/kea.woff2", weight: 400, style: "normal" }]);
  });
});

describe("the column matcher (no AI)", () => {
  test("English headers, in any case and spacing", () => {
    assert.deepEqual(matchByNames(["First Name", "Surname", "E-mail Address", "Mobile", "Membership Type", "Expiry Date", "Notes"]), [
      "first_name", "last_name", "email", "phone", "membership_plan", "membership_end", null,
    ]);
  });
  test("Vietnamese headers", () => {
    assert.deepEqual(matchByNames(["Họ và tên", "Số điện thoại", "Email", "Ngày bắt đầu"]), ["full_name", "phone", "email", "membership_start"]);
  });
  test("full name is dropped when first and last are there; each field once", () => {
    assert.deepEqual(matchByNames(["Name", "First name", "Last name", "Email", "Email 2"]), [null, "first_name", "last_name", "email", null]);
  });
  test("a column of addresses is the email column, whatever it is called", () => {
    assert.deepEqual(matchByNames(["Player", "Contact"], [["Jane Doe", "jane@x.example"], ["Tom Lee", "tom@y.example"]]), ["full_name", "email"]);
  });
  test("a mapping from elsewhere is made safe", () => {
    assert.deepEqual(cleanMapping(["email", "email", "bogus", "phone"], 5), ["email", null, null, "phone", null]);
    assert.equal(headerSignature([" First  Name", "EMAIL"]), headerSignature(["first name", "email"]));
  });
});

describe("normalising cells", () => {
  test("emails", () => {
    assert.equal(normaliseEmail(" Jane.DOE@Example.com "), "jane.doe@example.com");
    assert.equal(normaliseEmail("mailto:a@b.co"), "a@b.co");
    for (const bad of ["", "jane", "jane@", "jane@x", "a b@c.de", "<a@b.cd>"]) assert.equal(normaliseEmail(bad), null, bad);
  });
  test("names", () => {
    assert.equal(normaliseName("jANE"), "jANE", "mixed case is kept as written");
    assert.equal(normaliseName("JANE"), "Jane");
    assert.equal(normaliseName("o'connor"), "O'Connor");
    assert.equal(normaliseName("mei-lin"), "Mei-Lin");
    assert.equal(normaliseName("McKenzie"), "McKenzie");
    assert.deepEqual(splitFullName("Jane Mary Doe"), { first: "Jane Mary", last: "Doe" });
    assert.deepEqual(splitFullName("DOE, JANE"), { first: "Jane", last: "Doe" });
    assert.deepEqual(splitFullName("Cher"), { first: "Cher", last: "" });
    assert.deepEqual(splitFullName("NGUYỄN VĂN AN"), { first: "Nguyễn Văn", last: "An" });
  });
  test("phones, local and international", () => {
    assert.equal(normalisePhone("021 123 4567", "64"), "+64211234567");
    assert.equal(normalisePhone("+64 21 123 4567", "64"), "+64211234567");
    assert.equal(normalisePhone("0412 345 678", "61"), "+61412345678");
    assert.equal(normalisePhone("0061 412 345 678", "61"), "+61412345678");
    assert.equal(normalisePhone("211234567", "64"), "+64211234567");
    assert.equal(normalisePhone("12", "64"), null);
    assert.equal(normalisePhone("call me", "64"), null);
  });
  test("dates in every usual shape, in the given order", () => {
    assert.equal(normaliseDate("2026-02-03", "dmy"), "2026-02-03");
    assert.equal(normaliseDate("2026-02-03T00:00:00.000Z", "mdy"), "2026-02-03");
    assert.equal(normaliseDate("3/2/2026", "dmy"), "2026-02-03");
    assert.equal(normaliseDate("3/2/2026", "mdy"), "2026-03-02");
    assert.equal(normaliseDate("03.02.26", "dmy"), "2026-02-03");
    assert.equal(normaliseDate("3 Feb 2026", "mdy"), "2026-02-03");
    assert.equal(normaliseDate("Feb 3, 2026", "dmy"), "2026-02-03");
    assert.equal(normaliseDate("46056", "dmy"), "2026-02-03", "an Excel serial day");
    assert.equal(normaliseDate("31/2/2026", "dmy"), null);
    assert.equal(normaliseDate("soon", "dmy"), null);
    assert.equal(sniffDateOrder(["3/2/2026", "25/12/2026"]), "dmy");
    assert.equal(sniffDateOrder(["12/25/2026"]), "mdy");
    assert.equal(sniffDateOrder(["2026/12/25"]), "ymd");
    assert.equal(sniffDateOrder(["3/2/2026"], "mdy"), "mdy", "ambiguous: the fallback");
  });
  test("plans and days", () => {
    assert.equal(normalisePlan("Monthly"), "monthly");
    assert.equal(normalisePlan("3 months"), "quarterly");
    assert.equal(normalisePlan("Term"), "quarterly");
    assert.equal(normalisePlan("Gói tháng"), "monthly");
    assert.equal(normalisePlan("annual"), null);
    assert.equal(normaliseDay("Tue"), "tuesday");
    assert.equal(normaliseDay("Thursdays"), "thursday");
    assert.equal(normaliseDay("Thứ Ba"), "tuesday");
    assert.equal(normaliseDay("someday"), null);
  });
});

describe("rows through a mapping", () => {
  const opts = { hints: { dateOrder: "dmy" as const }, callingCode: "64", membershipDays: ["tuesday", "thursday"] as ("tuesday" | "thursday")[], cycleDays: { monthly: 28, quarterly: 84 }, memberships: true };
  const mapping = cleanMapping(["full_name", "email", "phone", "membership_plan", "membership_end", "membership_day"], 6);
  test("good rows, errors per row with their line, warnings kept apart", () => {
    const out = normaliseRows(
      [
        ["Jane Doe", "Jane@X.example", "021 123 4567", "Monthly", "28/2/2026", "Tue"],
        ["", "", "", "", "", ""],
        ["Tom Lee", "", "", "", "", ""],
        ["Ann Bee", "not-an-email", "", "", "", ""],
        ["Jane Again", "jane@x.example", "", "", "", ""],
        ["Ola Sun", "ola@x.example", "123", "Quarterly", "1/1/2026", "Thu"],
        ["Bad Date", "bad@x.example", "", "Monthly", "31/2/2026", ""],
        ["Wrong Day", "day@x.example", "", "Monthly", "1/3/2026", "Sunday"],
        ["", "noname@x.example", "", "", "", ""],
      ],
      mapping,
      opts,
    );
    assert.deepEqual(out.rows.map((r) => r.email), ["jane@x.example", "ola@x.example", "noname@x.example"]);
    assert.deepEqual(out.rows[0], {
      line: 2, email: "jane@x.example", firstName: "Jane", lastName: "Doe", phone: "021 123 4567", phoneE164: "+64211234567",
      membership: { plan: "monthly", day: "tuesday", start: "2026-02-01", end: "2026-02-28" },
    });
    assert.deepEqual(out.rows[1].membership, { plan: "quarterly", day: "thursday", start: "2025-10-10", end: "2026-01-01" });
    assert.deepEqual(out.problems, [
      { line: 4, problems: ["row_no_email"] },
      { line: 5, problems: ["row_bad_email"] },
      { line: 6, problems: ["row_duplicate"] },
      { line: 8, problems: ["row_bad_date"] },
      { line: 9, problems: ["row_day_not_played"] },
    ]);
    assert.deepEqual(out.warnings, [{ line: 7, problems: ["row_bad_phone"] }, { line: 10, problems: ["row_no_name"] }]);
  });
  test("a club without memberships ignores membership columns, and says so", () => {
    const out = normaliseRows([["Jane Doe", "jane@x.example", "", "Monthly", "28/2/2026", ""]], mapping, { ...opts, memberships: false });
    assert.equal(out.rows[0].membership, null);
    assert.deepEqual(out.warnings, [{ line: 2, problems: ["row_memberships_off"] }]);
  });
});

describe("CSV and the AI's sample", () => {
  test("comma, semicolon and tab; quotes; a BOM; a title line above the header", () => {
    assert.equal(sniffDelimiter("a;b;c\n1;2;3"), ";");
    assert.equal(sniffDelimiter("a\tb\n1\t2"), "\t");
    assert.equal(sniffDelimiter('"a,b";c;d'), ";");
    assert.deepEqual(parseDelimited('\uFEFFName,Email\r\n"Doe, Jane","j@x.example"\r\n\r\n"Say ""hi""",t@x.example\n'), [["Name", "Email"], ["Doe, Jane", "j@x.example"], ['Say "hi"', "t@x.example"]]);
    const sheet = toSheet([["Members 2026"], ["Name", "Email", ""], ["Jane", "j@x.example", "x"]]);
    assert.deepEqual(sheet.headers, ["Name", "Email", "Column C"]);
    assert.deepEqual(sheet.rows, [["Jane", "j@x.example", "x"]]);
    assert.equal(sheet.firstLine, 3, "rows are numbered as the file shows them");
  });
  test("what leaves the server: no address, number or name, at most five rows", () => {
    assert.equal(maskCell("jane.doe@example.com"), "j***@***.***");
    assert.equal(maskCell("+64 21 123 4567"), "+99 99 999 9999");
    assert.equal(maskCell("Jane Doe"), "J*** D**");
    assert.equal(maskCell("Nguyễn Văn An"), "N***** V** A*");
    assert.equal(maskCell("Monthly"), "Monthly");
    assert.equal(maskCell("Tue"), "Tue");
    assert.equal(maskCell("3 months"), "3 months");
    // Digits inside text are masked as well as the words around them.
    assert.equal(maskCell("Mobile: 021 555 1234"), "M*****: 999 999 9999");
    assert.equal(maskCell("Jane Doe 0211234567"), "J*** D** 9999999999");
    // Dates are kept only in a column the matcher took for a membership date; anywhere else (a date of birth) they are masked.
    assert.equal(maskCell("3/2/2026", { dateColumn: true }), "3/2/2026");
    assert.equal(maskCell("3/2/1987"), "9/9/9999");
    assert.equal(maskCell("1987-02-03"), "9999-99-99");
    // Five or more digits (an Excel day number, a member number) only in a membership date column.
    assert.equal(maskCell("46056", { dateColumn: true }), "46056");
    assert.equal(maskCell("46056"), "99999");
    assert.equal(maskCell("123456"), "999999");
  });

  test("headings: usual heading words are sent; anything else is masked like a cell", () => {
    assert.equal(maskHeader("First Name"), "First Name");
    assert.equal(maskHeader("E-mail Address"), "E-mail Address");
    assert.equal(maskHeader("Date of birth"), "Date of birth");
    assert.equal(maskHeader("Họ và tên"), "Họ và tên");
    assert.equal(maskHeader("Column C"), "Column C");
    assert.equal(maskHeader("Jane Doe"), "J*** D**");
    assert.equal(maskHeader("jane@club.example"), "j***@***.***");
    assert.equal(maskHeader("021 555 1234"), "999 999 9999");
  });

  test("a sheet with no header row: its first member, read as the headings, is masked too", () => {
    const sheet = { headers: ["Jane Doe", "jane@club.example", "021 555 1234", "12/04/1987", "Monthly"], rows: [["Tom Lee", "tom@club.example", "022 765 4321", "03/09/1990", "Quarterly"]] };
    const sent = JSON.stringify(maskedSample(sheet));
    for (const secret of ["Jane", "Doe", "club.example", "555", "1234", "1987", "Tom", "Lee", "765", "1990"]) assert.ok(!sent.includes(secret), `${secret} was sent: ${sent}`);
    assert.ok(sent.includes("Monthly") && sent.includes("Quarterly"));
  });

  test("the sample keeps dates only in the membership date columns it is given", () => {
    const sheet = { headers: ["Name", "Date of birth", "Paid until"], rows: [["Jane Doe", "12/04/1987", "28/02/2026"]] };
    assert.deepEqual(maskedSample(sheet, new Set([2])).rows, [["J*** D**", "99/99/9999", "28/02/2026"]]);
  });

  test("the sample is at most five rows, with nothing about anyone", () => {
    const rows = Array.from({ length: 9 }, (_, i) => [`Person${i} Smith`, `p${i}@club.example`, `021 555 00${i}${i}`, "Monthly"]);
    const sample = maskedSample({ headers: ["Name", "Email", "Phone", "Plan"], rows });
    assert.equal(sample.rows.length, 5);
    const sent = JSON.stringify(sample);
    assert.ok(!/club\.example|Smith|Person|555/.test(sent), sent);
  });
});

describe("worldwide clubs", () => {
  test("any country and any real time zone is kept; a made-up zone falls back to the country's", () => {
    const vn = readDraft({ club: { country: "VN", timezone: "Asia/Ho_Chi_Minh", city: "Quận 3" } });
    assert.equal(vn.club.country, "VN");
    assert.equal(vn.club.timezone, "Asia/Ho_Chi_Minh");
    assert.deepEqual(vn.club.languages, ["vi"]);
    const us = readDraft({ club: { country: "US", timezone: "Pacific/Honolulu" } });
    assert.equal(us.club.timezone, "Pacific/Honolulu", "a zone from another part of the world is allowed");
    assert.equal(readDraft({ club: { country: "US", timezone: "Mars/Base" } }).club.timezone, "America/New_York");
  });

  test("every country has a code, a currency, a calling code and a zone the runtime knows", () => {
    assert.ok(ONBOARDING_COUNTRIES.length >= 240);
    const names = new Intl.DisplayNames(["en"], { type: "region" });
    for (const c of ONBOARDING_COUNTRIES) {
      assert.match(c.code, /^[A-Z]{2}$/);
      assert.match(c.currency, /^[A-Z]{3}$/, c.code);
      assert.match(c.callingCode, /^\d{1,3}$/, c.code);
      assert.ok(isTimeZone(c.timezone), `${c.code} ${c.timezone}`);
      assert.notEqual(names.of(c.code), c.code, `${c.code} has a name`);
    }
    assert.equal(new Set(ONBOARDING_COUNTRIES.map((c) => c.code)).size, ONBOARDING_COUNTRIES.length);
  });
});
