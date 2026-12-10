// The Marketplace's second round as pure code: the one search field (a name,
// a price or a place), delivery options, ten photos, and the trade and its
// ratings (docs/design/marketplace-v2-backend/ratings-design.md). No database.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_DELIVERY_OPTIONS,
  DELIVERY_OPTIONS,
  MARKET_LIMITS,
  TRADE_EVENTS,
  TRADE_LIMITS,
  TRADE_STATUSES,
  checkListing,
  checkTradeRating,
  cleanDeliveryOptions,
  confirmByOf,
  currenciesByExponent,
  disputeReopenable,
  highlightRanges,
  memberRatings,
  nextTradeStatus,
  parseMarketSearch,
  priceBoundsMinor,
  ratingClosesOf,
  ratingEditable,
  ratingEditableUntil,
  ratingWindowOpen,
  ratingsPublished,
  readNumber,
  shortName,
  summariseStars,
  termsChanged,
  tradeAt,
  type ListingInput,
  type TradeActor,
  type TradeEvent,
  type TradeStatus,
  type TradeTimes,
} from "@luvallplay/core/marketplace";

const CTX = { currency: "NZD", sports: ["badminton"] };
const listing = (over: Partial<ListingInput> = {}): ListingInput => ({ title: "Yonex Astrox 88", description: "Barely used.", priceMinor: 12000, category: "racquets", condition: "good", sport: "badminton", photoIds: [1], ...over });

// ── Search ──────────────────────────────────────────────────────────────────

test("search: words are folded, short ones left out, at most eight", () => {
  assert.deepEqual(parseMarketSearch("  Vợt   YONEX  "), { words: ["vot", "yonex"], price: null, numberWord: null, nothing: false });
  assert.deepEqual(parseMarketSearch("size 42").words, ["size"]);
  assert.equal(parseMarketSearch("ab cd").nothing, true, "only short words: nothing matches");
  assert.equal(parseMarketSearch("").nothing, false);
  assert.equal(parseMarketSearch("   ").nothing, false);
  assert.equal(parseMarketSearch("one two3 three four5 five6 six7 seven eight nine ten11").words.length, 8);
  assert.deepEqual(parseMarketSearch("yonex yonex").words, ["yonex"]);
  for (const bad of [undefined, null, 5, {}, []]) assert.deepEqual(parseMarketSearch(bad), { words: [], price: null, numberWord: null, nothing: false });
});

test("search: a number alone is a price, and also a word when it has three digits", () => {
  assert.deepEqual(parseMarketSearch("50"), { words: [], price: { min: 50, max: 50, exact: true }, numberWord: null, nothing: false });
  assert.deepEqual(parseMarketSearch("100"), { words: [], price: { min: 100, max: 100, exact: true }, numberWord: "100", nothing: false });
  assert.deepEqual(parseMarketSearch("49.99").price, { min: 49.99, max: 49.99, exact: true });
  assert.equal(parseMarketSearch("49.99").numberWord, null);
});

test("search: a number among words stays a word, so 'astrox 88' still finds the racquet", () => {
  assert.deepEqual(parseMarketSearch("astrox 88"), { words: ["astrox"], price: null, numberWord: null, nothing: false });
  assert.deepEqual(parseMarketSearch("astrox 100"), { words: ["astrox", "100"], price: null, numberWord: null, nothing: false });
});

test("search: marked prices, ceilings, floors and ranges", () => {
  const price = (text: string) => parseMarketSearch(text).price;
  for (const text of ["$50", "50$", "$ 50", "50 nzd", "NZD 50", "50 usd"]) assert.deepEqual(price(text), { min: 50, max: 50, exact: true }, text);
  for (const text of ["under 100", "Under $100", "<100", "< 100", "<=100", "below 100", "dưới 100", "duoi 100", "max 100"]) assert.deepEqual(price(text), { min: null, max: 100, exact: false }, text);
  for (const text of ["over 100", ">100", ">= 100", "above $100", "trên 100", "min 100"]) assert.deepEqual(price(text), { min: 100, max: null, exact: false }, text);
  for (const text of ["50-100", "50 - 100", "$50-$100", "50 to 100", "50 đến 100", "100-50", "50–100"]) assert.deepEqual(price(text), { min: 50, max: 100, exact: false }, text);
  // With words around it: the price is taken out, the words stay.
  assert.deepEqual(parseMarketSearch("yonex under 100"), { words: ["yonex"], price: { min: null, max: 100, exact: false }, numberWord: null, nothing: false });
  assert.deepEqual(parseMarketSearch("racquet $50-$80 auckland"), { words: ["racquet", "auckland"], price: { min: 50, max: 80, exact: false }, numberWord: null, nothing: false });
  // A price and only short words: the price still searches.
  assert.equal(parseMarketSearch("<100 xs").nothing, false);
});

