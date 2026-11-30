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
  draftIsEmpty,
  EMPTY_DRAFT,
  errorKey,
  marketNext,
  marketSearch,
  marketState,
  noticeText,
  priceText,
  readDraft,
  searchHasWords,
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
    assert.deepEqual(buyerAction({ ...base, reserved: true, commitment: { id: 7, state: "confirmed", termsVersion: 1 } }), { kind: "contact" });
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
    assert.equal(MARKET_RULES_VERSION, "2026-12");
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
