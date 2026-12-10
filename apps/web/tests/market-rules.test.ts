// The Marketplace's rules as pure code (Marketplace plan, Task 1): limits,
// banned items, the contact-detail check, prices, the commitment states and
// the terms version. No database here.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BANNED_ITEMS,
  CATEGORIES,
  COMMIT_STATES,
  CONDITIONS,
  LISTING_STATUSES,
  MARKET_LIMITS,
  MARKET_RULES_VERSION,
  SEARCH_TEXT_MAX,
  bannedItem,
  searchTextOf,
  checkListing,
  checkMarketText,
  cleanCity,
  contactDetail,
  isCurrentTerms,
  isFinalCommitState,
  listingAfterCommitEvent,
  nextCommitState,
  nextTermsVersion,
  parsePrice,
  termsChanged,
  type CommitEvent,
  type CommitState,
  type ListingInput,
} from "@luvallplay/core/marketplace";

const ctx = { currency: "NZD", sports: ["badminton", "pickleball"] } as const;

function listing(overrides: Partial<ListingInput> = {}): ListingInput {
  return {
    title: "Yonex Astrox 88D, 4U",
    description: "Restrung in October. A small chip on the frame, see the photos.",
    priceMinor: 12000,
    category: "racquets",
    condition: "good",
    sport: "badminton",
    photoIds: [11, 12],
    ...overrides,
  };
}

function errorsOf(input: ListingInput, context: { currency: string; sports: readonly string[] } = ctx) {
  const result = checkListing(input, context);
  return result.ok ? [] : result.errors;
}

// ── Limits and lists ────────────────────────────────────────────────────────

test("the limits, lists and rules version are the plan's", () => {
  assert.deepEqual(MARKET_LIMITS, {
    title: [3, 80],
    description: 2000,
    photos: [1, 10],
    priceMax: 10_000_000,
    activePerSeller: 20,
    question: 300,
    answer: 600,
    questionsPerDay: 20,
    days: 30,
    renewals: 3,
  });
  assert.equal(MARKET_RULES_VERSION, "2026-12-10");
  assert.deepEqual(CATEGORIES, ["racquets", "shoes", "clothing", "bags", "balls_shuttles", "strings_grips", "training", "other"]);
  assert.deepEqual(CONDITIONS, ["new", "like_new", "good", "fair"]);
  assert.deepEqual(COMMIT_STATES, ["requested", "confirmed", "declined", "withdrawn", "released"]);
  assert.deepEqual(LISTING_STATUSES, ["active", "committed", "sold", "expired", "removed"]);
});

test("every banned kind the plan names is in the data", () => {
  assert.deepEqual(
    BANNED_ITEMS.map((b) => b.kind),
    ["weapons", "drugs", "alcohol", "tobacco", "animals", "counterfeit", "adult", "personal_data", "gift_cards", "tickets"],
  );
  for (const b of BANNED_ITEMS) assert.ok(b.words.length > 0, b.kind);
});

// ── checkListing ────────────────────────────────────────────────────────────

test("a good listing is cleaned and passes", () => {
  const result = checkListing(listing({ title: "  Yonex   Astrox 88D  " }), ctx);
  assert.ok(result.ok);
  assert.equal(result.value.title, "Yonex Astrox 88D");
  assert.equal(result.value.priceMinor, 12000);
  assert.equal(result.value.currency, "NZD");
  assert.deepEqual(result.value.photoIds, [11, 12]);
  assert.equal(result.value.searchText, "yonex astrox 88d restrung in october. a small chip on the frame, see the photos.");
});

test("Vietnamese text is kept as typed and searched without accents", () => {
  const result = checkListing(listing({ title: "Giày cầu lông size 42", description: "Mới đi hai lần." }), { currency: "VND", sports: ["badminton"] });
  assert.ok(result.ok);
  assert.equal(result.value.title, "Giày cầu lông size 42");
  assert.equal(result.value.searchText, "giay cau long size 42 moi di hai lan.");
});