test("search: Vietnamese prices (dong, thousands grouped, k and tr)", () => {
  const price = (text: string) => parseMarketSearch(text).price;
  assert.deepEqual(price("500.000 ₫"), { min: 500000, max: 500000, exact: true });
  assert.deepEqual(price("500k đ"), { min: 500000, max: 500000, exact: true });
  assert.deepEqual(price("500000đ"), { min: 500000, max: 500000, exact: true });
  assert.deepEqual(price("dưới 1tr"), { min: null, max: 1000000, exact: false });
  assert.deepEqual(price("200k-500k"), { min: 200000, max: 500000, exact: false });
  assert.deepEqual(price("1.500.000"), { min: 1500000, max: 1500000, exact: true });
  assert.deepEqual(price("1.5tr"), { min: 1500000, max: 1500000, exact: true });
  // "đ" in a word is a letter, not the dong.
  assert.deepEqual(parseMarketSearch("đà nẵng").words, ["nang"]);
  assert.deepEqual(parseMarketSearch("Đà Nẵng vợt").words, ["nang", "vot"]);
});

test("search: reading a number", () => {
  assert.equal(readNumber("50"), 50);
  assert.equal(readNumber("1,500"), 1500);
  assert.equal(readNumber("1.500"), 1500);
  assert.equal(readNumber("1.5"), 1.5);
  assert.equal(readNumber("12,50"), 12.5);
  assert.equal(readNumber("2k"), 2000);
  assert.equal(readNumber("2 tr"), 2000000);
  for (const bad of ["", "abc", "1.2.3", "5.", "1,2345", "99999999999999999"]) assert.equal(readNumber(bad), null, bad);
});

test("search: a price as bounds in minor units, by the currency's decimals", () => {
  assert.deepEqual(priceBoundsMinor({ min: 50, max: 50, exact: true }, 2), { min: 5000, max: 5099 }, "'50' is $50.00 to $50.99");
  assert.deepEqual(priceBoundsMinor({ min: 50, max: 50, exact: true }, 0), { min: 50, max: 50 });
  assert.deepEqual(priceBoundsMinor({ min: 49.99, max: 49.99, exact: true }, 2), { min: 4999, max: 4999 });
  assert.deepEqual(priceBoundsMinor({ min: null, max: 100, exact: false }, 2), { min: null, max: 10000 }, "'under 100' takes $100.00, not $100.50");
  assert.deepEqual(priceBoundsMinor({ min: 50, max: 100, exact: false }, 2), { min: 5000, max: 10000 });
  assert.deepEqual(priceBoundsMinor({ min: 100, max: null, exact: false }, 0), { min: 100, max: null });
  const groups = currenciesByExponent();
  assert.deepEqual(groups.find((g) => g.exponent === 0)?.currencies, ["VND"]);
  assert.ok(groups.find((g) => g.exponent === 2)?.currencies.includes("NZD"));
});

test("search: where the words are, for highlighting, accents or not", () => {
  const marked = (text: string, words: string[]) => highlightRanges(text, words).map(([a, b]) => text.slice(a, b));
  assert.deepEqual(marked("Vợt Yonex Astrox", ["vot"]), ["Vợt"]);
  assert.deepEqual(marked("Vợt Yonex Astrox", ["yonex", "astrox"]), ["Yonex", "Astrox"]);
  assert.deepEqual(marked("Đà Nẵng", ["nang"]), ["Nẵng"]);
  assert.deepEqual(marked("Vợt".normalize("NFD"), ["vot"]), ["Vợt".normalize("NFD")], "decomposed text");
  assert.deepEqual(marked("aaa", ["aa"]), ["aaa"], "overlaps are joined");
  assert.deepEqual(highlightRanges("Yonex", ["victor"]), []);
  assert.deepEqual(highlightRanges("", ["x"]), []);
  assert.deepEqual(highlightRanges("Yonex", []), []);
});

