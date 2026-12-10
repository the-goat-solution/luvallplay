// The Marketplace's pure parts: what market.me means for a screen, the one
// primary action a listing shows a buyer, browse's filters in the address,
// a price in words, the form's draft and its photos. No React, no API:
// tested on their own (tests/market.test.ts).
import type { ResponseOf } from "@luvallplay/api/contract";
import { market, type MarketKey } from "@luvallplay/i18n/market";
import { cleanText } from "@luvallplay/core/social";
import { MARKET_LIMITS } from "@luvallplay/core/marketplace";
import { readSearch } from "../../lib/market-search.ts";
import { CURRENCY_EXPONENT, type Currency } from "@luvallplay/core/money";
import { money } from "../../lib/format.ts";
import type { ReportReason } from "../social/logic.ts";

export type MarketMe = ResponseOf<"market.me">;
export type BrowsePage = ResponseOf<"market.browse">;
export type Card = BrowsePage["listings"][number];
export type Listing = ResponseOf<"market.listing">["listing"];
export type MineListing = ResponseOf<"market.mine">["listings"][number];
export type Question = ResponseOf<"market.questions">["questions"][number];
export type Notice = ResponseOf<"market.notices">["notices"][number];
// Marketplace v2 (docs/design/marketplace-v2-backend/API.md).
/** What the server read the search text as; null when nothing was searched. */
export type SearchEcho = BrowsePage["search"];
/** The seller on a card and on a listing: Marketplace id, name, rating in short. Null for a club's listing. */
export type Seller = NonNullable<Card["seller"]>;
export type DeliveryOption = NonNullable<Card["deliveryOptions"]>[number];
/** A sale between two members, as one of them reads it (role, status, what they may do, the two ratings). */
export type Trade = ResponseOf<"market.trade">["trade"];
export type TradeRating = NonNullable<Trade["myRating"]>;
/** Another member's public Marketplace profile: their ratings as seller and as buyer, and their listings for sale. */
export type MemberProfile = ResponseOf<"market.member">;
export type MemberRatings = MemberProfile["ratings"];
export type PublicRating = ResponseOf<"market.memberRatings">["ratings"][number];
/** "My profile": the person's own listings in groups, their ratings and counts. */
export type MyProfile = ResponseOf<"market.profile">;
export type MarketT = (key: MarketKey, vars?: Record<string, string | number>) => string;

/**
 * What a screen shows: "off" (no access: nothing of the Marketplace
 * anywhere; a deep link goes Home), "loading", "error", "suspended", "join"
 * (not a member), "rules" (joined under older rules: agree again), "on".
 */
export type MarketState = "loading" | "off" | "error" | "suspended" | "join" | "rules" | "on";

export function marketState(me: MarketMe | undefined, error: unknown): MarketState {
  if (me) {
    if (me.access === "suspended") return "suspended";
    if (!me.member) return "join";
    return me.rulesCurrent ? "on" : "rules";
  }
  if (!error) return "loading";
  return (error as { status?: number }).status === 404 ? "off" : "error";
}

/** A sport's name in the person's language ("badminton" → "Badminton", "Cầu lông"); one without words, capitalised. */
export function sportName(sport: string, lang: "en" | "vi"): string {
  const said = (market[lang] as Record<string, string | undefined>)[`sport_${sport.replace(/-/g, "_")}`];
  if (said) return said;
  const s = sport.replace(/[_-]+/g, " ");
  return s.charAt(0).toLocaleUpperCase(lang) + s.slice(1);
}

/** The app's status pill for a listing's state: green for sale or sold, amber while a buyer is accepted, red once it ended. */
export function statusClass(status: string): string {
  return status === "committed" ? "status status-ending" : status === "expired" || status === "removed" ? "status status-past_due" : "status";
}

/** A price as shown: "Free" for 0, else the amount in the listing's currency. */
export function priceText(priceMinor: number, currency: string, t: MarketT): string {
  return priceMinor === 0 ? t("free") : money(priceMinor, currency);
}

/**
 * The one thing a listing offers the person looking at it (the plan's
 * "I want to buy" → "Waiting for the seller" → "Contact seller"), from the
 * listing as the server answered it for them.
 */
