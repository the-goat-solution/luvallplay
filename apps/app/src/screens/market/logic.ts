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
  "rules_outdated", "club_listing",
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
};

export const EMPTY_DRAFT: Draft = { clubId: null, title: "", price: "", category: "", condition: "", sport: "", city: "", description: "", photos: [] };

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
    };
  } catch {
    return EMPTY_DRAFT;
  }
}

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
  };
}

/** A listing's editable fields, as market.update takes them. */
export type ListingFields = { title: string; description: string; priceMinor: number; category: string; condition: string; sport: string; city: string | null; photoIds: number[] };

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
  };
  const patch: Partial<ListingFields> = {};
  for (const k of Object.keys(next) as (keyof ListingFields)[]) {
    const same = k === "photoIds" ? next.photoIds.length === before.photoIds.length && next.photoIds.every((id, i) => id === before.photoIds[i]) : next[k] === before[k];
    if (!same) Object.assign(patch, { [k]: next[k] });
  }
  return patch;
}

/** Whether an edit makes new terms (as the server decides: title, description, price, condition, photos). */
export function editChangesTerms(patch: Partial<ListingFields>): boolean {
  return ["title", "description", "priceMinor", "condition", "photoIds"].some((k) => k in patch);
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
