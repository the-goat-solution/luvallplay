// The Marketplace's listing rules (Marketplace plan, Task 1): limits, the
// lists a listing picks from, checking a listing, questions and answers, the
// town, and reading a typed price. Pure: no I/O.
import { CURRENCY_EXPONENT, isCurrency, type Currency } from "../money.ts";
import { toMinor } from "../money-parse.ts";
import { cleanText } from "../social/rules.ts";
import { screenText, type WordLists } from "../social/screen.ts";
import { foldForSearch } from "../text-fold.ts";
import { BANNED_EXCEPTIONS, BANNED_ITEMS, type BannedKind } from "./banned.ts";
import { foldLookAlikes } from "./confusables.ts";
import { contactDetail, joinSpacedLetters } from "./contact.ts";

export const MARKET_LIMITS = {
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
} as const;

/** The marketplace rules a person accepted (with the 18+ confirmation). A new version asks everyone again. */
export const MARKET_RULES_VERSION = "2026-12-10";

export const CATEGORIES = ["racquets", "shoes", "clothing", "bags", "balls_shuttles", "strings_grips", "training", "other"] as const;
export type Category = (typeof CATEGORIES)[number];

export const CONDITIONS = ["new", "like_new", "good", "fair"] as const;
export type Condition = (typeof CONDITIONS)[number];

/** `committed`: the seller confirmed a buyer. `removed`: by the seller or a moderator. */
export const LISTING_STATUSES = ["active", "committed", "sold", "expired", "removed"] as const;
export type ListingStatus = (typeof LISTING_STATUSES)[number];

/**
 * How the item gets to its buyer. The seller ticks any of them, at least one:
 * `delivery` (the seller sends or brings it), `pickup` (the buyer collects it
 * from the seller), `meetup` (the two meet in a public place). Saved in this
 * order, each once.
 */
export const DELIVERY_OPTIONS = ["delivery", "pickup", "meetup"] as const;
export type DeliveryOption = (typeof DELIVERY_OPTIONS)[number];
/** What a listing made before the choice existed means, and what a request that doesn't send the field gets. */
export const DEFAULT_DELIVERY_OPTIONS: readonly DeliveryOption[] = ["pickup", "meetup"];
export const isDeliveryOption = (v: unknown): v is DeliveryOption => typeof v === "string" && (DELIVERY_OPTIONS as readonly string[]).includes(v);

/**
 * The delivery options as they are saved: in DELIVERY_OPTIONS' order, each
 * once. `undefined` (the field wasn't sent: an app from before the choice)
 * gives the default. `delivery_required` for an empty list;
 * `delivery_invalid` for anything that isn't a list of the three words.
 */
export function cleanDeliveryOptions(raw: unknown): { ok: true; value: DeliveryOption[] } | { ok: false; code: "delivery_required" | "delivery_invalid" } {
  if (raw === undefined) return { ok: true, value: [...DEFAULT_DELIVERY_OPTIONS] };
  if (!Array.isArray(raw) || !raw.every(isDeliveryOption)) return { ok: false, code: "delivery_invalid" };
  if (raw.length === 0) return { ok: false, code: "delivery_required" };
  return { ok: true, value: DELIVERY_OPTIONS.filter((o) => raw.includes(o)) };
}

export const isCategory = (v: unknown): v is Category => typeof v === "string" && (CATEGORIES as readonly string[]).includes(v);
export const isCondition = (v: unknown): v is Condition => typeof v === "string" && (CONDITIONS as readonly string[]).includes(v);

/** A listing as it arrives (from a request body): anything may be missing or the wrong type. */
export type ListingInput = {
  title?: unknown;
  description?: unknown;
  priceMinor?: unknown;
  category?: unknown;
  condition?: unknown;
  sport?: unknown;
  photoIds?: unknown;
  /** Any of DELIVERY_OPTIONS, at least one. Left out: DEFAULT_DELIVERY_OPTIONS. */
  deliveryOptions?: unknown;
};

export type CleanListing = {
  title: string;
  /** Paragraphs kept ("\n\n" between them); "" when none was given. */
  description: string;
  priceMinor: number;
  currency: string;
  category: Category;
  condition: Condition;
  sport: string;
  /** In the seller's order, each once. The first is the cover. */
  photoIds: number[];
  /** In DELIVERY_OPTIONS' order, each once, never empty. */
  deliveryOptions: DeliveryOption[];
  /** Title and description folded for search (no accents, lower case): the `search_text` column. */
  searchText: string;
};

