// A player's history: every play day (attended, or with a round robin), newest first. Me shows the latest few and
// the History page (screens/player/History.tsx) all of them; both read the same player stats.

export type HistoryEntry<R extends { date: string }> = { date: string; rr: R | undefined };

/** How many Me shows before "View all". */
export const HISTORY_PREVIEW = 5;

/** The play days newest first, each with its round robin when there was one. `limit`: only the latest ones. */
export function playHistory<R extends { date: string }>(s: { attendedDates: readonly string[]; rrHistory: readonly R[] }, limit = Infinity): HistoryEntry<R>[] {
  const rrByDate = new Map(s.rrHistory.map((r) => [r.date, r]));
  const dates = [...new Set([...s.attendedDates, ...s.rrHistory.map((r) => r.date)])].sort().reverse();
  return dates.slice(0, limit).map((date) => ({ date, rr: rrByDate.get(date) }));
}

/** The days grouped by month ("2026-12"), newest first, for the full page. */
export function byMonth<R extends { date: string }>(entries: readonly HistoryEntry<R>[]): { month: string; entries: HistoryEntry<R>[] }[] {
  const groups: { month: string; entries: HistoryEntry<R>[] }[] = [];
  for (const e of entries) {
    const month = e.date.slice(0, 7);
    const last = groups[groups.length - 1];
    if (last?.month === month) last.entries.push(e);
    else groups.push({ month, entries: [e] });
  }
  return groups;
}
