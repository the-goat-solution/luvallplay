// The Marketplace's pure parts (src/screens/market/logic.ts), its addresses
// (src/lib/nav.ts, src/lib/market-search.ts) and its words.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { format } from "@luvallplay/i18n/format";
import { market, MARKET_RULE_COUNT, type MarketKey } from "@luvallplay/i18n/market";
import { CATEGORIES, CONDITIONS, MARKET_RULES_VERSION, contactMailto, parsePrice } from "@luvallplay/core/marketplace";
import { REPORT_REASONS } from "@luvallplay/core/social";
import { isHomePath, titleKeyForPath } from "../src/lib/nav.ts";
import {
  buyerAction,
  draftFromListing,
  draftKey,
  editChangesTerms,
  editPatch,
  localDay,
  movePhoto,
  priceInput,
  safePhoto,
  type Listing,
  draftIsEmpty,
  EMPTY_DRAFT,
  errorKey,
  marketNext,
  marketSearch,
  marketState,
  noticeText,
  priceText,
  readDraft,
  readSearch,
  searchHasWords,
  searchHighlights,
  SEARCH_DEBOUNCE_MS,
  sportName,
  statusClass,
  usablePhotoIds,
  type FormPhoto,
  type MarketMe,
  MARKET_REPORT_REASONS,
} from "../src/screens/market/logic.ts";

const t = (key: MarketKey, vars?: Record<string, string | number>) => format(market.en[key], vars, "en");
const me = (patch: Partial<MarketMe> = {}): MarketMe =>
  ({ access: "on", member: { publicId: "abc", displayName: "Rae", joinedAt: "" }, rulesVersion: "2026-12", rulesCurrent: true, clubs: [], limits: {}, categories: [], conditions: [], ...patch }) as MarketMe;

describe("market.me as a screen's state", () => {
  test("off on 404 module_off, an error otherwise, suspended, join, agree again, on", () => {
    assert.equal(marketState(undefined, { status: 404 }), "off");
    assert.equal(marketState(undefined, { status: 500 }), "error");
    assert.equal(marketState(undefined, null), "loading");
    assert.equal(marketState(me({ access: "suspended", member: null }), null), "suspended");
    assert.equal(marketState(me({ member: null, rulesCurrent: false }), null), "join");
    assert.equal(marketState(me({ rulesCurrent: false }), null), "rules");
    assert.equal(marketState(me(), null), "on");
  });
});

describe("the one primary action of a listing", () => {
  const base = { mine: false, reserved: false, commitment: null };
  test("I want to buy → Waiting for the seller → Contact seller", () => {
    assert.deepEqual(buyerAction(base), { kind: "want" });
    assert.deepEqual(buyerAction({ ...base, commitment: { id: 7, state: "requested", termsVersion: 1 } }), { kind: "waiting", commitmentId: 7 });
    assert.deepEqual(buyerAction({ ...base, reserved: true, commitment: { id: 7, state: "confirmed", termsVersion: 1 } }), { kind: "contact", commitmentId: 7 }, "an accepted buyer may still take it back");
  });
  test("someone else's accepted buyer: reserved; a request that ended stays ended (once per listing, ever); the seller's own", () => {
    assert.deepEqual(buyerAction({ ...base, reserved: true }), { kind: "reserved" });
    for (const state of ["declined", "withdrawn", "released"] as const) assert.deepEqual(buyerAction({ ...base, commitment: { id: 1, state, termsVersion: 1 } }), { kind: "ended", state });
    assert.deepEqual(buyerAction({ ...base, mine: true }), { kind: "own" });
  });
});

