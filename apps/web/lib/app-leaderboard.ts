// The players' app Leaderboard (/api/v1/app/clubs/{club}/leaderboard and
// /players/{id}): the website's points board and player card, from the same
// functions as app/profile/leaderboard and /api/arena/player/[id]. Anyone the
// viewer blocked in the club (or in Social) shows without their photo
// (lib/moderation/club-content.ts).
import type { QueryOf } from "@luvallplay/api/contract";
import { getPointsBoard, loadWorldCached } from "./arena-db";
import { clubClock } from "./club";
import { sql } from "./database";
import { getClubToday } from "./dates";
import { cachedBoard, selectBoard } from "./leaderboard-data";
import { hiddenFrom, hideOnBoard, hideOnCard } from "./moderation/club-content.ts";
import { playerCardFor } from "./player-card";
import type { Player } from "./player-db";

export async function pointsBoard(player: Player, clubId: number | null, q: QueryOf<"leaderboard.board">) {
  const sel = selectBoard(q, getClubToday(new Date(), await clubClock()).dateKey);
  // The cached board is everyone's: hidden photos are left out of a copy.
  const [board, hidden] = await Promise.all([cachedBoard(sel.source, sel.period, sel.range.key), hiddenFrom(sql, { clubId, viewerId: player.id })]);
  const rows = hideOnBoard(board, hidden.all);
  // Someone who hides sees only their own rank (the opt-out is respected).
  let hiddenRank: number | null = null;
  if (!player.leaderboardVisible) {
    const own = await getPointsBoard(sel.source, sel.range, player.id);
    hiddenRank = own.find((r) => r.playerId === player.id)?.rank ?? null;
  }
  const mine = (await loadWorldCached(10_000)).ranks.get(player.id);
  return {
    source: sel.source,
    period: sel.period,
    range: sel.range,
    prevKey: sel.prevKey,
    nextKey: sel.nextKey,
    isCurrent: sel.range.key === sel.current.key,
    rows,
    me: { id: player.id, visible: player.leaderboardVisible, hiddenRank, ladder: mine ? { index: mine.shown, wpTotal: mine.wpTotal } : null },
  };
}

/** One player's card. Blocked by the viewer: no photo, and `blocked`, so the card offers Unblock. */
export async function playerCard(viewerId: number, clubId: number | null, id: number) {
  const [card, hidden] = await Promise.all([loadWorldCached(5000).then((world) => playerCardFor(world, id, viewerId)), hiddenFrom(sql, { clubId, viewerId })]);
  return card ? hideOnCard(card, hidden) : null;
}