export type ListingError =
  | "title_required"
  | "title_too_long"
  | "description_too_long"
  | "price_invalid"
  | "category_invalid"
  | "condition_invalid"
  | "sport_invalid"
  | "photos_required"
  | "too_many_photos"
  | "delivery_required"
  | "delivery_invalid"
  | "banned_item"
  | "not_allowed";

// ── Banned items ────────────────────────────────────────────────────────────

/** Each banned kind's words as a screen list, made once (the screen caches by list). */
const BANNED_LISTS: readonly { kind: BannedKind; lists: WordLists }[] = BANNED_ITEMS.map(({ kind, words }) => ({
  kind,
  lists: { reject: words, hold: [] },
}));

/** The exception phrases as one pattern: whole words, any case, spaces or a hyphen between them. */
const EXCEPTIONS = new RegExp(
  String.raw`(?<![\p{L}\p{N}])(?:${BANNED_EXCEPTIONS.map((phrase) => phrase.split(" ").join(String.raw`[\s\-‐-―]+`)).join("|")})(?![\p{L}\p{N}])`,
  "giu",
);

/**
 * The banned kind the text names, or null. Matched as the word screen
 * matches: whole words, any case, look-alike digits read as letters, and
 * Vietnamese with or without its diacritics. The exception phrases
 * (banned.ts) are taken out first. Cyrillic and Greek look-alike letters,
 * and a capital I for an l, are read as Latin ("vаpe", "cоcaine": confusables.ts).
 */
export function bannedItem(text: string): BannedKind | null {
  const rest = foldLookAlikes(text).replace(EXCEPTIONS, " ");
  // Also with letters typed one at a time put back together ("v a p e", "V.A.P.E", "v-a-p-e"), as contact.ts does for app names.
  for (const candidate of [rest, joinSpacedLetters(rest)]) {
    for (const { kind, lists } of BANNED_LISTS) if (screenText(candidate, lists) !== "ok") return kind;
  }
  return null;
}

// ── Text ────────────────────────────────────────────────────────────────────

/** Line breaks of every kind. */
const LINES = /\r\n|[\n\r\v\f\u0085\u2028\u2029]/;

/**
 * A description as it is saved: each line cleaned as Social's `cleanText`
 * cleans (trimmed, spaces collapsed, control characters dropped), blank lines
 * at either end dropped and runs of them made one, so paragraphs survive.
 */
export function cleanDescription(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const lines = raw.split(LINES).map((line) => {
    const clean = cleanText(line, Number.POSITIVE_INFINITY);
    return clean.ok ? clean.text : "";
  });
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").replace(/^\n+|\n+$/g, "");
}

const length = (text: string) => [...text].length;

/** The word screen, with look-alike letters read as Latin first (confusables.ts). */
const screenWords = (text: string) => screenText(foldLookAlikes(text));

/**
 * The screens every public word on the Marketplace goes through: contact
 * details and banned items, then the word screen. `not_allowed` when either refuses; `held`
 * when the word screen would hold it.
 */
export function screenPublic(text: string): "ok" | "hold" | "not_allowed" {
  // Banned items too: a question or answer may not offer what a listing may not (security review, 8 Dec 2026).
  if (contactDetail(text) !== null || bannedItem(text) !== null) return "not_allowed";
  const screened = screenWords(text);
  return screened === "reject" ? "not_allowed" : screened;
}

/**
 * Whether a Marketplace display name may be shown: shown on every listing and
 * question, so it gets the same screens as a title (look-alike letters read as
 * Latin, contact details, banned items) and nothing the word screen would even
 * hold (a name can't wait for a moderator).
 */
export function publicNameAllowed(name: string): boolean {
  return screenPublic(name) === "ok";
}

// ── Listings ────────────────────────────────────────────────────────────────

/**
 * Checks and cleans a listing for a club with this currency and these
 * sports. Every error is returned at once, in the order of the form.
 *
 * - The title is 3–80 characters once cleaned; under 3 is `title_required`.
 * - The price is whole minor units, 0 ("Free") to 10,000,000, in a currency
 *   the code knows. A price typed by a person goes through `parsePrice` first.
 * - Photos: 1–10 ids, positive whole numbers; one given twice counts once.
 *   Whether each is the seller's and approved is the database's check.
 * - Delivery: any of delivery, pickup, meetup, at least one
 *   (`delivery_required`); anything else is `delivery_invalid`. A request
 *   without the field (an app from before the choice) gets pick-up and meet-up.
 * - `banned_item`: the title or description names a banned kind (banned.ts).
 * - `not_allowed`: contact details in the title or description, or words the
 *   screen refuses or holds. A listing has no "held" state, so what the
 *   screen would hold is refused here. When the text already names a banned
 *   item, the word screen's verdict isn't added (it holds "gift card" too);
 *   contact details still are.
 */
