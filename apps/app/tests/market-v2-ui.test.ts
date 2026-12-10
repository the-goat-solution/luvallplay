// Marketplace v2's screens (docs/design/marketplace-v2-ui): the pure parts behind them
// (src/screens/market/logic.ts): delivery options on the form and what an edit of them does to waiting
// buyers, a searched price said back in words, ratings as stars and words, and what a trade asks of
// the person reading it (nobody rates before the trade is complete; a rating is blind until both rated).
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { market, type MarketKey } from "@luvallplay/i18n/market";
import { format } from "@luvallplay/i18n/format";
import { zhNsC } from "../../../packages/i18n/src/zh-ns-c.ts";
import { NOTICE_TYPES } from "@luvallplay/core/notices";
import { REPORT_REASONS } from "@luvallplay/core/social";
import { readFileSync } from "node:fs";
import {
  averageText,
  DELIVERY_DEFAULT,
  deliveryList,
  deliveryRemoved,
  draftFromListing,
  draftIsEmpty,
  editChangesTerms,
  editPatch,
  EMPTY_DRAFT,
  errorKey,
  movePhoto,
  ratingCountText,
  ratingEditable,
  RATING_REPORT_REASONS,
  readDraft,
  searchPriceText,
  starFill,
  toggleDelivery,
  tradeNeedsMe,
  tradeStep,
  type Listing,
} from "../src/screens/market/logic.ts";

const t = (key: MarketKey, vars?: Record<string, string | number>) => format(market.en[key], vars, "en");

describe("delivery options", () => {
  test("a tidy list: only the three, once each, in the shown order", () => {
    assert.deepEqual(deliveryList(["meetup", "delivery", "meetup", "drone"]), ["delivery", "meetup"]);
    assert.deepEqual(deliveryList(null), []);
  });

  test("ticking and unticking keeps the order; the last one can be unticked (the form then says at least one)", () => {
    assert.deepEqual(toggleDelivery(["pickup"], "delivery", true), ["delivery", "pickup"]);
    assert.deepEqual(toggleDelivery(["delivery", "pickup"], "pickup", false), ["delivery"]);
    assert.deepEqual(toggleDelivery(["delivery"], "delivery", false), []);
  });

  test("a new form starts with pick-up and meet-up (what a listing meant before), and that alone is not a draft", () => {
    assert.deepEqual(EMPTY_DRAFT.delivery, ["pickup", "meetup"]);
    assert.equal(draftIsEmpty(EMPTY_DRAFT), true);
    assert.equal(draftIsEmpty({ ...EMPTY_DRAFT, delivery: ["delivery"] }), true);
  });

  test("a draft kept before the choice existed reads as pick-up and meet-up; a kept choice is kept, tidied", () => {
    assert.deepEqual(readDraft(JSON.stringify({ title: "Racquet" })).delivery, [...DELIVERY_DEFAULT]);
    assert.deepEqual(readDraft(JSON.stringify({ title: "Racquet", delivery: ["meetup", "delivery", "x"] })).delivery, ["delivery", "meetup"]);
    assert.deepEqual(readDraft(JSON.stringify({ title: "Racquet", delivery: [] })).delivery, []);
  });

  const listing = {
    id: 9, title: "Astrox 88D", description: "Restrung.", priceMinor: 12050, currency: "NZD", category: "racquets", condition: "good", sport: "badminton", city: "Wellington",
    photos: [{ id: 31, position: 1, url: "https://x.public.blob.vercel-storage.com/a.jpg", state: "approved" }],
    deliveryOptions: ["delivery", "pickup"],
    own: { status: "active", renewals: 0, hidden: false, photoCheck: "ok", clubId: 1 },
  } as unknown as Listing;
  const same = { title: "Astrox 88D", description: "Restrung.", priceMinor: 12050, category: "racquets", condition: "good", sport: "badminton", city: "Wellington", photoIds: [31], deliveryOptions: ["delivery", "pickup"] as ("delivery" | "pickup" | "meetup")[] };

  test("editing starts from the listing's options; one without any (an older server) from pick-up and meet-up", () => {
    assert.deepEqual(draftFromListing(listing, "en").delivery, ["delivery", "pickup"]);
    assert.deepEqual(draftFromListing({ ...listing, deliveryOptions: undefined } as unknown as Listing, "en").delivery, ["pickup", "meetup"]);
  });

  test("the options are sent only when they changed, whatever order they were ticked in", () => {
    assert.deepEqual(editPatch(listing, same), {});
    assert.deepEqual(editPatch(listing, { ...same, deliveryOptions: ["pickup", "delivery"] }), {});
    assert.deepEqual(editPatch(listing, { ...same, deliveryOptions: ["delivery", "pickup", "meetup"] }), { deliveryOptions: ["delivery", "pickup", "meetup"] });
  });

  test("taking an option away makes new terms (waiting buyers commit again); adding one doesn't", () => {
    assert.deepEqual(deliveryRemoved(["delivery", "pickup"], ["pickup", "meetup"]), ["delivery"]);
    assert.deepEqual(deliveryRemoved(["delivery", "pickup"], ["delivery", "pickup", "meetup"]), []);
    assert.deepEqual(deliveryRemoved(undefined, ["meetup"]), ["pickup"]);
    assert.equal(editChangesTerms(editPatch(listing, { ...same, deliveryOptions: ["delivery", "pickup", "meetup"] }), listing.deliveryOptions), false);
    assert.equal(editChangesTerms(editPatch(listing, { ...same, deliveryOptions: ["pickup"] }), listing.deliveryOptions), true);
    assert.equal(editChangesTerms(editPatch(listing, { ...same, deliveryOptions: ["pickup", "meetup"] }), listing.deliveryOptions), true);
  });

  test("a refusal about them has its own words", () => {
    assert.equal(errorKey("delivery_required"), "err_delivery_required");
    assert.equal(errorKey("delivery_invalid"), "err_delivery_invalid");
  });
});

