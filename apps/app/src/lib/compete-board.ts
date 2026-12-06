// The Compete tab's board (build sheet N1, behind lib/nav-flag.ts): which filters are applied, what the Filters sheet
// changes, how much of the list shows, and where the viewer's own row is. Pure rules (tests/compete-board.test.ts);
// screens/compete follows them. The board's query is the address's (lib/board-search.ts): filters are never kept
// anywhere else, so a shared link opens the same board and Clear is "the address without a query".

export type Source = "all" | "challenges" | "play" | "rr";
export type Period = "month" | "quarter" | "year" | "lifetime";
/** What the board is ranked by: Wolf Points (the default) or skill ratings (item 2.2: a sport and a format, no period). */
export type Ranking = "points" | "rating";
export type Discipline = "doubles" | "singles";
/**
 * The board asked for. `by`, `sport` and `discipline` are left out at their defaults (points; the club's own sport;
 * doubles), so a query that has none is today's board.
 */
export type Query = { source: Source; period: Period; key?: string; by?: Ranking; sport?: string; discipline?: Discipline };
/**
 * What the Filters sheet edits: a ranking, then its own filters: a period (its past key is kept only while the period
 * stays) and a points source, or a format and a sport.
 */
export type Draft = { source: Source; period: Period; by?: Ranking; sport?: string; discipline?: Discipline };
export type FilterId = "by" | "period" | "source" | "discipline" | "sport";

export const SOURCES: readonly Source[] = ["all", "challenges", "play", "rr"];
export const PERIODS: readonly Period[] = ["lifetime", "year", "quarter", "month"];
/** The board with nothing applied: every source, all time. */
export const NO_FILTERS: Draft = { source: "all", period: "lifetime" };

export const DISCIPLINES: readonly Discipline[] = ["doubles", "singles"];

/** The filters that are not the unfiltered default: each one counts once, however it is changed. A ranking's own filters count only for it. */
export function activeFilters(q: Pick<Query, "source" | "period" | "by" | "sport" | "discipline">): FilterId[] {
  const out: FilterId[] = [];
  if (q.by === "rating") {
    out.push("by");
    if (q.discipline && q.discipline !== "doubles") out.push("discipline");
    if (q.sport) out.push("sport");
    return out;
  }
  if (q.period !== NO_FILTERS.period) out.push("period");
  if (q.source !== NO_FILTERS.source) out.push("source");
  return out;
}

/**
 * The query after "Show results": a past period's key stays only while the period does, as it is the period's own. A
 * rating board has no period or points source, so they go back to their defaults (the address then holds neither).
 */
export function applyDraft(prev: Query, draft: Draft): Query {
  if (draft.by === "rating") {
    return {
      ...NO_FILTERS,
      by: "rating",
      ...(draft.discipline && draft.discipline !== "doubles" ? { discipline: draft.discipline } : {}),
      ...(draft.sport ? { sport: draft.sport } : {}),
    };
  }
  const keepKey = !!prev.key && !prev.by && prev.period === draft.period && draft.period !== "lifetime";
  return { source: draft.source, period: draft.period, ...(keepKey ? { key: prev.key } : {}) };
}

/**
 * The sports a club's board can be asked for: its own list (the config's names), as the ratings' endpoints name them
 * (lower case, hyphens), no repeats. The Filters sheet offers the choice only with two or more.
 */
export function sportOptions(sports: readonly string[] | null | undefined): string[] {
  const out: string[] = [];
  for (const s of sports ?? []) {
    const slug = s.trim().toLowerCase().replace(/[\s_]+/g, "-");
    if (/^[a-z][a-z-]{1,39}$/.test(slug) && !out.includes(slug)) out.push(slug);
  }
  return out;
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

export type RatingEntry = { playerId: number; you: boolean };

/**
 * Where the viewer stands on a rating board: in the ranked list, in the list still settling (no rank yet), not shown
 * on it although they have a rating (they hide from boards), or with no rating yet. Each is something to show.
 */
export type RatingMe<E extends RatingEntry> = { kind: "ranked" | "settling"; entry: E } | { kind: "not_shown"; rating: number } | { kind: "unrated" };

export function ratingMe<E extends RatingEntry>(b: { ranked: readonly E[]; provisional: readonly E[]; you: { rating: number } | null }): RatingMe<E> {
  const ranked = b.ranked.find((e) => e.you);
  if (ranked) return { kind: "ranked", entry: ranked };
  const settling = b.provisional.find((e) => e.you);
  if (settling) return { kind: "settling", entry: settling };
  return b.you ? { kind: "not_shown", rating: b.you.rating } : { kind: "unrated" };
}
