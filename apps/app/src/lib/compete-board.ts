// The Compete tab's board (build sheet N1, behind lib/nav-flag.ts): which filters are applied, what the Filters sheet
// changes, how much of the list shows, and where the viewer's own row is. Pure rules (tests/compete-board.test.ts);
// screens/compete follows them. The board's query is the address's (lib/board-search.ts): filters are never kept
// anywhere else, so a shared link opens the same board and Clear is "the address without a query".

export type Source = "all" | "challenges" | "play" | "rr";
export type Period = "month" | "quarter" | "year" | "lifetime";
export type Query = { source: Source; period: Period; key?: string };
/** What the Filters sheet edits: a period (its past key is kept only while the period stays) and a points source. */
export type Draft = { source: Source; period: Period };
export type FilterId = "period" | "source";

export const SOURCES: readonly Source[] = ["all", "challenges", "play", "rr"];
export const PERIODS: readonly Period[] = ["lifetime", "year", "quarter", "month"];
/** The board with nothing applied: every source, all time. */
export const NO_FILTERS: Draft = { source: "all", period: "lifetime" };

/** The filters that are not the unfiltered default: each one counts once, however it is changed. */
export function activeFilters(q: Pick<Query, "source" | "period">): FilterId[] {
  const out: FilterId[] = [];
  if (q.period !== NO_FILTERS.period) out.push("period");
  if (q.source !== NO_FILTERS.source) out.push("source");
  return out;
}

/** The query after "Show results": a past period's key stays only while the period does, as it is the period's own. */
export function applyDraft(prev: Query, draft: Draft): Query {
  const keepKey = !!prev.key && prev.period === draft.period && draft.period !== "lifetime";
  return { source: draft.source, period: draft.period, ...(keepKey ? { key: prev.key } : {}) };
}

/** The query after "Clear": nothing applied, the current period. */
export function cleared(): Query {
  return { ...NO_FILTERS };
}

/** The list shows this many rows at first (the board has up to 200); "Show all" or "Jump to me" shows the rest. */
export const FIRST_ROWS = 50;

export function windowOf<T>(rows: readonly T[], expanded: boolean): { shown: T[]; hidden: number } {
  const shown = expanded ? [...rows] : rows.slice(0, FIRST_ROWS);
  return { shown, hidden: rows.length - shown.length };
}

type RowLike = { playerId: number };
type BoardLike<R extends RowLike> = { rows: readonly R[]; me: { id: number; visible: boolean; hiddenRank: number | null } };

/**
 * Where the viewer stands on this board, so their row is always something to show: on it (the row), hidden from it
 * by their own choice (only they see their rank), or not on it (no points here yet).
 */
export type MeState<R extends RowLike> = { kind: "listed"; row: R; index: number } | { kind: "hidden"; rank: number } | { kind: "unranked" };

export function meState<R extends RowLike>(b: BoardLike<R>): MeState<R> {
  const index = b.rows.findIndex((r) => r.playerId === b.me.id);
  if (index >= 0) return { kind: "listed", row: b.rows[index], index };
  if (!b.me.visible && b.me.hiddenRank) return { kind: "hidden", rank: b.me.hiddenRank };
  return { kind: "unranked" };
}

/** Whether the viewer's own row is shown apart, pinned: unless it is on the list and on screen, it is. */
export function needsPin(state: MeState<RowLike>, rowOnScreen: boolean): boolean {
  return state.kind !== "listed" || !rowOnScreen;
}