describe("photos", () => {
  test("any photo becomes the cover in one move; the rest keep their order", () => {
    assert.deepEqual(movePhoto(["a", "b", "c", "d"], 2, 0), ["c", "a", "b", "d"]);
    assert.deepEqual(movePhoto(["a", "b"], 0, 0), ["a", "b"]);
  });
});

describe("the one search field, said back", () => {
  test("a price asked for is put in words; no price, nothing", () => {
    assert.equal(searchPriceText(null, t), null);
    assert.equal(searchPriceText({ min: null, max: null }, t), null);
    assert.equal(searchPriceText({ min: null, max: 100 }, t), "100 or less");
    assert.equal(searchPriceText({ min: 100, max: null }, t), "100 or more");
    assert.equal(searchPriceText({ min: 50, max: 100 }, t), "50 to 100");
    assert.equal(searchPriceText({ min: 50, max: 50 }, t), "Price: 50");
    assert.equal(searchPriceText({ min: null, max: 1500000 }, t), "1 500 000 or less");
  });
});

describe("ratings as stars and words", () => {
  test("an average is one decimal, with the language's mark; none is null, never 0", () => {
    assert.equal(averageText(4.75, "en"), "4.8");
    assert.equal(averageText(5, "en"), "5.0");
    assert.equal(averageText(4.5, "vi"), "4,5");
    assert.equal(averageText(null, "en"), null);
    assert.equal(averageText(undefined, "vi"), null);
  });

  test("five stars are filled to the nearest half", () => {
    assert.deepEqual(starFill(5), [1, 1, 1, 1, 1]);
    assert.deepEqual(starFill(4.3), [1, 1, 1, 1, 0.5]);
    assert.deepEqual(starFill(4.2), [1, 1, 1, 1, 0]);
    assert.deepEqual(starFill(2.5), [1, 1, 0.5, 0, 0]);
    assert.deepEqual(starFill(null), [0, 0, 0, 0, 0]);
    assert.deepEqual(starFill(9), [1, 1, 1, 1, 1]);
  });

  test("a count is singular for one", () => {
    assert.equal(ratingCountText(1, t), "1 rating");
    assert.equal(ratingCountText(12, t), "12 ratings");
  });

  test("a rating's report reasons are ones the server knows", () => {
    for (const r of RATING_REPORT_REASONS) assert.ok((REPORT_REASONS as readonly string[]).includes(r), r);
  });
});