export function checkListing(
  input: ListingInput,
  ctx: { currency: string; sports: readonly string[] },
): { ok: true; value: CleanListing } | { ok: false; errors: ListingError[] } {
  const errors: ListingError[] = [];

  const title = cleanText(input.title, MARKET_LIMITS.title[1]);
  if (!title.ok) errors.push(title.code === "too_long" ? "title_too_long" : "title_required");
  else if (length(title.text) < MARKET_LIMITS.title[0]) errors.push("title_required");

  const description = cleanDescription(input.description);
  if (length(description) > MARKET_LIMITS.description) errors.push("description_too_long");

  const price = input.priceMinor;
  const priceOk = typeof price === "number" && Number.isSafeInteger(price) && price >= 0 && price <= MARKET_LIMITS.priceMax && isCurrency(ctx.currency);
  if (!priceOk) errors.push("price_invalid");

  if (!isCategory(input.category)) errors.push("category_invalid");
  if (!isCondition(input.condition)) errors.push("condition_invalid");
  const sport = input.sport;
  if (typeof sport !== "string" || !ctx.sports.includes(sport)) errors.push("sport_invalid");

  const raw = input.photoIds;
  const photosValid = Array.isArray(raw) && raw.every((id) => typeof id === "number" && Number.isSafeInteger(id) && id > 0);
  const photoIds = photosValid ? [...new Set(raw as number[])] : [];
  if (photoIds.length < MARKET_LIMITS.photos[0]) errors.push("photos_required");
  else if (photoIds.length > MARKET_LIMITS.photos[1]) errors.push("too_many_photos");

  const delivery = cleanDeliveryOptions(input.deliveryOptions);
  if (!delivery.ok) errors.push(delivery.code);

  const text = [title.ok ? title.text : "", description].join("\n");
  const banned = bannedItem(text) !== null;
  if (banned) errors.push("banned_item");
  if (contactDetail(text) !== null || (!banned && screenWords(text) !== "ok")) errors.push("not_allowed");

  if (errors.length > 0 || !title.ok || !delivery.ok) return { ok: false, errors };
  return {
    ok: true,
    value: {
      title: title.text,
      description,
      priceMinor: price as number,
      currency: ctx.currency,
      category: input.category as Category,
      condition: input.condition as Condition,
      sport: sport as string,
      photoIds,
      deliveryOptions: delivery.value,
      searchText: searchTextOf(title.text, description),
    },
  };
}

/**
 * The longest `search_text` the database takes (market_listings_search_text_check,
 * 0031), in code points as Postgres's char_length counts. Folding can make a
 * text longer than it was typed (a letter with no composed form, "İ" lowered
 * to two), so the folded text is cut here, on a whole code point: a search
 * then misses only the very end of an unusually long listing, and saving it
 * never fails.
 */
export const SEARCH_TEXT_MAX = 4200;

/** The title and description folded for search (the `search_text` column), at most SEARCH_TEXT_MAX code points. */
export function searchTextOf(title: string, description: string): string {
  const folded = foldForSearch(`${title} ${description}`);
  if (folded.length <= SEARCH_TEXT_MAX) return folded;
  const points = Array.from(folded);
  return points.length <= SEARCH_TEXT_MAX ? folded : points.slice(0, SEARCH_TEXT_MAX).join("").trimEnd();
}

// ── Questions and answers ───────────────────────────────────────────────────

export type MarketText = { ok: true; text: string; held: boolean } | { ok: false; code: "required" | "too_long" | "not_allowed" };

/**
 * A public question (≤300) or a seller's answer (≤600), cleaned and
 * screened. Contact details or words the screen refuses are `not_allowed`;
 * words it would hold come back `held: true`, for the question to be saved
 * as `held` for a moderator.
 */
export function checkMarketText(raw: unknown, kind: "question" | "answer"): MarketText {
  const clean = cleanText(raw, MARKET_LIMITS[kind]);
  if (!clean.ok) return clean;
  const screened = screenPublic(clean.text);
  if (screened === "not_allowed") return { ok: false, code: "not_allowed" };
  return { ok: true, text: clean.text, held: screened === "hold" };
}

// ── The town ────────────────────────────────────────────────────────────────

const CITY_MAX = 40;

