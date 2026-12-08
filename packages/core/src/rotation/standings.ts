// Standings of a rotation event, computed from the stored side scores and
// nothing else (never stored, so a corrected score corrects the table).
//
// Each player is credited with their own side's points. Ranked by total points
// scored; ties by wins, then by point difference; players still level share a
// rank and are listed in the order they were given (the event's own player
// order), so the table is the same every time it is built.
// Only scored matches count; a match with no score yet adds nothing.
// Format-neutral: Mexicano (item 2.6) pairs from this same table.
import type { PlayerId } from "./schedule.ts";

export type ScoredMatch<P extends PlayerId = PlayerId> = {
  a: readonly [P, P];
  b: readonly [P, P];
  /** Null until the match has a score. */
  scoreA: number | null;
  scoreB: number | null;
};

export type StandingRow<P extends PlayerId = PlayerId> = {
  player: P;
  /** 1 for the leader; players level on points, wins and difference share a rank (1, 2, 2, 4). */
  rank: number;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  pointsFor: number;
  pointsAgainst: number;
  diff: number;
};

/** The table, best first. `players` is everyone in the event, so a player who hasn't played yet is listed. */
export function standings<P extends PlayerId>(players: readonly P[], matches: readonly ScoredMatch<P>[]): StandingRow<P>[] {
  const rows = new Map<P, StandingRow<P>>(players.map((p) => [p, { player: p, rank: 0, played: 0, wins: 0, draws: 0, losses: 0, pointsFor: 0, pointsAgainst: 0, diff: 0 }]));
  for (const m of matches) {
    if (m.scoreA === null || m.scoreB === null) continue;
    const sides: [readonly [P, P], number, number][] = [
      [m.a, m.scoreA, m.scoreB],
      [m.b, m.scoreB, m.scoreA],
    ];
    for (const [side, own, other] of sides) {
      for (const p of side) {
        const r = rows.get(p);
        if (!r) continue; // someone not in the event: never counted
        r.played += 1;
        r.pointsFor += own;
        r.pointsAgainst += other;
        if (own > other) r.wins += 1;
        else if (own === other) r.draws += 1;
        else r.losses += 1;
      }
    }
  }
  const order = new Map(players.map((p, i) => [p, i]));
  const list = [...rows.values()].map((r) => ({ ...r, diff: r.pointsFor - r.pointsAgainst }));
  list.sort((x, y) => y.pointsFor - x.pointsFor || y.wins - x.wins || y.diff - x.diff || order.get(x.player)! - order.get(y.player)!);
  let prev: StandingRow<P> | null = null;
  list.forEach((r, i) => {
    const level: boolean = prev !== null && prev.pointsFor === r.pointsFor && prev.wins === r.wins && prev.diff === r.diff;
    r.rank = level && prev ? prev.rank : i + 1;
    prev = r;
  });
  return list;
}
