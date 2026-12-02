// What the Arena board shows, as data: lib/arena-state.ts builds the board
// with these, and lib/moderation/club-content.ts decides with the same ones
// whom a player "already sees" in the club (so blocking and the list of
// blocks can't reach anyone the board doesn't show). Pure: no I/O.

/** Challenges everyone sees: the open list and the live games. */
export const BOARD_STATUSES_FOR_EVERYONE = ["open", "live"] as const;
/** A player's own challenges under way ("mine"), seen by the two pairs in them. */
export const BOARD_STATUSES_FOR_PLAYERS = ["open", "accepted", "live", "awaiting", "disputed"] as const;
/** The feed: the most recent completed games (with an accepting pair), newest first. */
export const BOARD_FEED_RESULTS = 12;
/** "Mine" in the feed: a player's own most recent completed games (their opponents are named to them, as in the club's feed). */
export const BOARD_MINE_RESULTS = 12;
