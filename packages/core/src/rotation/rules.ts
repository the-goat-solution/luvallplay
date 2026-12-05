// Rotating-partner social nights (3-week build sheet item 2.3; module
// `round-robin`): the pure rules. Sport-neutral on purpose: a "game" here is
// whatever the club plays, up to a fixed number of points.
//
// The model every format shares (Americano; Mexicano from item 2.6; King of the
// Court from item 2.7):
//   event -> rounds -> matches -> side scores -> standings
// An event has a `format`. Americano plans every round before the first ball
// is hit (schedule.ts); Mexicano plans round N+1 from the standings after
// round N (mexicano.ts); King of the Court plans round N+1 from how round N was
// won and lost (king.ts: winners up a court, losers down). All use the same
// rounds, matches and scores underneath. Standings (standings.ts, and
// kingStandings in king.ts for King of the Court) are computed from the stored
// scores and nothing else.
//
// Social results never move ratings: ratings read only validated competitive
// games (docs/plans/build-sheet/2.1-rating-persistence-design.md). A rotation
// match has its own tables and is never offered to the rating job.
export const ROTATION_FORMATS = ["americano", "mexicano", "king_of_court"] as const;
export type RotationFormat = (typeof ROTATION_FORMATS)[number];

/** Formats an admin can run: Americano plans every round up front (schedule.ts); Mexicano plans each round from the table after the last (mexicano.ts); King of the Court plans each round from the wins and losses of the last (king.ts). */
export const RUNNABLE_FORMATS: readonly RotationFormat[] = ["americano", "mexicano", "king_of_court"];

/** Formats whose rounds after the first are made one at a time, from the scores so far, when the admin starts them (so a night can also be extended). */
export function plansEachRound(format: string): boolean {
  return format === "mexicano" || format === "king_of_court";
}

/** draft: being set up (rounds may be planned, nobody told); live: a round has started; finished; cancelled. */
export const ROTATION_STATUSES = ["draft", "live", "finished", "cancelled"] as const;
export type RotationStatus = (typeof ROTATION_STATUSES)[number];

/** pending: planned, not started; live: its players are playing; done: every match has a score. */
export const ROUND_STATUSES = ["pending", "live", "done"] as const;
export type RoundStatus = (typeof ROUND_STATUSES)[number];

export const ROTATION_LIMITS = {
  minPlayers: 4,
  maxPlayers: 48,
  minCourts: 1,
  maxCourts: 12,
  minRounds: 1,
  maxRounds: 40,
  minPoints: 4,
  maxPoints: 99,
  title: 80,
} as const;

/** Whole numbers only; never a fraction, a string or NaN. */
const whole = (v: unknown, min: number, max: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

/** Courts that can be used with this many players: four to a court. */
export function courtsInUse(players: number, courts: number): number {
  return Math.max(0, Math.min(courts, Math.floor(players / 4)));
}

/** Players sitting out each round (more players than four to a court). */
export function sitOutsPerRound(players: number, courts: number): number {
  return players - 4 * courtsInUse(players, courts);
}

/**
 * Rounds when the admin hasn't chosen: enough that, with everyone on court, each
 * player can partner every other once (n - 1 for an even count, n for an odd
 * one, where each player also sits one round out).
 */
export function defaultRounds(players: number): number {
  const n = Math.max(players, ROTATION_LIMITS.minPlayers);
  return Math.min(ROTATION_LIMITS.maxRounds, n % 2 === 0 ? n - 1 : n);
}

export type SetupInput = { title?: unknown; players?: unknown; courts?: unknown; pointsPerMatch?: unknown; rounds?: unknown };
export type SetupError = "title_required" | "title_too_long" | "players_invalid" | "courts_invalid" | "points_invalid" | "rounds_invalid";
export type Setup = { title: string; players: number; courts: number; pointsPerMatch: number; rounds: number };

/**
 * An event's set-up as it is saved, or the first thing wrong with it. `players`
 * is the head count (the people are picked separately). Rounds default to
 * `defaultRounds`.
 */
export function checkSetup(input: SetupInput): { ok: true; value: Setup } | { ok: false; code: SetupError } {
  const title = typeof input.title === "string" ? input.title.trim().replace(/\s+/g, " ") : "";
  if (!title) return { ok: false, code: "title_required" };
  if ([...title].length > ROTATION_LIMITS.title) return { ok: false, code: "title_too_long" };
  const L = ROTATION_LIMITS;
  if (!whole(input.players, L.minPlayers, L.maxPlayers)) return { ok: false, code: "players_invalid" };
  if (!whole(input.courts, L.minCourts, L.maxCourts)) return { ok: false, code: "courts_invalid" };
  if (!whole(input.pointsPerMatch, L.minPoints, L.maxPoints)) return { ok: false, code: "points_invalid" };
  const rounds = input.rounds === undefined || input.rounds === null ? defaultRounds(input.players) : input.rounds;
  if (!whole(rounds, L.minRounds, L.maxRounds)) return { ok: false, code: "rounds_invalid" };
  return { ok: true, value: { title, players: input.players, courts: input.courts, pointsPerMatch: input.pointsPerMatch, rounds } };
}

export type ScoreError = "score_invalid" | "total_mismatch";

/**
 * One match's two side scores. Every match is played to a fixed total of
 * points between the two sides (the event's points per match), so the sides'
 * scores are whole numbers that add up to it: 15 and 9 of 24. A tie is fine
 * (12 and 12).
 */
export function checkScore(a: unknown, b: unknown, pointsPerMatch: number): { ok: true } | { ok: false; code: ScoreError } {
  if (!whole(a, 0, pointsPerMatch) || !whole(b, 0, pointsPerMatch)) return { ok: false, code: "score_invalid" };
  return a + b === pointsPerMatch ? { ok: true } : { ok: false, code: "total_mismatch" };
}

/** Whether a round is finished: it has matches and every one has a score. */
export function roundDone(scored: number, matches: number): boolean {
  return matches > 0 && scored === matches;
}
