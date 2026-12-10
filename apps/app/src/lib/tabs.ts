// Tabs (components/Tabs.tsx), the pure part: which tab a key moves to, and which tab an address means.

/** The tab an arrow key, Home or End moves to from `current` (the ends wrap round); null for any other key, or one tab. */
export function stepTab<Id extends string>(ids: readonly Id[], current: Id, key: string): Id | null {
  const at = ids.indexOf(current);
  if (ids.length < 2 || at < 0) return null;
  if (key === "ArrowRight" || key === "ArrowDown") return ids[(at + 1) % ids.length];
  if (key === "ArrowLeft" || key === "ArrowUp") return ids[(at - 1 + ids.length) % ids.length];
  if (key === "Home") return ids[0];
  if (key === "End") return ids[ids.length - 1];
  return null;
}

/** The tab an address asks for (?tab=<id>): one of `ids`, else the first (so an unknown or a missing one opens the page as it always did). */
export function tabOf<Id extends string>(ids: readonly Id[], asked: unknown): Id {
  return ids.find((id) => id === asked) ?? ids[0];
}

/** What validateSearch keeps of ?tab=: a short word, or nothing (the page decides which words are its tabs). */
export function tabSearch(search: Record<string, unknown>): { tab?: string } {
  return typeof search.tab === "string" && /^[a-z]{1,20}$/.test(search.tab) ? { tab: search.tab } : {};
}