export type BuyerAction =
  | { kind: "own" }
  | { kind: "want" }
  | { kind: "waiting"; commitmentId: number }
  | { kind: "contact"; commitmentId: number }
  | { kind: "reserved" }
  | { kind: "ended"; state: "declined" | "withdrawn" | "released" };

export function buyerAction(l: Pick<Listing, "mine" | "reserved" | "commitment"> & { own?: Listing["own"] }): BuyerAction {
  if (l.mine) return { kind: "own" };
  const c = l.commitment;
  // Accepted: contact the seller, or take it back (a confirmed buyer may withdraw; the listing is for sale again).
  if (c?.state === "confirmed") return { kind: "contact", commitmentId: c.id };
  if (c?.state === "requested") return { kind: "waiting", commitmentId: c.id };
  if (c) return { kind: "ended", state: c.state };
  // A listing anyone else may open but nobody new can commit to: a buyer is confirmed (or it sold).
  if (l.reserved) return { kind: "reserved" };
  return { kind: "want" };
}

export { marketNext, marketSearch, readSearch, searchHighlights, SEARCH_DEBOUNCE_MS, type MarketSearch } from "../../lib/market-search.ts";

/**
 * Whether a search can find anything at all, read as the server reads it: a
 * word of three letters or more, or a price ("50", "under 100"). Only short
 * words ("áo") find nothing, and the screen says so.
 */
export function searchHasWords(q: string | undefined): boolean {
  const read = readSearch(q);
  return !!read && !read.nothing;
}

/** Characters as the server counts them (core's cleanText: spaces tidied, code points). */
export function textLength(text: string): number {
  const r = cleanText(text, Number.MAX_SAFE_INTEGER);
  return r.ok ? [...r.text].length : 0;
}

/** A refusal's code as the screen's words; anything unknown is the general line. */
const ERROR_KEYS = new Set([
  "title_required", "title_too_long", "description_too_long", "price_invalid", "category_invalid", "condition_invalid", "sport_invalid",
  "photos_required", "too_many_photos", "banned_item", "not_allowed", "city_invalid", "photo_not_found", "invalid", "not_found", "committed",
  "renewals_used", "taken", "terms_changed", "rate_limited", "not_member", "suspended", "already", "not_active", "too_many_open",
  "consent_required", "own_listing", "required", "too_long", "already_answered", "adult_required", "name_required", "name_too_long",
  "rules_outdated", "club_listing", "delivery_required", "delivery_invalid", "stars_invalid", "already_rated", "not_open", "not_editable",
]);

export function errorKey(code: string | undefined): MarketKey {
  if (code === "too_many_active") return "err_too_many_active_mine";
  return code && ERROR_KEYS.has(code) ? (`err_${code}` as MarketKey) : "err_generic";
}

/** What can be wrong with a listing: a banned item and a scam come first (the queue puts both first, due in 12 hours). */
export const MARKET_REPORT_REASONS: readonly ReportReason[] = ["prohibited_item", "scam", "spam", "harassment", "hate", "sexual", "violence", "child_safety", "other"];

/** A notice in words, with the listing's title when it may be shown. */
export function noticeText(n: Pick<Notice, "kind" | "title">, t: MarketT): string {
  const title = n.title ?? t("notice_untitled");
  switch (n.kind) {
    case "wants_to_buy":
      return t("notice_wants_to_buy", { title });
    case "confirmed":
      return t("notice_confirmed", { title });
    case "answered":
      return t("notice_answered", { title });
    case "terms_changed":
      return t("notice_terms_changed", { title });
    default:
      return title;
  }
}