test("searchText fits the column for any script: Hangul folds back to syllables, and anything longer is cut, never split", () => {
  assert.equal(SEARCH_TEXT_MAX, 4200, "market_listings_search_text_check (0031)");
  const codePoints = (s: string) => Array.from(s).length;
  // 2,000 Hangul syllables: NFD alone would make them about 6,000 jamo.
  const hangul = "배드민턴라켓".repeat(400).slice(0, 2000);
  const korean = checkListing(listing({ title: "요넥스 라켓 팝니다", description: hangul }), ctx);
  assert.ok(korean.ok, JSON.stringify(korean));
  assert.equal(korean.value.searchText, `요넥스 라켓 팝니다 ${hangul}`, "stored as typed (NFC), so a typed query matches it");
  assert.equal(korean.value.searchText, korean.value.searchText.normalize("NFC"));
  assert.ok(codePoints(korean.value.searchText) <= SEARCH_TEXT_MAX);
  // Long mixed scripts (a Hebrew presentation form is three code points once cleaned; "İ" would lower to two): within the limit.
  for (const description of ["\uFB2C".repeat(660), "İ".repeat(2000), Array.from("Đặng 배드 \uFB2C 😀 ".repeat(200)).slice(0, 1700).join("")]) {
    const r = checkListing(listing({ title: "Mixed 텍스트 \uFB2C", description }), ctx);
    assert.ok(r.ok, JSON.stringify(r).slice(0, 200));
    assert.ok(codePoints(r.value.searchText) <= SEARCH_TEXT_MAX, String(codePoints(r.value.searchText)));
  }
  // Whatever comes in, the folded text is cut at the limit on a whole code point.
  const cut = searchTextOf("Emoji", "😀".repeat(5000));
  assert.equal(codePoints(cut), SEARCH_TEXT_MAX);
  assert.ok(!/[\uD800-\uDBFF]$/.test(cut), "no half of a pair at the end");
  assert.equal(searchTextOf("Yonex", "Astrox"), "yonex astrox");
});

test("title_required: missing, blank, or under 3 characters", () => {
  assert.deepEqual(errorsOf(listing({ title: undefined })), ["title_required"]);
  assert.deepEqual(errorsOf(listing({ title: "   " })), ["title_required"]);
  assert.deepEqual(errorsOf(listing({ title: "ab" })), ["title_required"]);
  assert.deepEqual(errorsOf(listing({ title: "abc" })), []);
});

test("title_too_long past 80 characters", () => {
  assert.deepEqual(errorsOf(listing({ title: "x".repeat(81) })), ["title_too_long"]);
  assert.deepEqual(errorsOf(listing({ title: "x".repeat(80) })), []);
  // Characters, not bytes: 80 Vietnamese letters fit.
  assert.deepEqual(errorsOf(listing({ title: "ợ".repeat(80) })), []);
});

test("description_too_long past 2,000; empty is fine; paragraphs are kept", () => {
  assert.deepEqual(errorsOf(listing({ description: "x".repeat(2001) })), ["description_too_long"]);
  assert.deepEqual(errorsOf(listing({ description: "x".repeat(2000) })), []);
  const none = checkListing(listing({ description: undefined }), ctx);
  assert.ok(none.ok);
  assert.equal(none.value.description, "");
  const paras = checkListing(listing({ description: "  First line.  \r\n\n\n\n  Second   line.\n" }), ctx);
  assert.ok(paras.ok);
  assert.equal(paras.value.description, "First line.\n\nSecond line.");
});

test("price_invalid: not a whole number, negative, or over 10,000,000 minor units", () => {
  for (const priceMinor of [-1, 10_000_001, 12.5, "1200", null, undefined, Number.NaN]) {
    assert.deepEqual(errorsOf(listing({ priceMinor })), ["price_invalid"], String(priceMinor));
  }
  assert.deepEqual(errorsOf(listing({ priceMinor: 0 })), []); // Free
  assert.deepEqual(errorsOf(listing({ priceMinor: 10_000_000 })), []);
  // A currency the code doesn't know is never guessed.
  assert.deepEqual(errorsOf(listing(), { currency: "EUR", sports: ["badminton"] }), ["price_invalid"]);
});

test("category_invalid, condition_invalid and sport_invalid", () => {
  assert.deepEqual(errorsOf(listing({ category: "cars" })), ["category_invalid"]);
  assert.deepEqual(errorsOf(listing({ condition: "broken" })), ["condition_invalid"]);
  assert.deepEqual(errorsOf(listing({ sport: "tennis" })), ["sport_invalid"]); // not one of the club's sports
  assert.deepEqual(errorsOf(listing({ sport: undefined })), ["sport_invalid"]);
});

