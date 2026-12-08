// How often the Arena's board is fetched again while it is on screen (screens/arena/data.ts useArena).

export const POLL_MS = 5_000;
/** While the board is failing: a broken server isn't asked twelve times a minute, each time with its retries. */
export const POLL_FAILING_MS = 60_000;

/** The wait before the next fetch, from the query's state: slower while its last fetch failed (TanStack status "error"). */
export const pollEvery = (state: { status: string }): number => (state.status === "error" ? POLL_FAILING_MS : POLL_MS);
