// A query's state as a page shows it (docs/design/loading-states.md): its skeleton for the first load only
// (useSkeleton, lib/skeleton-timing.ts), and an error that stays an error while the query tries again.
// Its own module, so the first screen's code doesn't carry it.

/** What these need of a query (TanStack's result). */
export type Loadable = { data?: unknown; isError: boolean; errorUpdateCount: number; failureCount: number };

/**
 * No data, and the query has failed (just now, or before: it is trying again). TanStack puts a query without data
 * back to pending, its error cleared, on every new try (a poll, a retry, Try again), so `isError` alone would bring
 * the page's skeleton back each time and the page would flash. Failed stays failed until data comes.
 */
export const failed = (q: Loadable): boolean => q.data === undefined && (q.isError || q.errorUpdateCount > 0);

/**
 * Still on its first load: no data and never failed (what a page's skeleton waits for). `optional`, for a part the
 * page can show without (the Me page's rank card): a first try that failed ends the wait too, without its retries.
 */
export const firstLoad = (q: Loadable, optional = false): boolean => q.data === undefined && !failed(q) && !(optional && q.failureCount > 0);
