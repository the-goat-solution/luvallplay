// The Arena's two feeds, as data: the club's recent results and rank-ups, and
// (for a signed-in player) their own. Pure: lib/arena-state.ts passes in the
// world and its chip and pair builders; no I/O, so it is unit-tested alone.
import { BOARD_FEED_RESULTS, BOARD_MINE_RESULTS } from "./arena-board-rules";
import type { ChallengeRow, World } from "./arena-db";
import type { FeedItem, PairView, PlayerChip } from "./arena-state";

export type FeedWorld = Pick<World, "challenges" | "results" | "statsFor" | "crownEvents">;

export function buildFeeds(
  world: FeedWorld,
  viewer: { id: number } | null,
  pairView: (pairId: number | null, players: readonly number[]) => PairView,
  chip: (id: number) => PlayerChip,
): { feed: FeedItem[]; myFeed: FeedItem[] } {
  // Newest first; the id breaks a tie, as the SQL's ORDER BY does.
  const completedAll = world.challenges
    .filter((c) => c.status === "completed" && c.acceptingPlayers)
    .sort((a, b) => (b.completedAt ?? "").localeCompare(a.completedAt ?? "") || b.id - a.id);
  const feedOf = (completed: ChallengeRow[], keep: (rankUpPlayer: number) => boolean): FeedItem[] => {
    const items: FeedItem[] = [];
    for (const c of completed) {
      const rs = world.results.filter((r) => r.challengeId === c.id);
      const w = rs.find((r) => r.won);
      if (!w) continue;
      const winnersPosting = c.postingPlayers.includes(w.playerId);
      const winners = winnersPosting ? pairView(c.postingPair, c.postingPlayers) : pairView(c.acceptingPair, c.acceptingPlayers!);
      const losers = winnersPosting ? pairView(c.acceptingPair, c.acceptingPlayers!) : pairView(c.postingPair, c.postingPlayers);
      const scoreW = winnersPosting ? c.scorePosting : c.scoreAccepting;
      const scoreL = winnersPosting ? c.scoreAccepting : c.scorePosting;
      const stickers: string[] = [];
      if (scoreW === 30 && scoreL === 29) stickers.push("golden_point");
      else if (scoreW !== null && scoreL !== null && scoreW >= 22 && scoreW - scoreL <= 2) stickers.push("nail_biter");
      if (w.giantKiller) stickers.push("giant_killer");
      const crownEvent = world.crownEvents.get(c.id);
      if (crownEvent) stickers.push(`crown_${crownEvent}`);
      items.push({ kind: "result", id: c.id, at: c.completedAt!, format: c.format ?? "doubles", winners, losers, scoreW, scoreL, retired: Boolean(c.retiredBy), stickers, hasStats: world.statsFor.has(c.id) });
      for (const r of rs) if (r.rankAfter > r.rankBefore && keep(r.playerId)) items.push({ kind: "rankup", at: c.completedAt!, player: chip(r.playerId), rank: r.rankAfter });
    }
    return items.sort((a, b) => b.at.localeCompare(a.at));
  };
  const feed = feedOf(completedAll.slice(0, BOARD_FEED_RESULTS), () => true);
  // Your games (either pair), and your own rank-ups from them.
  const myFeed = viewer
    ? feedOf(
        completedAll.filter((c) => c.postingPlayers.includes(viewer.id) || c.acceptingPlayers!.includes(viewer.id)).slice(0, BOARD_MINE_RESULTS),
        (playerId) => playerId === viewer.id,
      )
    : [];
  return { feed, myFeed };
}