test("photos_required and too_many_photos", () => {
  assert.deepEqual(errorsOf(listing({ photoIds: [] })), ["photos_required"]);
  assert.deepEqual(errorsOf(listing({ photoIds: undefined })), ["photos_required"]);
  assert.deepEqual(errorsOf(listing({ photoIds: [1, "2"] })), ["photos_required"]);
  assert.deepEqual(errorsOf(listing({ photoIds: [1, 0] })), ["photos_required"]);
  assert.deepEqual(errorsOf(listing({ photoIds: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] })), ["too_many_photos"]);
  assert.deepEqual(errorsOf(listing({ photoIds: [1, 2, 3, 4, 5, 6] })), []);
  // A photo given twice counts once.
  const twice = checkListing(listing({ photoIds: [5, 5, 6] }), ctx);
  assert.ok(twice.ok);
  assert.deepEqual(twice.value.photoIds, [5, 6]);
});

test("every error is reported at once", () => {
  const errors = errorsOf({ title: "", priceMinor: -5, category: "x", condition: "y", sport: "z", photoIds: [] });
  assert.deepEqual(errors, ["title_required", "price_invalid", "category_invalid", "condition_invalid", "sport_invalid", "photos_required"]);
});

test("banned_item in the title or the description, with or without diacritics", () => {
  assert.deepEqual(errorsOf(listing({ title: "Thuốc lá điện tử mới" })), ["banned_item"]);
  assert.deepEqual(errorsOf(listing({ title: "thuoc la dien tu moi" })), ["banned_item"]);
  assert.deepEqual(errorsOf(listing({ title: "THUỐC LÁ ĐIỆN TỬ" })), ["banned_item"]);
  assert.deepEqual(errorsOf(listing({ description: "Comes with a free vape" })), ["banned_item"]);
  assert.deepEqual(errorsOf(listing({ description: "Comes with a free v4pe" })), ["banned_item"]);
  assert.deepEqual(errorsOf(listing({ title: "Replica Yonex racquet" })), ["banned_item"]);
  assert.deepEqual(errorsOf(listing({ title: "Gift card for the pro shop" })), ["banned_item"]);
  assert.deepEqual(errorsOf(listing({ title: "Hàng nhái Victor" })), ["banned_item"]);
});

test("bannedItem names the kind, and leaves ordinary gear alone", () => {
  assert.equal(bannedItem("Thuốc lá điện tử"), "tobacco");
  assert.equal(bannedItem("air pistol"), "weapons");
  assert.equal(bannedItem("Steroids for recovery"), "drugs");
  assert.equal(bannedItem("Tickets to the final"), "tickets");
  assert.equal(bannedItem("Yonex Astrox 88D, 4U, restrung in October"), null);
  assert.equal(bannedItem("Court shoes, size 42, worn twice"), null);
  assert.equal(bannedItem("Hàng giá rẻ, vợt còn mới"), null); // "giá" (price) is not "giả" (fake)
  assert.equal(bannedItem("hang gia re"), null);
});

test("not_allowed: contact details in the title or the description", () => {
  for (const text of [
    "email me: sam.lee@gmail.com",
    "sam (at) example (dot) com",
    "call 0912 345 678",
    "call 0912-345-678",
    "call 0912.345.678",
    "ring +64 21 123 4567",
    "O912 345 678",
    "see www.example.com",
    "https://shop.example/racquet",
    "zalo.me/0912345678",
    "t.me/samlee",
    "follow @samlee",
    "Zalo me",
    "zal0 me",
    "message me on WhatsApp",
    "Messenger: Sam Lee",
    "telegram or viber",
    "on signal",
    "liên hệ qua Zalo",
    "sđt mình",
    "sdt0912345678",
  ]) {
    assert.deepEqual(errorsOf(listing({ description: text })), ["not_allowed"], text);
  }
  assert.deepEqual(errorsOf(listing({ title: "Racquet, zalo 0912345678" })), ["not_allowed"]);
});

