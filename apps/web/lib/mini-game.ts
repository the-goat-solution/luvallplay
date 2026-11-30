// Three Wolves mini game: doubles round robin with partners redrawn every
// round. The players come from the mini game day's sign-ups. Each round every
// player gets a new partner from the other tier (tier 1 + tier 2) and a new
// pair to play, and a round's games run side by side on the courts; when the
// count isn't a multiple of 4, players take turns sitting a round out. A win is worth 2 points to each winner, a loss 0, and
// the standings count players, not teams. Shared by the page and the API;
// the tiered roster that drives the draw lives in mini-game-roster.ts and
// stays on the server.
//
// Draws made before partners rotated (fixed teams, every team meets every
// team) are still read: they show the same way, and their saved results stay
// team results (see stats-db.ts).

export const WIN_POINTS = 2;
export const LOSS_POINTS = 0;
export const TEAM_LOCK_DAYS = 7;
export const MAX_SCORE = 99;
/** Rounds (games per player) when an admin hasn't chosen: with 8 players per tier, nobody partners anyone twice. */
export const DEFAULT_ROUNDS = 6;
/** The most rounds an admin can choose for one night. */
export const MAX_ROUNDS = 15;

export type Pair = [string, string];

/** One game: who partners whom on each side. */
export type Match = {
  id: string;
  round: number;
  /** 1-based number in the overall running order. */
  number: number;
  a: Pair;
  b: Pair;
};

/** A confirmed, locked-in score. */
export type Score = { a: number; b: number };

/** Who tonight's round robin is for, before it starts (no tiers: those stay on the server). */
export type MiniGameSetupSummary = {
  /** The mini game day the players come from; null when it falls back to the regulars' list. */
  date: string | null;
  rounds: number;
  gamesPerRound: number;
  /** Players sitting out each round, when the count isn't a multiple of 4. */
  sittingOut: number;
};

/** State of the current draw as served by /api/mini-game. */
export type MiniGameState = {
  /** Tonight's players: the draw's once it's made, before that the ones it would use. */
  players: string[];
  setup: MiniGameSetupSummary | null;
  draw: {
    id: number;
    /** Games so far: a round's games appear once the round before it is finished. */
    matches: Match[];
    /** Games in the whole night, including rounds not drawn yet. */
    totalMatches: number;
    totalRounds: number;
    scores: Record<string, Score>;
    createdAt: string;
    lockedUntil: string;
  } | null;
};

/** Badminton has no draws: a valid score is two whole numbers that differ. */
export function isValidScore(a: number, b: number): boolean {
  return (
    Number.isInteger(a) &&
    Number.isInteger(b) &&
    a >= 0 &&
    b >= 0 &&
    a <= MAX_SCORE &&
    b <= MAX_SCORE &&
    a !== b
  );
}

export type MatchResult = { winner: Pair; loser: Pair; scoreA: number; scoreB: number };

export function matchResult(match: Match, score: Score | undefined): MatchResult | null {
  if (!score || !isValidScore(score.a, score.b)) return null;
  return {
    scoreA: score.a,
    scoreB: score.b,
    winner: score.a > score.b ? match.a : match.b,
    loser: score.a > score.b ? match.b : match.a,
  };
}

export function pairName(pair: Pair): string {
  return `${pair[0]} & ${pair[1]}`;
}

/** Rounds in order, each with its games. */
export function roundsOf(matches: Match[]): [number, Match[]][] {
  const map = new Map<number, Match[]>();
  for (const m of matches) map.set(m.round, [...(map.get(m.round) ?? []), m]);
  return [...map.entries()].sort(([x], [y]) => x - y);
}

/** The last round drawn, if every one of its games has a score. */
export function roundFinished(matches: Match[], scores: Record<string, Score>): boolean {
  const rounds = roundsOf(matches);
  const last = rounds[rounds.length - 1];
  return Boolean(last) && last[1].every((m) => scores[m.id]);
}

export type PlayerStanding = {
  name: string;
  played: number;
  won: number;
  lost: number;
  points: number;
  pointsFor: number;
  pointsAgainst: number;
  diff: number;
  /** Results in running order, most recent last. */
  form: ("W" | "L")[];
  /** 1-based; players level on points, difference and points scored share it. */
  place: number;
};

/**
 * Ranks players by: competition points, then rally-point difference, then
 * rally points scored. (Head-to-head doesn't fit: partners change every
 * round.) Players level on all three share a place; the list order between
 * them is alphabetical.
 */
