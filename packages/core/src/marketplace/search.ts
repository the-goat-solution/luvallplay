// Reading what a person typed in the Marketplace's one search field: the
// item's name, a price, or a place. Pure: no I/O. The server builds its query
// from this and the app shows what was understood, so the two can't disagree.
//
// What is understood, in this order:
// - a price range     "50-100", "50 to 100", "$50 - $100", "50 đến 100"
// - a ceiling         "under 100", "below 100", "<100", "<= 100", "dưới 100", "max 100"
// - a floor           "over 100", "above 100", ">100", ">= 100", "trên 100", "min 100"
// - a marked price    "$50", "50$", "50 nzd", "500.000 ₫", "500k đ"
// - a number alone    "50": the price 50 (50.00 to 50.99), and, with three
//                     digits or more, also the number in the words ("Astrox 100")
// - everything else   words, each looked for in the title, the description
//                     or the town (accents or not, any case).
//
// A number among words stays a word ("astrox 88", "size 42"): only a number
// typed alone, or marked as a price, is a price. Prices are in the listing's
// own currency, in whole units as people say them ("50" is $50 or 50 ₫);
// "k" is a thousand and "tr" or "m" a million ("500k", "1.5tr"). Words
// shorter than three characters are left out, as before (the index can't
// serve them); at most eight words and the first hundred characters are read.
import { CURRENCY_EXPONENT } from "../money.ts";
import { foldForSearch } from "../text-fold.ts";

/** How much of what was typed is read (code points); the rest is ignored. */
export const SEARCH_INPUT_MAX = 100;
/** A word shorter than this is left out: the trigram index can't serve it, so it would scan every listing. */
export const SEARCH_WORD_MIN = 3;
export const SEARCH_WORDS_MAX = 8;
/** No price past this is read (far above any listing's limit): the bounds stay safe integers in every currency. */
const PRICE_READ_MAX = 1_000_000_000_000;

/** A price asked for, in whole units of the listing's currency, both ends included. */
export type PriceAsk = {
  min: number | null;
  max: number | null;
  /** A single price ("50", "$50"): a whole number matches up to its last cent (50.00 to 50.99). */
  exact: boolean;
};

export type MarketSearch = {
  /** Folded words, each of which must be in the title, the description or the town. */
  words: string[];
  price: PriceAsk | null;
  /** A number typed alone, three digits or more: listings with it in their words match too (as well as by price). */
  numberWord: string | null;
  /** Something was typed, and nothing of it can be searched for (only short words): no listing matches. */
  nothing: boolean;
};

const NUM = String.raw`\d[\d.,]*(?:\s?(?:k|tr|m))?`;
const CUR = String.raw`(?:\$|vnd|nzd|aud|usd|sgd)`;
const PRICE = String.raw`(?:${CUR}\s?)?(${NUM})(?:\s?${CUR})?`;
const B = String.raw`(?<![\p{L}\p{N}.,$])`;
const E = String.raw`(?![\p{L}\p{N}$])`;
const RANGE = new RegExp(String.raw`${B}${PRICE}\s?(?:-|to|den)\s?${PRICE}${E}`, "u");
const CEILING = new RegExp(String.raw`${B}(?:<=?|under|below|duoi|max)\s?${PRICE}${E}`, "u");
const FLOOR = new RegExp(String.raw`${B}(?:>=?|over|above|tren|min)\s?${PRICE}${E}`, "u");
const MARKED = new RegExp(String.raw`${B}(?:${CUR}\s?(${NUM})|(${NUM})\s?${CUR})${E}`, "u");
const ALONE = new RegExp(String.raw`^(${NUM})$`, "u");

/** A typed number → its value, or null: "50", "49.99", "1,500", "1.500.000", "500k", "1.5tr". */
export function readNumber(raw: string): number | null {
  const m = /^(\d[\d.,]*?)\s?(k|tr|m)?$/.exec(raw.trim());
  if (!m || !/\d$/.test(m[1]!)) return null;
  let digits = m[1]!;
  const scale = m[2] === "k" ? 1_000 : m[2] ? 1_000_000 : 1;
  let value: number;
  if (/^\d{1,3}(?:[.,]\d{3})+$/.test(digits)) {
    // Thousands grouped with "." or ",": "1.500.000", "1,500".
    value = Number(digits.replace(/[.,]/g, ""));
  } else if (/^\d+$/.test(digits)) {
    value = Number(digits);
  } else if (/^\d+[.,]\d{1,2}$/.test(digits)) {
    digits = digits.replace(",", ".");
    value = Number(digits);
  } else return null;
  value *= scale;
  return Number.isFinite(value) && value >= 0 && value <= PRICE_READ_MAX ? Math.round(value * 100) / 100 : null;
}