describe("addresses", () => {
  test("/market is Home's, titled Marketplace", () => {
    for (const p of ["/market", "/market/new", "/market/12", "/market/mine"]) {
      assert.equal(isHomePath(p), true, p);
      assert.equal(titleKeyForPath(p), "nav_market", p);
    }
    assert.equal(isHomePath("/marketing"), false);
  });
  test("browse's filters are checked; joining goes on only to a Marketplace page", () => {
    assert.deepEqual(marketSearch({ sport: "badminton", category: "racquets", q: "  astrox  ", extra: "x" }), { sport: "badminton", category: "racquets", q: "astrox" });
    assert.deepEqual(marketSearch({ sport: "<script>", category: 3, q: "   " }), {});
    assert.deepEqual(marketNext({ next: "/market/42" }), { next: "/market/42" });
    assert.deepEqual(marketNext({ next: "/market/new" }), { next: "/market/new" });
    for (const next of ["https://evil.example", "//evil.example", "/profile", "/market/42/../../x", "/market/0"]) assert.deepEqual(marketNext({ next }), {}, next);
  });
  test("a search of only short words finds nothing (the server leaves them out), so the screen says so", () => {
    assert.equal(searchHasWords("áo"), false);
    assert.equal(searchHasWords("size 42"), true);
    assert.equal(searchHasWords(undefined), false);
    // A price alone is a search too (Marketplace v2: one field for name, town and price).
    for (const q of ["50", "$50", "50-100", "under 100", "<100"]) assert.equal(searchHasWords(q), true, q);
  });
  test("the one search field: read on the device as the server reads it; the seller filter is a Marketplace id only", () => {
    assert.deepEqual(marketSearch({ q: "yonex", seller: "Ab3dEf6hIj9k" }), { q: "yonex", seller: "Ab3dEf6hIj9k" });
    for (const seller of ["short", "Ab3dEf6hIj9k1", "../../etc/pwd", 12, "Ab3dEf6hIj9!"]) assert.deepEqual(marketSearch({ seller }), {}, String(seller));
    assert.equal(marketSearch({ q: "x".repeat(300) }).q?.length, 100);
    assert.equal(readSearch(undefined), null);
    assert.equal(readSearch("   "), null);
    const read = readSearch("Vợt Yonex Đà Nẵng under 100");
    assert.deepEqual([read?.words, read?.price?.max, read?.price?.min, read?.nothing], [["vot", "yonex", "da", "nang"].filter((w) => w.length >= 3), 100, null, false]);
    assert.deepEqual(readSearch("50-100")?.price, { min: 50, max: 100, exact: false });
    // Marking what matched: accents and case don't matter; nothing searched, nothing marked.
    assert.deepEqual(searchHighlights("Vợt YONEX Astrox", { words: ["yonex"] }), [[4, 9]]);
    assert.deepEqual(searchHighlights("Vợt YONEX Astrox", { words: ["vot"] }), [[0, 3]]);
    assert.deepEqual(searchHighlights("Astrox", null), []);
    assert.deepEqual(searchHighlights("Astrox", { words: [] }), []);
    assert.ok(SEARCH_DEBOUNCE_MS >= 200 && SEARCH_DEBOUNCE_MS <= 500);
  });
});

