// The shapes the tracker reads from its server (the same on the website and
// in the players' app): a challenge's set-up and stats already saved.
export type MatchPlayer = { id: number; name: string; avatarUrl?: string | null };
/** A side: a pair in doubles, one player in singles. */
export type MatchTeam = { name: string; players: [MatchPlayer, MatchPlayer] | [MatchPlayer] };
export type MatchSetup = {
  challengeId: number;
  status: string;
  /**
   * What is being played. The tracker picks doubles or singles from this (the
   * teams' sizes agree with it); older servers leave it out and the team sizes
   * decide (`modeOfTeams`).
   */
  format?: "doubles" | "singles";
  teams: [MatchTeam, MatchTeam];
  score: { posting: number | null; accepting: number | null } | null;
};
export type SavedPlayerStats = { playerId: number; hits: number; distance: number; topSpeed: number };
export type SavedMatchStats = {
  challengeId: number;
  mode: "live" | "upload";
  duration: number;
  rallies: number;
  longestRally: number;
  avgRallyShots: number;
  fastestShotKmh: number | null;
  /** Four players in doubles (posting pair, then accepting pair); two in singles (posting, accepting). */
  players: SavedPlayerStats[];
  auto?: { quality: number; accepted: number; inferred: number; predicted: number; estimated: number; plusMinus: number };
  recordedBy: { id: number; name: string };
  recordedAt: string;
};