// ── Delivery options and photos ─────────────────────────────────────────────

test("delivery: any of the three, at least one, saved in one order", () => {
  assert.deepEqual([...DELIVERY_OPTIONS], ["delivery", "pickup", "meetup"]);
  assert.deepEqual(cleanDeliveryOptions(["meetup", "delivery", "meetup"]), { ok: true, value: ["delivery", "meetup"] });
  assert.deepEqual(cleanDeliveryOptions(["pickup"]), { ok: true, value: ["pickup"] });
  assert.deepEqual(cleanDeliveryOptions(undefined), { ok: true, value: [...DEFAULT_DELIVERY_OPTIONS] }, "an app from before the choice");
  assert.deepEqual(cleanDeliveryOptions([]), { ok: false, code: "delivery_required" });
  for (const bad of [null, "pickup", ["post"], [1], { 0: "pickup" }, ["pickup", null]]) assert.deepEqual(cleanDeliveryOptions(bad), { ok: false, code: "delivery_invalid" });
});

test("a listing carries its delivery options; none chosen is refused", () => {
  const made = checkListing(listing({ deliveryOptions: ["meetup", "pickup", "delivery"] }), CTX);
  assert.ok(made.ok);
  assert.deepEqual(made.value.deliveryOptions, ["delivery", "pickup", "meetup"]);
  const old = checkListing(listing(), CTX);
  assert.ok(old.ok);
  assert.deepEqual(old.value.deliveryOptions, ["pickup", "meetup"]);
  assert.deepEqual(checkListing(listing({ deliveryOptions: [] }), CTX), { ok: false, errors: ["delivery_required"] });
  assert.deepEqual(checkListing(listing({ deliveryOptions: ["drone"] }), CTX), { ok: false, errors: ["delivery_invalid"] });
});

test("terms: taking a delivery option away makes new terms; adding one doesn't", () => {
  const before = { title: "A racquet", description: "", priceMinor: 100, condition: "good", photoIds: [1], deliveryOptions: ["delivery", "pickup"] };
  assert.equal(termsChanged(before, { deliveryOptions: ["pickup"] }), true, "delivery was taken away");
  assert.equal(termsChanged(before, { deliveryOptions: ["meetup"] }), true);
  assert.equal(termsChanged(before, { deliveryOptions: ["delivery", "pickup", "meetup"] }), false, "one more way takes nothing from a buyer");
  assert.equal(termsChanged(before, { deliveryOptions: ["pickup", "delivery"] }), false);
  assert.equal(termsChanged(before, {}), false);
  assert.equal(termsChanged(before, { deliveryOptions: "pickup" as never }), true);
  // A caller that doesn't know the field never sees a change from it.
  assert.equal(termsChanged({ title: "A racquet", description: "", priceMinor: 100, condition: "good", photoIds: [1] }, { deliveryOptions: ["pickup"] }), false);
});

test("photos: one to ten", () => {
  assert.deepEqual([...MARKET_LIMITS.photos], [1, 10]);
  assert.ok(checkListing(listing({ photoIds: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] }), CTX).ok);
  assert.deepEqual(checkListing(listing({ photoIds: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] }), CTX), { ok: false, errors: ["too_many_photos"] });
  assert.deepEqual(checkListing(listing({ photoIds: [] }), CTX), { ok: false, errors: ["photos_required"] });
});

// ── The trade ───────────────────────────────────────────────────────────────

test("the trade's states: every allowed step, and every refused one", () => {
  const allowed: [TradeStatus, TradeEvent, TradeActor, TradeStatus][] = [
    ["awaiting_buyer", "confirm", "buyer", "completed"],
    ["awaiting_buyer", "dispute", "buyer", "disputed"],
    ["awaiting_buyer", "auto", "system", "completed"],
    ["awaiting_buyer", "cancel", "seller", "cancelled"],
    ["awaiting_buyer", "cancel", "buyer", "cancelled"],
    ["awaiting_buyer", "cancel", "system", "cancelled"],
    ["disputed", "confirm", "buyer", "completed"],
    ["disputed", "cancel", "seller", "cancelled"],
    ["disputed", "cancel", "buyer", "cancelled"],
    ["disputed", "cancel", "system", "cancelled"],
  ];
  for (const from of TRADE_STATUSES) {
    for (const event of TRADE_EVENTS) {
      for (const actor of ["seller", "buyer", "system"] as const) {
        const want = allowed.find(([f, e, a]) => f === from && e === event && a === actor)?.[3] ?? null;
        assert.equal(nextTradeStatus(from, event, actor), want, `${from} + ${event} by ${actor}`);
      }
    }
  }
  // The seller can never complete their own sale, and nobody can leave a finished trade.
  assert.equal(nextTradeStatus("awaiting_buyer", "confirm", "seller"), null);
  assert.equal(nextTradeStatus("completed", "cancel", "seller"), null, "a release after completion can't dodge a rating");
  assert.equal(nextTradeStatus("disputed", "auto", "system"), null, "a disputed trade never completes by itself");
});