/** A photo address only when it is https (the store's are): anything else shows the placeholder. */
export function safePhoto(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

/** A date and time from the API as the day it is on this device ("2026-12-31"), for dayLabel: not the UTC day. */
export function localDay(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** A price in minor units as the form's field shows it, so parsePrice reads it back the same ("120", "120.50"; "120,50" in Vietnamese). */
export function priceInput(priceMinor: number, currency: string, lang: "en" | "vi"): string {
  const exp = CURRENCY_EXPONENT[currency as Currency] ?? 2;
  const unit = 10 ** exp;
  const whole = Math.trunc(priceMinor / unit);
  const fraction = priceMinor % unit;
  return fraction === 0 ? String(whole) : `${whole}${lang === "vi" ? "," : "."}${String(fraction).padStart(exp, "0")}`;
}

/** A photo on the form: being prepared and uploaded, waiting for the check, ready, or refused. */
export type FormPhoto = { key: string; preview: string; state: "uploading" | "approved" | "needs_review" | "failed" | "rejected"; id: number | null };

/** The photo ids the listing is sent with: those that uploaded, in the order shown (the first is the cover). */
export function usablePhotoIds(photos: readonly FormPhoto[]): number[] {
  return photos.flatMap((p) => (p.id !== null && (p.state === "approved" || p.state === "needs_review") ? [p.id] : []));
}

/** The form's fields as kept on the device between visits (the draft). Photos keep their ids and a small preview. */
export type Draft = {
  clubId: number | null;
  title: string;
  price: string;
  category: string;
  condition: string;
  sport: string;
  city: string;
  description: string;
  photos: FormPhoto[];
  /** How the buyer gets it: any of delivery, pick-up, public meet-up; at least one to list. */
  delivery: DeliveryOption[];
};

/** The three ways, in the order every screen shows them (the server's own order). */
export const DELIVERY_ORDER: readonly DeliveryOption[] = ["delivery", "pickup", "meetup"];
/** What a listing meant before sellers could choose, and what a new form starts with. */
export const DELIVERY_DEFAULT: readonly DeliveryOption[] = ["pickup", "meetup"];

/** Options as a tidy list: only the three known ones, once each, in the shown order. */
export function deliveryList(options: readonly unknown[] | null | undefined): DeliveryOption[] {
  return DELIVERY_ORDER.filter((o) => (options ?? []).includes(o));
}

/** Ticks or unticks one option. */
export function toggleDelivery(options: readonly DeliveryOption[], option: DeliveryOption, on: boolean): DeliveryOption[] {
  return DELIVERY_ORDER.filter((o) => (o === option ? on : options.includes(o)));
}

/** The options an edit takes away (a buyer who asked while one was offered agreed to something no longer true). */
export function deliveryRemoved(before: readonly DeliveryOption[] | null | undefined, next: readonly DeliveryOption[]): DeliveryOption[] {
  return deliveryList(before ?? DELIVERY_DEFAULT).filter((o) => !next.includes(o));
}

export const EMPTY_DRAFT: Draft = { clubId: null, title: "", price: "", category: "", condition: "", sport: "", city: "", description: "", photos: [], delivery: [...DELIVERY_DEFAULT] };

/** A draft read back from storage: anything malformed is the empty form; a photo still uploading when the app closed is dropped. */
export function readDraft(raw: string | null): Draft {
  if (!raw) return EMPTY_DRAFT;
  try {
    const d = JSON.parse(raw) as Partial<Draft>;
    const str = (v: unknown) => (typeof v === "string" ? v.slice(0, 4000) : "");
    const photos = Array.isArray(d.photos)
      ? d.photos
          .filter((p): p is FormPhoto => !!p && typeof p.key === "string" && typeof p.preview === "string" && Number.isSafeInteger(p.id) && (p.state === "approved" || p.state === "needs_review"))
          .slice(0, MARKET_LIMITS.photos[1])
          .map((p) => ({ key: p.key, id: p.id, state: p.state, preview: safePhoto(p.preview) ?? "" }))
      : [];
    return {
      clubId: Number.isSafeInteger(d.clubId) ? (d.clubId as number) : null,
      title: str(d.title),
      price: str(d.price),
      category: str(d.category),
      condition: str(d.condition),
      sport: str(d.sport),
      city: str(d.city),
      description: str(d.description),
      photos,
      // A draft kept before sellers could choose starts with what a listing meant then.
      delivery: Array.isArray(d.delivery) ? deliveryList(d.delivery) : [...DELIVERY_DEFAULT],
    };
  } catch {
    return EMPTY_DRAFT;
  }
}

/** Nothing typed or chosen yet (the ways of getting it start ticked, so they don't count). */
export function draftIsEmpty(d: Draft): boolean {
  return !d.title && !d.price && !d.category && !d.condition && !d.city && !d.description && d.photos.length === 0;
}

/** Where a draft is kept on this phone: by the account (a shared phone's next person never sees it); signing out deletes every one (lib/offline.ts). */
export const draftKey = (playerId: number) => `market.draft.${playerId}`;

/**
 * The form's fields for editing a listing, from the listing as its seller
 * sees it (photos with their ids; one without an id, or refused, can't be
 * kept and is left off).
 */
export function draftFromListing(l: Listing, lang: "en" | "vi"): Draft {
  const photos: FormPhoto[] = l.photos.flatMap((p) =>
    p.id === undefined || p.state === "gone" ? [] : [{ key: `listing-${p.id}`, preview: safePhoto(p.url) ?? "", state: p.state === "waiting" ? ("needs_review" as const) : ("approved" as const), id: p.id }],
  );
  return {
    clubId: l.own?.clubId ?? null,
    title: l.title,
    price: priceInput(l.priceMinor, l.currency, lang),
    category: l.category,
    condition: l.condition,
    sport: l.sport,
    city: l.city ?? "",
    description: l.description,
    photos,
    delivery: deliveryList(l.deliveryOptions ?? DELIVERY_DEFAULT),
  };
}

/** A listing's editable fields, as market.update takes them. */
export type ListingFields = { title: string; description: string; priceMinor: number; category: string; condition: string; sport: string; city: string | null; photoIds: number[]; deliveryOptions: DeliveryOption[] };

/**
 * Only what changed (market.update takes each field on its own): the server
 * makes new terms when the title, description, price, condition or photos
 * change (their order too), which takes back waiting buyers' requests.
 */
export function editPatch(l: Listing, next: ListingFields): Partial<ListingFields> {
  const before: ListingFields = {
    title: l.title,
    description: l.description,
    priceMinor: l.priceMinor,
    category: l.category,
    condition: l.condition,
    sport: l.sport,
    city: l.city,
    photoIds: l.photos.flatMap((p) => (p.id === undefined ? [] : [p.id])),
    deliveryOptions: deliveryList(l.deliveryOptions ?? DELIVERY_DEFAULT),
  };
  const patch: Partial<ListingFields> = {};
  const sameList = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((v, i) => v === b[i]);
  for (const k of Object.keys(next) as (keyof ListingFields)[]) {
    const same = k === "photoIds" ? sameList(next.photoIds, before.photoIds) : k === "deliveryOptions" ? sameList(deliveryList(next.deliveryOptions), before.deliveryOptions) : next[k] === before[k];
    if (!same) Object.assign(patch, { [k]: next[k] });
  }
  return patch;
}

/**
 * Whether an edit makes new terms (as the server decides: title, description, price, condition, photos; and a way
 * of getting the item taken away: adding one changes nothing a waiting buyer agreed to). `before` is the listing's
 * options as they were.
 */
export function editChangesTerms(patch: Partial<ListingFields>, before?: readonly DeliveryOption[] | null): boolean {
  if (["title", "description", "priceMinor", "condition", "photoIds"].some((k) => k in patch)) return true;
  return !!patch.deliveryOptions && deliveryRemoved(before, patch.deliveryOptions).length > 0;
}

/** Moves the photo at `from` one place to `to` (the first is the cover). */
export function movePhoto<T>(photos: readonly T[], from: number, to: number): T[] {
  if (to < 0 || to >= photos.length || from === to) return [...photos];
  const out = [...photos];
  const [p] = out.splice(from, 1);
  out.splice(to, 0, p as T);
  return out;
}

/**
 * Home's Marketplace highlights: of the newest listings (the order they come in), those with a photo first, then the
 * rest, up to `limit`. A tile without a picture sells nothing on Home, so it only fills a gap.
 */
export function highlightListings<C extends Pick<Card, "photoUrl">>(cards: readonly C[], limit = 6): C[] {
  const withPhoto = cards.filter((c) => safePhoto(c.photoUrl) !== null);
  const without = cards.filter((c) => safePhoto(c.photoUrl) === null);
  return [...withPhoto, ...without].slice(0, Math.max(0, limit));
}

export type MineGroups<L> = { current: L[]; ended: L[] };
/**
 * A person's own listings in two groups: what is for sale now (active, and those a buyer has committed to), and
 * what is over (sold, expired, withdrawn, removed), each in the order they came (newest first).
 */
export function groupMine<L extends { own?: { status?: string } | null }>(listings: readonly L[]): MineGroups<L> {
  const isCurrent = (l: L) => {
    const status = l.own?.status ?? "active";
    return status === "active" || status === "committed";
  };
  return { current: listings.filter(isCurrent), ended: listings.filter((l) => !isCurrent(l)) };
}

// ── Marketplace v2: search, ratings, trades ──────────────────────────────────

/** A price ask of the one search field in words ("Under 100", "50 to 100"), or null when no price was asked. */
export function searchPriceText(price: { min: number | null; max: number | null } | null | undefined, t: MarketT): string | null {
  if (!price) return null;
  const n = (v: number) => String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  if (price.min !== null && price.max !== null) return price.min === price.max ? t("search_price_exact", { n: n(price.min) }) : t("search_price_range", { min: n(price.min), max: n(price.max) });
  if (price.max !== null) return t("search_price_max", { n: n(price.max) });
  if (price.min !== null) return t("search_price_min", { n: n(price.min) });
  return null;
}

/** An average as shown ("4.8"; "4,8" in Vietnamese); null with no ratings: the screen says "No ratings yet", never 0. */
export function averageText(average: number | null | undefined, lang: "en" | "vi"): string | null {
  if (average === null || average === undefined || !Number.isFinite(average)) return null;
  const s = (Math.round(average * 10) / 10).toFixed(1);
  return lang === "vi" ? s.replace(".", ",") : s;
}

/** How full each of five stars is drawn for an average (0, 0.5 or 1 each): 4.3 → four full; 4.5 → four and a half. */
export function starFill(average: number | null | undefined): number[] {
  const a = Math.max(0, Math.min(5, average ?? 0));
  const halves = Math.round(a * 2);
  return [0, 1, 2, 3, 4].map((i) => Math.max(0, Math.min(1, (halves - i * 2) / 2)));
}

/** A rating count in words: "1 rating", "12 ratings". */
export function ratingCountText(count: number, t: MarketT): string {
  return count === 1 ? t("ratings_count_one") : t("ratings_count", { n: count });
}

/**
 * What a trade asks of the person reading it, from what the server allows them (canConfirm, canRate…), never from
 * dates worked out here:
 *  - "confirm": the buyer is asked "Did you get it?";
 *  - "awaiting": the seller waits for the buyer's answer;
 *  - "disputed": the buyer said it didn't happen (the buyer may still confirm while canConfirm);
 *  - "rate": complete, and this person hasn't rated yet;
 *  - "rated": this person rated, the other's rating can't be read yet: blind;
 *  - "done": both ratings can be read (or this person's is published);
 *  - "closed": complete, nothing to do and nothing written (the 30 days passed);
 *  - "cancelled": undone before it completed.
 */
export type TradeStep = "confirm" | "awaiting" | "disputed" | "rate" | "rated" | "done" | "closed" | "cancelled";
type TradeFacts = Pick<Trade, "status" | "role" | "canConfirm" | "canRate"> & { myRating: Pick<TradeRating, "published"> | null; theirRating: unknown };

export function tradeStep(trade: TradeFacts): TradeStep {
  if (trade.status === "cancelled") return "cancelled";
  if (trade.status === "disputed") return "disputed";
  if (trade.status === "awaiting_buyer") return trade.role === "buyer" && trade.canConfirm ? "confirm" : "awaiting";
  if (trade.canRate && !trade.myRating) return "rate";
  if (trade.myRating) return trade.myRating.published || trade.theirRating ? "done" : "rated";
  return trade.theirRating ? "done" : "closed";
}

/** Whether the person's own rating may still be changed (the server says until when; null: never). */
export function ratingEditable(rating: Pick<TradeRating, "editableUntil" | "published"> | null | undefined, now: number = Date.now()): boolean {
  if (!rating || rating.published || !rating.editableUntil) return false;
  const until = new Date(rating.editableUntil).getTime();
  return Number.isFinite(until) && until > now;
}

/** A trade that waits on this person: to say they got it, or to rate. For the "to do" marks on lists. */
export function tradeNeedsMe(trade: TradeFacts | null | undefined): boolean {
  if (!trade) return false;
  const step = tradeStep(trade);
  return step === "confirm" || step === "rate";
}

/** What can be wrong with a rating someone wrote. */
export const RATING_REPORT_REASONS: readonly ReportReason[] = ["harassment", "hate", "spam", "scam", "sexual", "violence", "other"];
