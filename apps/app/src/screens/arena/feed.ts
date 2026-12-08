// "Just happened" on the Arena: everyone's recent games, or only yours (the
// "Mine" filter: your games and your own rank-ups). The choice is kept on
// this device.
import type { KeyValue } from "../../lib/storage.ts";
import type { ArenaState } from "./data.ts";

export type FeedView = "all" | "mine";
export type FeedItem = ArenaState["feed"][number];

const KEY = "arena.feed";

export function readFeedView(storage: Pick<KeyValue, "get">): FeedView {
  return storage.get(KEY) === "mine" ? "mine" : "all";
}

export function saveFeedView(storage: Pick<KeyValue, "set">, view: FeedView): void {
  storage.set(KEY, view);
}

/** The feed to show: the board's, or yours (a board without `myFeed`, from an older server: your games out of the board's feed). */
export function feedFor(state: Pick<ArenaState, "feed"> & Partial<Pick<ArenaState, "myFeed">>, view: FeedView, meId: number | null): FeedItem[] {
  if (view === "all") return state.feed;
  if (state.myFeed) return state.myFeed;
  return state.feed.filter((f) => (f.kind === "result" ? [...f.winners.players, ...f.losers.players].some((p) => p.id === meId) : f.player.id === meId));
}

/** Did you win this game? null when you weren't in it. */
export function wonBy(f: FeedItem, meId: number | null): boolean | null {
  if (f.kind !== "result" || meId === null) return null;
  if (f.winners.players.some((p) => p.id === meId)) return true;
  return f.losers.players.some((p) => p.id === meId) ? false : null;
}