const SOLD = new Date("2026-12-01T10:00:00Z");
const days = (n: number, from: Date = SOLD) => new Date(from.getTime() + n * 86_400_000);
const hours = (n: number, from: Date) => new Date(from.getTime() + n * 3_600_000);
const waiting: TradeTimes = { status: "awaiting_buyer", soldAt: SOLD, confirmBy: confirmByOf(SOLD), completedAt: null, completedBy: null, ratingClosesAt: null };
const done = (at: Date): TradeTimes => ({ status: "completed", soldAt: SOLD, confirmBy: confirmByOf(SOLD), completedAt: at, completedBy: "buyer", ratingClosesAt: ratingClosesOf(at) });

test("the windows: 7 days to confirm, 30 to rate, 24 hours to edit", () => {
  assert.deepEqual(TRADE_LIMITS, { confirmDays: 7, ratingDays: 30, editHours: 24, comment: 300, reopenDays: 30, stars: [1, 5] });
  assert.deepEqual(confirmByOf(SOLD), days(7));
  assert.deepEqual(ratingClosesOf(days(2)), days(32));
});

test("no rating before the trade is complete", () => {
  assert.equal(tradeAt(waiting, days(1)).status, "awaiting_buyer");
  assert.equal(ratingWindowOpen(waiting, days(1)), false, "sold, but the buyer hasn't confirmed");
  assert.equal(ratingWindowOpen(waiting, days(6.99)), false);
  for (const status of ["disputed", "cancelled"] as const) {
    assert.equal(ratingWindowOpen({ ...waiting, status }, days(1)), false, status);
    assert.equal(ratingWindowOpen({ ...waiting, status }, days(20)), false, `${status}: never by itself`);
  }
});

test("a trade the buyer never answered completes by itself after 7 days, with or without the job", () => {
  const at = tradeAt(waiting, days(7));
  assert.deepEqual(at, { status: "completed", completedAt: days(7), completedBy: "auto", ratingClosesAt: days(37) });
  assert.equal(ratingWindowOpen(waiting, days(7)), true);
  assert.equal(ratingWindowOpen(waiting, days(36.9)), true);
  assert.equal(ratingWindowOpen(waiting, days(37)), false, "30 days after it completed");
});

test("a confirmed trade is open to ratings for 30 days from the confirmation", () => {
  const t = done(days(2));
  assert.equal(ratingWindowOpen(t, days(2)), true);
  assert.equal(ratingWindowOpen(t, days(31.9)), true);
  assert.equal(ratingWindowOpen(t, days(32)), false);
  assert.deepEqual(tradeAt(t, days(40)), { status: "completed", completedAt: days(2), completedBy: "buyer", ratingClosesAt: days(32) });
});

test("blind: published when both rated or the window shut, never before", () => {
  const t = done(days(2));
  assert.equal(ratingsPublished(false, t, days(3)), false);
  assert.equal(ratingsPublished(true, t, days(3)), true);
  assert.equal(ratingsPublished(false, t, days(32)), true);
  assert.equal(ratingsPublished(false, waiting, days(37)), true, "the automatic completion's window, too");
  assert.equal(ratingsPublished(false, { ...waiting, status: "disputed" }, days(100)), false);
});