export function computePlayerStandings(
  players: string[],
  matches: Match[],
  scores: Record<string, Score>,
): PlayerStanding[] {
  const byName = new Map<string, PlayerStanding>();
  const entry = (name: string) => {
    let s = byName.get(name);
    if (!s) {
      s = { name, played: 0, won: 0, lost: 0, points: 0, pointsFor: 0, pointsAgainst: 0, diff: 0, form: [], place: 0 };
      byName.set(name, s);
    }
    return s;
  };
  for (const name of players) entry(name);
  for (const m of matches) for (const name of [...m.a, ...m.b]) entry(name);

  for (const match of [...matches].sort((x, y) => x.number - y.number)) {
    const result = matchResult(match, scores[match.id]);
    if (!result) continue;
    const sides: [Pair, number, number][] = [
      [match.a, result.scoreA, result.scoreB],
      [match.b, result.scoreB, result.scoreA],
    ];
    for (const [pair, own, other] of sides) {
      const won = own > other;
      for (const name of pair) {
        const s = entry(name);
        s.played++;
        s.pointsFor += own;
        s.pointsAgainst += other;
        if (won) {
          s.won++;
          s.points += WIN_POINTS;
          s.form.push("W");
        } else {
          s.lost++;
          s.points += LOSS_POINTS;
          s.form.push("L");
        }
      }
    }
  }

  const standings = [...byName.values()];
  for (const s of standings) s.diff = s.pointsFor - s.pointsAgainst;
  const cmp = (x: PlayerStanding, y: PlayerStanding) => y.points - x.points || y.diff - x.diff || y.pointsFor - x.pointsFor;
  standings.sort((x, y) => cmp(x, y) || x.name.localeCompare(y.name, "vi"));
  standings.forEach((s, i) => {
    s.place = i > 0 && cmp(standings[i - 1], s) === 0 ? standings[i - 1].place : i + 1;
  });
  return standings;
}

// ---------------------------------------------------------------------------
// Draws made before partners rotated: fixed teams, every team meets every
// team once. Kept so their history reads (and recalculates) as it was.
// ---------------------------------------------------------------------------

export type LegacyTeam = { id: number; players: Pair };
export type LegacyMatch = { id: string; round: number; number: number; teamA: number; teamB: number };

/** True for a draw stored in the fixed-teams format. */
export function isLegacyDraw(matches: unknown[]): matches is LegacyMatch[] {
  return matches.length > 0 && typeof (matches[0] as LegacyMatch).teamA === "number";
}

/** A fixed-teams draw's games, with the teams' players filled in. */
export function legacyMatches(teams: LegacyTeam[], matches: LegacyMatch[]): Match[] {
  const byId = new Map(teams.map((t) => [t.id, t.players]));
  return matches.map((m) => ({ id: m.id, round: m.round, number: m.number, a: byId.get(m.teamA)!, b: byId.get(m.teamB)! }));
}

export type LegacyStanding = {
  team: LegacyTeam;
  played: number;
  won: number;
  lost: number;
  points: number;
  pointsFor: number;
  pointsAgainst: number;
  diff: number;
};

/**
 * Team standings of a fixed-teams draw, ranked as they were: competition
 * points, then head-to-head points among the tied teams, then rally-point
 * difference, then rally points scored.
 */
export function computeLegacyStandings(
  teams: LegacyTeam[],
  matches: LegacyMatch[],
  scores: Record<string, Score>,
): LegacyStanding[] {
  const byId = new Map<number, LegacyStanding>(
    teams.map((team) => [team.id, { team, played: 0, won: 0, lost: 0, points: 0, pointsFor: 0, pointsAgainst: 0, diff: 0 }]),
  );
  const results: { winner: number; loser: number }[] = [];

  for (const match of matches) {
    const score = scores[match.id];
    if (!score || !isValidScore(score.a, score.b)) continue;
    const winnerId = score.a > score.b ? match.teamA : match.teamB;
    const loserId = score.a > score.b ? match.teamB : match.teamA;
    results.push({ winner: winnerId, loser: loserId });
    const a = byId.get(match.teamA)!;
    const b = byId.get(match.teamB)!;
    a.played++;
    b.played++;
    a.pointsFor += score.a;
    a.pointsAgainst += score.b;
    b.pointsFor += score.b;
    b.pointsAgainst += score.a;
    byId.get(winnerId)!.won++;
    byId.get(winnerId)!.points += WIN_POINTS;
    byId.get(loserId)!.lost++;
    byId.get(loserId)!.points += LOSS_POINTS;
  }

  const standings = [...byId.values()];
  for (const s of standings) s.diff = s.pointsFor - s.pointsAgainst;

  const headToHead = (s: LegacyStanding, group: Set<number>) =>
    results.filter((r) => r.winner === s.team.id && group.has(r.loser)).length * WIN_POINTS;

  const groups = new Map<number, LegacyStanding[]>();
  for (const s of standings) groups.set(s.points, [...(groups.get(s.points) ?? []), s]);

  return [...groups.entries()]
    .sort(([a], [b]) => b - a)
    .flatMap(([, group]) => {
      const ids = new Set(group.map((s) => s.team.id));
      return group.sort(
        (x, y) =>
          headToHead(y, ids) - headToHead(x, ids) ||
          y.diff - x.diff ||
          y.pointsFor - x.pointsFor ||
          x.team.id - y.team.id,
      );
    });
}