describe("words", () => {
  test("prices, sports, statuses, notices", () => {
    assert.equal(priceText(0, "NZD", t), "Free");
    assert.equal(priceText(15000, "NZD", t), "$150");
    assert.equal(sportName("badminton", "vi"), "Cầu lông");
    assert.equal(sportName("padel_tennis", "en"), "Padel tennis");
    assert.equal(statusClass("committed"), "status status-ending");
    assert.equal(statusClass("removed"), "status status-past_due");
    assert.equal(noticeText({ kind: "wants_to_buy", title: "Court shoes" }, t), "Someone wants to buy Court shoes");
    assert.equal(noticeText({ kind: "answered", title: null }, t), "Your question about a listing has an answer");
  });
  test("refusals have words; too_many_active is the seller's own cap; anything else is the general line", () => {
    assert.equal(errorKey("too_many_active"), "err_too_many_active_mine");
    assert.equal(errorKey("already"), "err_already");
    assert.equal(errorKey("not_allowed"), "err_not_allowed");
    assert.equal(errorKey("whatever"), "err_generic");
    assert.equal(errorKey(undefined), "err_generic");
    for (const lang of ["en", "vi"] as const) for (const k of ["err_already", "err_not_active", "err_consent_required", "err_too_many_open", "err_terms_changed"] as const) assert.ok(market[lang][k], `${lang}.${k}`);
  });
  test("the listing form and the commit screen say what the plan says, in both languages", () => {
    assert.equal(market.en.form_rules, "No phone numbers, emails or links. Buyers ask questions here.");
    assert.equal(market.en.commit_email, "If the seller accepts, they'll get your email address, and you'll get theirs.");
    assert.equal(market.en.unverified, "Luvallplay doesn't check sellers or items. Meet in a public place and check the item before you pay.");
    for (const k of ["form_rules", "commit_email", "unverified", "club_badge"] as const) assert.ok(market.vi[k] && market.vi[k] !== market.en[k], k);
  });
  test("every category and condition has words; the rules in both languages; no emoji anywhere", () => {
    for (const lang of ["en", "vi"] as const) {
      for (const c of CATEGORIES) assert.ok(market[lang][`category_${c}` as MarketKey], `${lang} ${c}`);
      for (const c of CONDITIONS) assert.ok(market[lang][`condition_${c}` as MarketKey], `${lang} ${c}`);
      for (let i = 1; i <= MARKET_RULE_COUNT; i++) {
        assert.ok(market[lang][`rule_${i}` as MarketKey], `rule_${i} ${lang}`);
        assert.ok(market[lang][`rule_${i}_title` as MarketKey], `rule_${i}_title ${lang}`);
      }
      for (const [k, v] of Object.entries(market[lang])) assert.doesNotMatch(v, /\p{Extended_Pictographic}/u, `${lang}.${k}`);
    }
    assert.equal(MARKET_RULES_VERSION, "2026-12-10");
  });
  test("report reasons are ones the server takes, a banned item first", () => {
    assert.equal(MARKET_REPORT_REASONS[0], "prohibited_item");
    for (const r of MARKET_REPORT_REASONS) assert.ok((REPORT_REASONS as readonly string[]).includes(r), r);
  });
});

describe("the form", () => {
  const photo = (state: FormPhoto["state"], id: number | null, key = String(id)): FormPhoto => ({ key, preview: `https://x.public.blob.vercel-storage.com/${key}.webp`, state, id });
  test("only photos that uploaded go with the listing, in the order shown (the first is the cover)", () => {
    assert.deepEqual(usablePhotoIds([photo("needs_review", 3), photo("uploading", null, "u"), photo("approved", 1), photo("rejected", 9), photo("failed", null, "f")]), [3, 1]);
  });
  test("the draft survives a restart; anything malformed is the empty form; a photo still uploading is dropped", () => {
    const kept = { ...EMPTY_DRAFT, clubId: 1, title: "Yonex Astrox 88D", price: "150", photos: [photo("approved", 4), photo("uploading", null, "u")] };
    const back = readDraft(JSON.stringify(kept));
    assert.deepEqual([back.title, back.price, back.clubId, back.photos.map((p) => p.id)], ["Yonex Astrox 88D", "150", 1, [4]]);
    assert.deepEqual(readDraft("{not json"), EMPTY_DRAFT);
    assert.deepEqual(readDraft(null), EMPTY_DRAFT);
    assert.deepEqual(readDraft(JSON.stringify({ title: 5, photos: "x" })).photos, []);
    assert.equal(draftIsEmpty(EMPTY_DRAFT), true);
    assert.equal(draftIsEmpty(back), false);
  });
  test("a price typed either way reads the same (the club's country pack)", () => {
    assert.equal(parsePrice("1.234,50", "NZD", "en"), 123450);
    assert.equal(parsePrice("$1,234.50", "NZD", "en"), 123450);
    assert.equal(parsePrice("1.500.000 ₫", "VND", "vi"), 1500000);
  });
  test("the contact link can't be added to by a title", () => {
    const link = contactMailto("sam@example.com", "About your listing: Racquet&cc=x@evil.example?body=hi\r\nBcc: y");
    assert.ok(link.startsWith("mailto:sam@example.com?subject="));
    assert.equal(link.split("?").length, 2);
    assert.ok(!/[&\r\n]/.test(link.slice("mailto:".length)));
  });
});