/**
 * A town or city as it is saved: 2–40 letters, spaces, hyphens and
 * apostrophes, cleaned like other text. No digits or commas, so never a
 * street address. It is public like the title, so it goes through the same
 * screens: no app name or handle ("Zalo samlee"), no word the screen refuses
 * or would hold, no banned item. Null when it isn't one.
 */
export function cleanCity(raw: unknown): string | null {
  const clean = cleanText(raw, CITY_MAX);
  if (!clean.ok) return null;
  if (!/^[\p{L}\p{M}' ’-]+$/u.test(clean.text) || !/\p{L}/u.test(clean.text)) return null;
  if (length(clean.text) < 2) return null;
  if (screenPublic(clean.text) !== "ok" || bannedItem(clean.text) !== null) return null;
  return clean.text;
}

// ── Prices ──────────────────────────────────────────────────────────────────

/**
 * The symbols a price may carry before or after it, by currency, besides
 * the currency's code. Longest first, so "NZ$" goes before "$".
 */
const PRICE_SYMBOLS: Record<Currency, readonly string[]> = {
  NZD: ["nz$", "$"],
  AUD: ["au$", "a$", "$"],
  USD: ["us$", "$"],
  SGD: ["sg$", "s$", "$"],
  VND: ["vnđ", "₫", "đ", "d"],
};

/** The code ("nzd") first: it is longer than any symbol it shares letters with ("d"). */
const priceMarks = (currency: Currency): readonly string[] => [currency.toLowerCase(), ...PRICE_SYMBOLS[currency]];

/** The mark each language groups thousands with. The other mark is its decimal point. */
const GROUP_MARK = { en: ",", vi: "." } as const;

/**
 * A price typed by a person → minor units, or null when it can't be read
 * for certain (the caller answers `price_invalid`). "1.234,50" and
 * "$1,234.50" are both 123450 in NZD; "1.500.000 ₫" is 1500000 in VND.
 *
 * - A symbol or code of this currency may stand before or after.
 * - Thousands may be grouped with ",", "." or spaces, in groups of three.
 * - With both "," and ".", the last one is the decimal point.
 * - A lone "," or "." before one or two digits is the decimal point; before
 *   three, it groups thousands when it is the language's grouping mark (or
 *   the currency has no decimals, as dong), and otherwise the price is
 *   ambiguous: null.
 * - Never negative; no more decimals than the currency has. The limit
 *   (10,000,000) is `checkListing`'s.
 */
export function parsePrice(raw: string, currency: string, locale: "en" | "vi"): number | null {
  if (typeof raw !== "string" || !isCurrency(currency)) return null;
  let text = raw.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
  const marks = priceMarks(currency);
  for (const mark of marks) {
    if (text.startsWith(mark)) {
      text = text.slice(mark.length).trim();
      break;
    }
  }
  for (const mark of marks) {
    if (text.endsWith(mark)) {
      text = text.slice(0, -mark.length).trim();
      break;
    }
  }
  if (!/^\d[\d., ]*$/.test(text) || !/\d$/.test(text)) return null;

  const dots = text.split(".").length - 1;
  const commas = text.split(",").length - 1;
  let decimal: "." | "," | null = null;
  if (dots > 0 && commas > 0) {
    decimal = text.lastIndexOf(".") > text.lastIndexOf(",") ? "." : ",";
  } else if (dots + commas === 1) {
    const mark = dots === 1 ? "." : ",";
    const after = text.length - text.indexOf(mark) - 1;
    if (after !== 3) decimal = mark;
    else if (!(CURRENCY_EXPONENT[currency] === 0 || mark === GROUP_MARK[locale])) return null;
  }

  let whole = text;
  let fraction = "";
  if (decimal) {
    const at = text.lastIndexOf(decimal);
    whole = text.slice(0, at);
    fraction = text.slice(at + 1);
    if (!/^\d+$/.test(fraction) || whole.includes(decimal)) return null;
  }
  const groupMarks = new Set(whole.match(/[., ]/g) ?? []);
  if (groupMarks.size > 1) return null;
  const groups = whole.split(/[., ]/);
  if (groups.length > 1 && !(/^\d{1,3}$/.test(groups[0]!) && groups.slice(1).every((g) => /^\d{3}$/.test(g)))) return null;
  if (!groups.every((g) => /^\d+$/.test(g))) return null;

  const minor = toMinor(fraction ? `${groups.join("")}.${fraction}` : groups.join(""), currency);
  return minor !== null && minor >= 0 ? minor : null;
}