test("ordinary listing numbers are not phone numbers", () => {
  for (const text of [
    "Yonex Astrox 88D 4U G5",
    "Bought for 1.500.000đ, selling for 900.000đ",
    "Bought for 1 500 000 VND",
    "Paid $1,234.50 new",
    "Sizes 40 41 42 43 44",
    "Used in the 2024-2025 season",
    "Tension 24 lbs, 3 months old",
    "Model 2024, 100% original",
    "Bag for 6 racquets, 2 compartments",
    "A messenger bag for your gear",
    "Good condition. Có bao vợt.",
    "Size 4.5, fits well",
    "Victor Thruster K 9900 - 2023",
    "Nanoflare 1000Z 4UG5 1.000.000đ",
    "Giá 2.500.000 - 3.000.000",
    "BG80 0.68mm, tension 11-12 kg",
    "Kệ vợt, sung sướng khi chơi",
  ]) {
    assert.equal(contactDetail(text), null, text);
    assert.deepEqual(errorsOf(listing({ description: text })), [], text);
  }
});

test("contactDetail says which kind it found", () => {
  assert.equal(contactDetail("sam@example.com"), "email");
  assert.equal(contactDetail("0912 345 678"), "phone");
  assert.equal(contactDetail("example.vn"), "url");
  assert.equal(contactDetail("@samlee"), "handle");
  assert.equal(contactDetail("whatsapp"), "app");
  // Full-width digits are digits.
  assert.equal(contactDetail("０９１２３４５６７８"), "phone");
});

test("not_allowed: words the screen refuses or holds", () => {
  assert.deepEqual(errorsOf(listing({ description: "Pay upfront by wire transfer" })), ["not_allowed"]);
  assert.deepEqual(errorsOf(listing({ title: "Faggot racquet" })), ["not_allowed"]);
});

test("a listing can be both banned and not allowed", () => {
  assert.deepEqual(errorsOf(listing({ title: "Vape, zalo me" })), ["banned_item", "not_allowed"]);
});

// ── Questions and answers ───────────────────────────────────────────────────

test("questions and answers: limits, contact details refused, held words held", () => {
  assert.deepEqual(checkMarketText("  Is the grip   original? ", "question"), { ok: true, text: "Is the grip original?", held: false });
  assert.deepEqual(checkMarketText("x".repeat(301), "question"), { ok: false, code: "too_long" });
  assert.deepEqual(checkMarketText("x".repeat(600), "answer"), { ok: true, text: "x".repeat(600), held: false });
  assert.deepEqual(checkMarketText("x".repeat(601), "answer"), { ok: false, code: "too_long" });
  assert.deepEqual(checkMarketText("   ", "question"), { ok: false, code: "required" });
  assert.deepEqual(checkMarketText("Text me on 0912 345 678", "answer"), { ok: false, code: "not_allowed" });
  assert.deepEqual(checkMarketText("Có zalo không bạn?", "question"), { ok: false, code: "not_allowed" });
  assert.deepEqual(checkMarketText("You nigger", "question"), { ok: false, code: "not_allowed" });
  assert.deepEqual(checkMarketText("Is this a scam? Lừa đảo à?", "question"), { ok: true, text: "Is this a scam? Lừa đảo à?", held: true });
});

// ── City ────────────────────────────────────────────────────────────────────

test("a city is 2-40 letters, spaces, hyphens and apostrophes, never an address", () => {
  assert.equal(cleanCity("  Hà   Nội "), "Hà Nội");
  assert.equal(cleanCity("Hồ Chí Minh"), "Hồ Chí Minh");
  assert.equal(cleanCity("Te Awamutu"), "Te Awamutu");
  assert.equal(cleanCity("Mount Maunganui-Papamoa"), "Mount Maunganui-Papamoa");
  assert.equal(cleanCity("Coeur d'Alene"), "Coeur d'Alene");
  assert.equal(cleanCity("12 Queen St"), null);
  assert.equal(cleanCity("A"), null);
  assert.equal(cleanCity("x".repeat(41)), null);
  assert.equal(cleanCity("Auckland, NZ"), null);
  assert.equal(cleanCity(42), null);
});

// ── Prices (Review Focus 4) ─────────────────────────────────────────────────