describe("editing a listing (Task 7a follow-ups)", () => {
  const listing = {
    id: 9, title: "Astrox 88D", description: "Restrung.", priceMinor: 12050, currency: "NZD", category: "racquets", condition: "good", sport: "badminton", city: "Wellington",
    photos: [
      { id: 31, position: 1, url: "https://x.public.blob.vercel-storage.com/a.jpg", state: "approved" },
      { id: 32, position: 2, url: "javascript:alert(1)", state: "waiting" },
      { id: 33, position: 3, url: null, state: "gone" },
    ],
    own: { status: "active", renewals: 0, hidden: false, photoCheck: "waiting", clubId: 1 },
  } as unknown as Listing;

  test("the form starts from the listing: the price as typed, photos with their ids (none that can't be kept), only https previews", () => {
    const d = draftFromListing(listing, "en");
    assert.equal(d.price, "120.50");
    assert.equal(parsePrice(d.price, "NZD", "en"), 12050);
    assert.equal(parsePrice(draftFromListing(listing, "vi").price, "NZD", "vi"), 12050);
    assert.equal(priceInput(5000, "NZD", "en"), "50");
    assert.equal(priceInput(250000, "VND", "vi"), "250000");
    assert.deepEqual(d.photos.map((p) => [p.id, p.state, p.preview]), [[31, "approved", "https://x.public.blob.vercel-storage.com/a.jpg"], [32, "needs_review", ""]]);
    assert.equal(d.clubId, 1);
  });

  test("only what changed is sent; new terms for the title, words, price, condition or photos (their order too), not for the town or category", () => {
    const same = { title: "Astrox 88D", description: "Restrung.", priceMinor: 12050, category: "racquets", condition: "good", sport: "badminton", city: "Wellington", photoIds: [31, 32, 33], deliveryOptions: ["pickup", "meetup"] as ("delivery" | "pickup" | "meetup")[] };
    assert.deepEqual(editPatch(listing, same), {});
    assert.deepEqual(editPatch(listing, { ...same, city: "Lower Hutt", category: "other" }), { city: "Lower Hutt", category: "other" });
    assert.equal(editChangesTerms(editPatch(listing, { ...same, city: null })), false);
    assert.deepEqual(editPatch(listing, { ...same, photoIds: [32, 31, 33] }), { photoIds: [32, 31, 33] });
    assert.equal(editChangesTerms({ photoIds: [32, 31] }), true);
    assert.equal(editChangesTerms({ priceMinor: 1 }), true);
  });

  test("photos move one place at a time; the ends stay put", () => {
    assert.deepEqual(movePhoto(["a", "b", "c"], 2, 1), ["a", "c", "b"]);
    assert.deepEqual(movePhoto(["a", "b", "c"], 0, -1), ["a", "b", "c"]);
    assert.deepEqual(movePhoto(["a", "b", "c"], 0, 1), ["b", "a", "c"]);
  });

  test("a draft is kept by account; a saved preview that isn't https is dropped", () => {
    assert.equal(draftKey(12), "market.draft.12");
    const d = readDraft(JSON.stringify({ title: "x", photos: [{ key: "k", preview: "javascript:alert(1)", state: "approved", id: 3 }] }));
    assert.deepEqual(d.photos, [{ key: "k", id: 3, state: "approved", preview: "" }]);
    assert.equal(safePhoto("http://x.test/a.jpg"), null);
  });

  test("an expiry is shown on this device's day, not the UTC one", () => {
    const iso = "2026-12-31T23:30:00.000Z";
    const d = new Date(iso);
    assert.equal(localDay(iso), `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);
  });
});