describe("what a trade asks of the person reading it", () => {
  const base = { status: "awaiting_buyer", role: "buyer", canConfirm: true, canRate: false, myRating: null, theirRating: null } as const;

  test("just sold: the buyer is asked whether they got it; the seller waits; nobody rates", () => {
    assert.equal(tradeStep(base), "confirm");
    assert.equal(tradeStep({ ...base, role: "seller", canConfirm: false }), "awaiting");
    assert.equal(tradeNeedsMe(base), true);
    assert.equal(tradeNeedsMe({ ...base, role: "seller", canConfirm: false }), false);
  });

  test("disputed or cancelled: no rating, whatever else is said", () => {
    assert.equal(tradeStep({ ...base, status: "disputed" }), "disputed");
    assert.equal(tradeStep({ ...base, status: "cancelled", canConfirm: false }), "cancelled");
    assert.equal(tradeNeedsMe({ ...base, status: "disputed" }), false);
  });

  test("complete: rate while the server allows it, and only then", () => {
    assert.equal(tradeStep({ ...base, status: "completed", canConfirm: false, canRate: true }), "rate");
    assert.equal(tradeNeedsMe({ ...base, status: "completed", canConfirm: false, canRate: true }), true);
    assert.equal(tradeStep({ ...base, status: "completed", canConfirm: false, canRate: false }), "closed");
  });

  test("rated by one side: blind until the other rates or the window closes", () => {
    assert.equal(tradeStep({ ...base, status: "completed", canConfirm: false, myRating: { published: false } }), "rated");
    assert.equal(tradeStep({ ...base, status: "completed", canConfirm: false, myRating: { published: true } }), "done");
    assert.equal(tradeStep({ ...base, status: "completed", canConfirm: false, myRating: { published: true }, theirRating: { id: 1 } }), "done");
    // The window closed on a rating the reader never answered: theirs is public, nothing left to do.
    assert.equal(tradeStep({ ...base, status: "completed", canConfirm: false, theirRating: { id: 1 } }), "done");
  });

  test("a rating can be changed only until the time the server gives, and never once published", () => {
    const now = Date.parse("2026-12-10T00:00:00Z");
    assert.equal(ratingEditable({ editableUntil: "2026-12-10T05:00:00Z", published: false }, now), true);
    assert.equal(ratingEditable({ editableUntil: "2026-12-09T23:00:00Z", published: false }, now), false);
    assert.equal(ratingEditable({ editableUntil: "2026-12-10T05:00:00Z", published: true }, now), false);
    assert.equal(ratingEditable({ editableUntil: null, published: false }, now), false);
    assert.equal(ratingEditable(null, now), false);
  });

  test("a refusal to rate has its own words", () => {
    for (const code of ["stars_invalid", "already_rated", "not_open", "not_editable"]) assert.equal(errorKey(code), `err_${code}`);
  });
});

describe("the words", () => {
  const added = (Object.keys(market.en) as MarketKey[]).filter((k) => /^(search_|trade_|rate_|ratings_|rating_said|seller_|bought_|photo_open|photo_show|photos_n|photos_none|photos_all|delivery_said|delivery_\w+_hint|form_delivery|form_photo_make|form_photos_(n|uploading|left)|act_sold_confirm_|done_sold_buyer|unverified_delivery|err_rating)/.test(k));

  test("the blind rule is said in plain words, with the days", () => {
    assert.equal(t("ratings_blind_days", { n: 30 }), "Ratings show once both of you have rated, or after 30 days.");
    assert.match(format(market.vi.ratings_blind_days, { n: 30 }, "vi"), /30 ngày/);
  });

  test("every new string is in Vietnamese and Chinese too, with the same placeholders", () => {
    assert.ok(added.length > 100, String(added.length));
    const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
    const zh = zhNsC.market as Record<string, string | undefined>;
    for (const k of added) {
      assert.ok(market.vi[k], `vi ${k}`);
      assert.notEqual(market.vi[k], market.en[k], `vi ${k} is English`);
      assert.equal(vars(market.vi[k]), vars(market.en[k]), `vi ${k}`);
      assert.ok(zh[k], `zh ${k}`);
      assert.equal(vars(zh[k] as string), vars(market.en[k]), `zh ${k}`);
    }
  });

  test("no dashes used as punctuation in the new words", () => {
    for (const k of added) assert.doesNotMatch(market.en[k] + market.vi[k], /[–—]/, k);
  });
});

describe("the four trade notices in the inbox", () => {
  const icons = readFileSync(new URL("../src/components/Icon.tsx", import.meta.url), "utf8");
  test("each has an icon the app can draw and a tone", () => {
    for (const type of ["tradeConfirm", "tradeRate", "tradeRated", "tradeDisputed"] as const) {
      const look = NOTICE_TYPES[type];
      assert.ok(look, type);
      assert.equal(look.kind, "social");
      assert.match(icons, new RegExp(`\\n  ${look.icon}: \\[`), `${type}: ${look.icon}`);
    }
  });
});
