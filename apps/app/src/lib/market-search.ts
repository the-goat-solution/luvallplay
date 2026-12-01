// The Marketplace's browse filters, carried in the address
// (/market?sport=…&category=…&q=…), each checked: anything else is dropped.
// The pages read their own address with these: the router (first screen) carries none of it.
export type MarketSearch = { sport?: string; category?: string; q?: string };

export function marketSearch(search: Record<string, unknown>): MarketSearch {
  const out: MarketSearch = {};
  if (typeof search.sport === "string" && /^[a-z][a-z0-9_-]{0,39}$/.test(search.sport)) out.sport = search.sport;
  if (typeof search.category === "string" && /^[a-z_]{1,40}$/.test(search.category)) out.category = search.category;
  if (typeof search.q === "string" && search.q.trim()) out.q = search.q.trim().slice(0, 100);
  return out;
}

/** Where joining goes on to (/market/join?next=…): a Marketplace page only, else Browse. */
export function marketNext(search: Record<string, unknown>): { next?: string } {
  return typeof search.next === "string" && /^\/market(\/(new|mine|[1-9][0-9]{0,15}))?$/.test(search.next) ? { next: search.next } : {};
}