/** Reads the search field. See the top of the file. */
export function parseMarketSearch(typed: unknown): MarketSearch {
  const none: MarketSearch = { words: [], price: null, numberWord: null, nothing: false };
  if (typeof typed !== "string") return none;
  // The dong's marks become its code before folding (which would turn "đ" into a plain "d").
  const marked = Array.from(typed).slice(0, SEARCH_INPUT_MAX).join("").normalize("NFKC").replace(/(\d\s?(?:k|tr|m)?)\s?[₫đ](?![\p{L}\p{N}])/giu, "$1 vnd").replace(/[–—]/g, "-");
  let text = foldForSearch(marked);
  if (!text) return none;

  let price: PriceAsk | null = null;
  let numberWord: string | null = null;
  const take = (pattern: RegExp, read: (m: RegExpExecArray) => PriceAsk | null) => {
    if (price) return;
    const m = pattern.exec(text);
    if (!m) return;
    const got = read(m);
    if (!got) return;
    price = got;
    text = `${text.slice(0, m.index)} ${text.slice(m.index + m[0].length)}`.replace(/\s+/g, " ").trim();
  };
  take(RANGE, (m) => {
    const a = readNumber(m[1]!);
    const b = readNumber(m[2]!);
    return a === null || b === null ? null : { min: Math.min(a, b), max: Math.max(a, b), exact: false };
  });
  take(CEILING, (m) => {
    const v = readNumber(m[1]!);
    return v === null ? null : { min: null, max: v, exact: false };
  });
  take(FLOOR, (m) => {
    const v = readNumber(m[1]!);
    return v === null ? null : { min: v, max: null, exact: false };
  });
  take(MARKED, (m) => {
    const v = readNumber((m[1] ?? m[2])!);
    return v === null ? null : { min: v, max: v, exact: true };
  });
  if (!price) {
    const alone = ALONE.exec(text);
    const v = alone ? readNumber(alone[1]!) : null;
    if (alone && v !== null) {
      price = { min: v, max: v, exact: true };
      const digits = alone[1]!.replace(/[^\d]/g, "");
      if (/^\d+$/.test(alone[1]!) && digits.length >= SEARCH_WORD_MIN) numberWord = digits;
      text = "";
    }
  }

  const all = text.split(" ").filter(Boolean);
  const words = [...new Set(all.filter((w) => Array.from(w).length >= SEARCH_WORD_MIN))].slice(0, SEARCH_WORDS_MAX);
  // Something was typed, but only short words and no price: nothing matches (rather than every listing, or a scan).
  return { words, price, numberWord, nothing: price === null && all.length > 0 && words.length === 0 };
}

/**
 * The price asked for as bounds on `price_minor`, both included, for a
 * currency with this many decimal places. "50" alone is 5000 to 5099 in
 * dollars and exactly 50 in dong; "under 100" is up to 10000.
 */
export function priceBoundsMinor(ask: PriceAsk, exponent: number): { min: number | null; max: number | null } {
  const unit = 10 ** exponent;
  const min = ask.min === null ? null : Math.ceil(ask.min * unit - 1e-6);
  let max = ask.max === null ? null : Math.floor(ask.max * unit + 1e-6);
  if (max !== null && ask.exact && Number.isInteger(ask.max)) max += unit - 1;
  return { min, max };
}

/** The decimal places the known currencies use, each with its currencies: the server writes one condition for each. */
export function currenciesByExponent(): { exponent: number; currencies: string[] }[] {
  const by = new Map<number, string[]>();
  for (const [code, exponent] of Object.entries(CURRENCY_EXPONENT)) by.set(exponent, [...(by.get(exponent) ?? []), code]);
  return [...by.entries()].map(([exponent, currencies]) => ({ exponent, currencies })).sort((a, b) => a.exponent - b.exponent);
}

/**
 * Where the searched words are in a text as it is shown, for highlighting:
 * [start, end) pairs into `text` (UTF-16, as String.slice takes them), in
 * order, never overlapping. Accents and case are ignored as the search
 * ignores them, so "vot" marks "Vợt".
 */
export function highlightRanges(text: string, words: readonly string[]): [number, number][] {
  const wanted = words.map((w) => foldForSearch(w)).filter(Boolean);
  if (!text || wanted.length === 0) return [];
  // The folded text, one piece per character typed, each knowing where it came from.
  let folded = "";
  const from: number[] = [];
  const to: number[] = [];
  let at = 0;
  // Whole characters as a reader sees them (a letter with its marks), so a decomposed "ợ" folds as one.
  for (const piece of text.normalize("NFC") === text ? Array.from(text) : graphemes(text)) {
    const f = foldForSearch(piece) || (/\s/.test(piece) ? " " : "");
    for (let i = 0; i < f.length; i++) {
      from.push(at);
      to.push(at + piece.length);
    }
    folded += f;
    at += piece.length;
  }
  const found: [number, number][] = [];
  for (const w of wanted) {
    for (let i = folded.indexOf(w); i !== -1; i = folded.indexOf(w, i + 1)) found.push([from[i]!, to[i + w.length - 1]!]);
  }
  found.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: [number, number][] = [];
  for (const r of found) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push([r[0], r[1]]);
  }
  return merged;
}

/** A base character with the combining marks that follow it, as one piece. */
function graphemes(text: string): string[] {
  const out: string[] = [];
  for (const ch of Array.from(text)) {
    if (out.length > 0 && /^\p{M}$/u.test(ch)) out[out.length - 1] += ch;
    else out.push(ch);
  }
  return out;
}