test("'1.234,50' and '$1,234.50' give the same minor units (Review Focus 4)", () => {
  assert.equal(parsePrice("1.234,50", "NZD", "vi"), 123450);
  assert.equal(parsePrice("$1,234.50", "NZD", "en"), 123450);
  assert.equal(parsePrice("1.234,50", "NZD", "en"), 123450);
  assert.equal(parsePrice("$1,234.50", "NZD", "vi"), 123450);
  assert.equal(parsePrice("NZ$ 1 234.50", "NZD", "en"), 123450);
  assert.equal(parsePrice("1234.5", "NZD", "en"), 123450);
  assert.equal(parsePrice("12,5", "NZD", "vi"), 1250);
  assert.equal(parsePrice("0", "NZD", "en"), 0);
  assert.equal(parsePrice("120", "NZD", "en"), 12000);
});

test("dong: grouped either way, with or without a symbol", () => {
  assert.equal(parsePrice("1.500.000", "VND", "vi"), 1_500_000);
  assert.equal(parsePrice("1,500,000", "VND", "en"), 1_500_000);
  assert.equal(parsePrice("1.500.000 ₫", "VND", "vi"), 1_500_000);
  assert.equal(parsePrice("1.500.000đ", "VND", "vi"), 1_500_000);
  assert.equal(parsePrice("1500000 VND", "VND", "vi"), 1_500_000);
  assert.equal(parsePrice("150.000", "VND", "en"), 150_000); // dong has no decimals, so "." groups
  assert.equal(parsePrice("150,000", "VND", "vi"), 150_000);
});

test("a price that can't be read is null (price_invalid), never a guess", () => {
  for (const [raw, currency, locale] of [
    ["", "NZD", "en"],
    ["abc", "NZD", "en"],
    ["-5", "NZD", "en"],
    ["1,23,456", "NZD", "en"],
    ["12.50.1", "NZD", "en"],
    ["1.234,567", "NZD", "en"],
    ["12.5", "VND", "vi"],
    ["$100", "VND", "vi"],
    ["100 ₫", "NZD", "en"],
    ["100", "EUR", "en"],
    ["1e5", "NZD", "en"],
    ["Infinity", "NZD", "en"],
    ["99999999999999999999", "NZD", "en"],
  ] as const) {
    assert.equal(parsePrice(raw, currency, locale), null, `${raw} ${currency} ${locale}`);
  }
  // A lone separator before three digits is the locale's grouping mark, or not a price.
  assert.equal(parsePrice("12.345", "NZD", "vi"), 1_234_500);
  assert.equal(parsePrice("12,345", "NZD", "en"), 1_234_500);
  assert.equal(parsePrice("12.345", "NZD", "en"), null);
  assert.equal(parsePrice("12,345", "NZD", "vi"), null);
});

// ── The commitment states ───────────────────────────────────────────────────

test("every allowed and refused commitment transition", () => {
  const expected: Record<CommitState, Record<CommitEvent, CommitState | null>> = {
    requested: { confirm: "confirmed", decline: "declined", withdraw: "withdrawn", release: null },
    confirmed: { confirm: null, decline: null, withdraw: "withdrawn", release: "released" },
    declined: { confirm: null, decline: null, withdraw: null, release: null },
    withdrawn: { confirm: null, decline: null, withdraw: null, release: null },
    released: { confirm: null, decline: null, withdraw: null, release: null },
  };
  for (const state of COMMIT_STATES) {
    for (const event of ["confirm", "decline", "withdraw", "release"] as const) {
      assert.equal(nextCommitState(state, event), expected[state][event], `${state} + ${event}`);
    }
  }
});

// ── The terms version ───────────────────────────────────────────────────────

test("price, title, description, condition or photos change the terms; the rest don't", () => {
  const before = { title: "Astrox 88D", description: "Restrung", priceMinor: 12000, condition: "good", photoIds: [1, 2] };
  assert.equal(termsChanged(before, {}), false);
  assert.equal(termsChanged(before, { priceMinor: 12000, title: "Astrox 88D" }), false);
  assert.equal(termsChanged(before, { priceMinor: 11000 }), true);
  assert.equal(termsChanged(before, { title: "Astrox 88D Pro" }), true);
  assert.equal(termsChanged(before, { description: "Restrung in October" }), true);
  assert.equal(termsChanged(before, { condition: "fair" }), true);
  assert.equal(termsChanged(before, { photoIds: [1, 2, 3] }), true);
  assert.equal(termsChanged(before, { photoIds: [2, 1] }), true); // the first photo is the one buyers see
  assert.equal(termsChanged(before, { photoIds: [1, 2] }), false);
  assert.equal(termsChanged(before, { category: "bags", sport: "pickleball", city: "Hamilton" }), false);
  assert.equal(nextTermsVersion(3, true), 4);
  assert.equal(nextTermsVersion(3, false), 3);
  assert.equal(isCurrentTerms(4, 4), true);
  assert.equal(isCurrentTerms(3, 4), false);
});