test("edit: for 24 hours, only while unpublished, never past the window", () => {
  const t = done(days(2));
  const made = days(3);
  assert.deepEqual(ratingEditableUntil({ createdAt: made, publishedAt: null }, t), hours(24, made));
  assert.equal(ratingEditable({ createdAt: made, publishedAt: null }, t, hours(23, made)), true);
  assert.equal(ratingEditable({ createdAt: made, publishedAt: null }, t, hours(24, made)), false);
  // The other side rated an hour later: both are published, and this one is frozen at once.
  assert.equal(ratingEditableUntil({ createdAt: made, publishedAt: hours(1, made) }, t), null);
  assert.equal(ratingEditable({ createdAt: made, publishedAt: hours(1, made) }, t, hours(2, made)), false, "no rewriting after seeing theirs");
  // Made in the window's last hours: editable only until it shuts.
  const late = hours(-2, days(32));
  assert.deepEqual(ratingEditableUntil({ createdAt: late, publishedAt: null }, t), days(32));
});

test("a buyer who disputed may take it back for 30 days from the sale", () => {
  assert.equal(disputeReopenable(SOLD, days(29)), true);
  assert.equal(disputeReopenable(SOLD, days(30)), false);
});

// ── A rating ────────────────────────────────────────────────────────────────

test("a rating: 1 to 5 whole stars, an optional comment of at most 300 characters", () => {
  assert.deepEqual(checkTradeRating({ stars: 5 }), { ok: true, value: { stars: 5, comment: null } });
  assert.deepEqual(checkTradeRating({ stars: 1, comment: "  Turned up   late.  " }), { ok: true, value: { stars: 1, comment: "Turned up late." } });
  assert.deepEqual(checkTradeRating({ stars: 4, comment: "   " }), { ok: true, value: { stars: 4, comment: null } });
  assert.deepEqual(checkTradeRating({ stars: 4, comment: null }), { ok: true, value: { stars: 4, comment: null } });
  for (const stars of [0, 6, 4.5, "5", null, undefined, NaN, -1]) assert.deepEqual(checkTradeRating({ stars }), { ok: false, code: "stars_invalid" }, String(stars));
  assert.equal(checkTradeRating({ stars: 5, comment: "a".repeat(300) }).ok, true);
  assert.deepEqual(checkTradeRating({ stars: 5, comment: "a".repeat(301) }), { ok: false, code: "too_long" });
  assert.deepEqual(checkTradeRating({ stars: 5, comment: 12 }), { ok: false, code: "not_allowed" });
  assert.deepEqual(checkTradeRating(null as never), { ok: false, code: "stars_invalid" });
});

test("a rating's comment obeys the listings' rules: no contact details, no banned words", () => {
  for (const comment of [
    "Great, call me on 021 555 0199 next time",
    "email me at mia@example.com",
    "see www.example.com for more",
    "add me on zalo",
    "@miatran on insta",
    "also sells a vape",
    "v a p e seller",
  ]) {
    assert.deepEqual(checkTradeRating({ stars: 5, comment }), { ok: false, code: "not_allowed" }, comment);
  }
  assert.equal(checkTradeRating({ stars: 2, comment: "Item was not as described, strings were broken." }).ok, true);
  assert.equal(checkTradeRating({ stars: 5, comment: "Giao dịch nhanh, vợt đẹp như mô tả." }).ok, true);
});

test("a rater is named by first name and initial", () => {
  assert.equal(shortName("Linh Tran"), "Linh T.");
  assert.equal(shortName("  mia   van der berg "), "mia B.");
  assert.equal(shortName("SmashKing"), "SmashKing");
  assert.equal(shortName("Đức ánh"), "Đức Á.");
  assert.equal(shortName("Mia 2"), "Mia");
  assert.equal(shortName(""), "");
});

test("a summary: count, average to one decimal, distribution", () => {
  assert.deepEqual(summariseStars([0, 0, 0, 0, 0]), { count: 0, average: null, distribution: [0, 0, 0, 0, 0] });
  assert.deepEqual(summariseStars([1, 0, 0, 1, 4]), { count: 6, average: 4.2, distribution: [1, 0, 0, 1, 4] });
  assert.deepEqual(summariseStars([0, 0, 0, 0, 3]).average, 5);
  assert.deepEqual(summariseStars([]).count, 0);
  const both = memberRatings([0, 0, 0, 0, 2], [1, 0, 0, 0, 0]);
  assert.equal(both.asSeller.average, 5);
  assert.equal(both.asBuyer.average, 1);
  assert.deepEqual(both.overall, { count: 3, average: 3.7, distribution: [1, 0, 0, 0, 2] });
});
