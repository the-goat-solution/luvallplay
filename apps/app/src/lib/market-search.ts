// The Marketplace's browse filters, carried in the address
// (/market?sport=…&category=…&q=…&seller=…), each checked: anything else is dropped.
// The pages read their own address with these: the router (first screen) carries none of it.
//
// `q` is the ONE search field (Marketplace v2): the item's name, a town, and
// a price ("50", "$50", "50-100", "under 100", "<100"), all typed together.
// The server reads it (packages/core/src/marketplace/search.ts) and says what
// it read in the answer's `search`; readSearch() reads the same text with the
// same code on the device, for a hint while the person types, and
// searchHighlights() marks the words found in a card's title or town.
import { highlightRanges, parseMarketSearch, SEARCH_INPUT_MAX, type MarketSearch as ParsedSearch } from "@luvallplay/core/marketplace";

export type MarketSearch = { sport?: string; category?: string; q?: string; seller?: string };

/** How long to wait after the last key before asking the server (ms). */
export const SEARCH_DEBOUNCE_MS = 300;

export function marketSearch(search: Record<string, unknown>): MarketSearch {
  const out: MarketSearch = {};
  if (typeof search.sport === "string" && /^[a-z][a-z0-9_-]{0,39}$/.test(search.sport)) out.sport = search.sport;
  if (typeof search.category === "string" && /^[a-z_]{1,40}$/.test(search.category)) out.category = search.category;
  if (typeof search.q === "string" && search.q.trim()) out.q = search.q.trim().slice(0, SEARCH_INPUT_MAX);
  // A member's Marketplace id (12 letters and digits), as the API's own check: "their listings only".
  if (typeof search.seller === "string" && /^[A-Za-z0-9]{12}$/.test(search.seller)) out.seller = search.seller;
  return out;
}

/** What the one search field's text means, read as the server reads it: words, a price ask, or nothing searchable. */
export function readSearch(q: string | undefined): ParsedSearch | null {
  return q && q.trim() ? parseMarketSearch(q) : null;
}

/**
 * Where the searched words sit in a text (a card's title or town), as
 * [start, end) pairs to mark; diacritics and case don't matter. Empty when
 * nothing matches.
 */
export function searchHighlights(text: string, search: { words: readonly string[] } | null | undefined): [number, number][] {
  return search && search.words.length ? highlightRanges(text, search.words) : [];
}

/** Where joining goes on to (/market/join?next=…): a Marketplace page only, else Browse. */
export function marketNext(search: Record<string, unknown>): { next?: string } {
  return typeof search.next === "string" && /^\/market(\/(new|mine|[1-9][0-9]{0,15}))?$/.test(search.next) ? { next: search.next } : {};
}