// ── After review ────────────────────────────────────────────────────────────

test("phone digits joined by any short run of symbols or spaces are a phone", () => {
  for (const text of [
    "0912    345    678",
    "0912 -- 345 -- 678",
    "0912/345/678",
    "0912·345·678",
    "0912*345*678",
    "0912 | 345 | 678",
    "0912,345,678",
    "0912_345_678",
    "0912 ~~ 345 ~~ 678",
  ]) {
    assert.equal(contactDetail(text), "phone", text);
  }
});

test("invisible fillers and combining marks don't split a phone number", () => {
  for (const text of ["0912\u034f345\u034f678", "091\u0332234\u0332567\u03328", "0912\u2800345\u2800678", "0912\u3164345678", "0912\u115f345\u1160678", "0912\uffa0345678", "0912\u2060345\u00ad678"]) {
    assert.equal(contactDetail(text), "phone", JSON.stringify(text));
  }
  // The same characters don't hide an app's name either.
  assert.equal(contactDetail("za\u0332lo"), "app");
});

test("unbroken prices and lists of prices are not phones; phones without a 0 still are", () => {
  for (const text of [
    "1500000",
    "giá 2500000đ",
    "giá 2500000 đ",
    "1500000 dong",
    "1500000 VND",
    "1500000vnđ",
    "$1500000",
    "12000000đ",
    "100.000 200.000 300.000",
    "100.000, 200.000, 300.000",
    "1.500.000₫ 900.000₫",
    "1500000₫ 900000₫",
    "1,500,000 VND",
    "1.200.000 / 2 racquets",
    "Bought 2024\n1.500.000đ",
  ]) {
    assert.equal(contactDetail(text), null, text);
  }
  for (const text of [
    "912345678", // a VN mobile without its 0: 9 digits
    "912345678đ", // too long for a price with a mark
    "84912345678",
    "21123456", // an NZ mobile without its 0: 8 digits
    "211234567",
    "9123456",
    "21 123 4567",
    "912 345 678",
    "100.000 200.000 0912345678",
    "0912345đ",
  ]) {
    assert.equal(contactDetail(text), "phone", text);
  }
});

test("a number split between the title and the description is still a phone", () => {
  // checkListing reads the title and description as one text, a line apart.
  assert.deepEqual(errorsOf(listing({ title: "Racquet 0912", description: "345 678" })), ["not_allowed"]);
  assert.deepEqual(errorsOf(listing({ title: "Astrox 88D 2024", description: "1.500.000đ, like new" })), []);
});

test("emails, links, handles and app names written around the check", () => {
  for (const [text, kind] of [
    ["an at yahoo dot com", "email"],
    ["an AT yahoo DOT com", "email"],
    ["sam at example dot com dot vn", "email"],
    ["anh@yahoo", "email"],
    ["anh @ gmail", "email"],
    ["example,com", "url"],
    ["example。com", "url"],
    ["bit .ly/x", "url"],
    ["bit . ly / x", "url"],
    ["linktr.ee/x", "url"],
    ["beacons.ai/sam", "url"],
    ["Zá Lô", "app"],
    ["za lo", "app"],
    ["z a l o", "app"],
    ["z.a.l.o", "app"],
    ["2alo", "app"],
    ["zalo123", "app"],
    ["Vi ber", "app"],
    ["Phây búc", "app"],
    ["tiktok", "app"],
    ["tik tok", "app"],
    ["ig: samlee", "handle"],
    ["IG : sam.lee", "handle"],
  ] as const) {
    assert.equal(contactDetail(text), kind, text);
  }
});

test("the wider contact check leaves ordinary listing text alone", () => {
  for (const text of [
    "Meet at the club, pick up only",
    "Draw a dot to mark the sweet spot",
    "Polka dot bag, a dot com era design",
    "Good condition. Me and my wife played twice.",
    "Sizes: 40 / 41 / 42",
    "Weight 85g / 4U / G5",
    "Price: 900.000 (was 1.500.000)",
    "Grip size G5, 88D, BG80",
    "Model 2024, 100% original",
    "I am selling a bag",
    "Tension 24 lbs, 3 months old",
    "Gửi hàng toàn quốc, giá 1.200.000đ",
    "Giày size 42, đi 2 lần",
    "Bought 12/05/2024",
    "Bought 05.12.2024, used twice",
    "Camp 15/11/2024 - 20/11/2024",
    "Combo 3 cái 450.000đ / 1 cái 160.000đ",
    "Mua 12/2023, giá gốc 3.200.000 VND",
  ]) {
    assert.equal(contactDetail(text), null, text);
  }
});

test("banned words: gear that only sounds banned passes, the real thing doesn't", () => {
  for (const text of [
    "Replica jersey, size M",
    "Replica jerseys from the 2024 Thomas Cup",
    "Wine red shoes, size 42",
    "Wine-red grip",
    "ID card holder on the strap",
    "Bag with a ticket holder and a shoe pocket",
    "Ticket pocket on the side",
    "Warranty voucher included",
    "Voucher included",
    "Pistol grip handle",
    "Pistol grips, set of two",
  ]) {
    assert.equal(bannedItem(text), null, text);
    assert.deepEqual(errorsOf(listing({ description: text })), [], text);
  }
  for (const [text, kind] of [
    ["Replica Yonex racquet", "counterfeit"],
    ["Replica jersey and a replica racquet", "counterfeit"],
    ["Red wine, two bottles", "alcohol"],
    ["Air pistol with a pistol grip", "weapons"],
    ["ID card, real", "personal_data"],
    ["Two tickets to the final, with a ticket holder", "tickets"],
    ["Voucher for the pro shop", "gift_cards"],
  ] as const) {
    assert.equal(bannedItem(text), kind, text);
  }
});

test("isFinalCommitState: declined, withdrawn and released are final", () => {
  assert.deepEqual(
    COMMIT_STATES.filter((s) => isFinalCommitState(s)),
    ["declined", "withdrawn", "released"],
  );
});

test("the listing's status after a commitment event; a sold listing never comes back", () => {
  // Confirming takes an active listing to committed, and only an active one.
  assert.equal(listingAfterCommitEvent("active", "requested", "confirm"), "committed");
  for (const status of ["committed", "sold", "expired", "removed"] as const) {
    assert.equal(listingAfterCommitEvent(status, "requested", "confirm"), null, status);
  }
  // A confirmed buyer withdrawing, or the seller releasing them, puts a committed listing back.
  assert.equal(listingAfterCommitEvent("committed", "confirmed", "withdraw"), "active");
  assert.equal(listingAfterCommitEvent("committed", "confirmed", "release"), "active");
  // ...but never a sold, expired or removed one.
  for (const status of ["sold", "expired", "removed"] as const) {
    assert.equal(listingAfterCommitEvent(status, "confirmed", "withdraw"), status, status);
    assert.equal(listingAfterCommitEvent(status, "confirmed", "release"), status, status);
  }
  // A requested buyer withdrawing, or being declined, leaves the listing as it was.
  assert.equal(listingAfterCommitEvent("active", "requested", "withdraw"), "active");
  assert.equal(listingAfterCommitEvent("committed", "requested", "decline"), "committed");
  // An event the commitment can't take is refused.
  assert.equal(listingAfterCommitEvent("committed", "withdrawn", "withdraw"), null);
  assert.equal(listingAfterCommitEvent("active", "requested", "release"), null);
});

test("termsChanged compares the text as it is saved", () => {
  const before = { title: "Astrox 88D", description: "a\n\nb", priceMinor: 12000, condition: "good", photoIds: [1] };
  assert.equal(termsChanged(before, { description: "a\n\nb\n\n\n" }), false);
  assert.equal(termsChanged(before, { description: "  a  \r\n\n\n\n b " }), false);
  assert.equal(termsChanged(before, { title: "  Astrox   88D " }), false);
  assert.equal(termsChanged(before, { description: "a\nb" }), true); // a paragraph break is part of the text
  assert.equal(termsChanged(before, { description: "a\n\nc" }), true);
  assert.equal(termsChanged({ ...before, description: "b" }, { description: "b\n\n\n" }), false);
});

// ── Security review (whole branch) ──────────────────────────────────────────

test("look-alike letters from Cyrillic and Greek, and an I for an l, don't get round the contact and banned checks", () => {
  for (const [text, kind] of [
    ["zаlo: samlee", "handle"], // Cyrillic а
    ["Zаlo me", "app"],
    ["Ζalo me", "app"], // Greek capital zeta
    ["teIegram", "app"], // capital I for l
    ["message me on whаtsаpp", "app"],
    ["sam.lee@gmаil.com", "email"],
    ["see ехample.com", "url"], // Cyrillic е and х
    ["follow @sаmlee", "handle"],
  ] as const) {
    assert.equal(contactDetail(text), kind, text);
  }
  for (const [text, kind] of [
    ["vаpe pen", "tobacco"], // Cyrillic а
    ["cоcaine", "drugs"], // Cyrillic о
    ["Vаpe pen", "tobacco"],
    ["ϲigarettes", "tobacco"], // Greek lunate sigma
  ] as const) {
    assert.equal(bannedItem(text), kind, text);
    assert.deepEqual(errorsOf(listing({ title: text })), ["banned_item"], text);
  }
  // Questions and answers too, and the listing's title.
  for (const text of ["zаlo: samlee", "Ζalo me", "teIegram?", "Có zаlo không?"]) {
    assert.deepEqual(checkMarketText(text, "question"), { ok: false, code: "not_allowed" }, text);
    assert.deepEqual(checkMarketText(text, "answer"), { ok: false, code: "not_allowed" }, text);
    assert.deepEqual(errorsOf(listing({ title: `Racquet, ${text}` })), ["not_allowed"], text);
  }
});

test("Vietnamese, Korean, Chinese, Japanese and whole Russian or Greek words are left alone by the look-alike reading", () => {
  for (const text of [
    "Vợt Yonex Astrox 88D còn mới, giá 1.500.000đ, giao hàng tận nơi ở Hà Nội",
    "Giày cầu lông size 42, đi 2 lần, Ưu tiên khách ở Đà Nẵng",
    "ĐIỆN THOẠI không bán, chỉ bán vợt",
    "배드민턴 라켓, 거의 새것",
    "羽毛球拍，九成新",
    "バドミントンラケット、ほぼ新品",
    "Ракетка Yonex, почти новая",
    "Ρακέτα σε καλή κατάσταση",
    "iPhone case, McIntosh bag",
  ]) {
    assert.equal(contactDetail(text), null, text);
    assert.equal(bannedItem(text), null, text);
    assert.deepEqual(errorsOf(listing({ description: text })), [], text);
    assert.equal(checkMarketText(text, "question").ok, true, text);
  }
});

test("two groups of seven or more digits are a phone, unless they read as a model and a year", () => {
  for (const text of ["text 9123 4567", "call 123 4567", "9123-4567", "ring 21 1234567"]) {
    assert.equal(contactDetail(text), "phone", text);
  }
  for (const text of ["Victor Thruster K 9900 - 2023", "Model 2024, 100% original", "Astrox 1000 2023", "Bought 12/05/2024", "Sizes 40 41 42 43"]) {
    assert.equal(contactDetail(text), null, text);
  }
});

test("more apps: snapchat, discord, kakao, what's app, and line: or wa: with a handle", () => {
  for (const [text, kind] of [
    ["add me on snapchat", "app"],
    ["Snap chat me", "app"],
    ["discord: samlee", "app"],
    ["on Discord", "app"],
    ["kakao samlee", "app"],
    ["Kakao talk", "app"],
    ["what's app me", "app"],
    ["What’s App", "app"],
    ["line: samlee", "handle"],
    ["LINE : sam_lee", "handle"],
    ["wa: samlee", "handle"],
  ] as const) {
    assert.equal(contactDetail(text), kind, text);
  }
  for (const text of ["Line judge shoes, size 42", "A line of tape on the frame", "On the line, never out", "Wash at 30"]) {
    assert.equal(contactDetail(text), null, text);
  }
});

test("the town goes through the contact and word screens too", () => {
  for (const city of ["Zalo samlee", "Telegram", "Zаlo", "Whatsapp", "Vape"]) assert.equal(cleanCity(city), null, city);
  for (const city of ["Hà Nội", "Whanganui", "Te Awamutu", "Hồ Chí Minh", "Đà Nẵng", "Lower Hutt", "Coeur d'Alene"]) assert.equal(cleanCity(city), city, city);
});
