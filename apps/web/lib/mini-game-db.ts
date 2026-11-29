import { sql } from "./database";
import {
  DEFAULT_ROUNDS,
  TEAM_LOCK_DAYS,
  isLegacyDraw,
  isValidScore,
  legacyMatches,
  roundFinished,
  roundsOf,
  type LegacyTeam,
  type Match,
  type MiniGameState,
  type Score,
} from "./mini-game";
import { LEGACY_ROSTER, MIN_PLAYERS, byName, drawRound, type DrawPlayer } from "./mini-game-roster";
import { getMiniGameSetup, rememberTiers, setupSummary } from "./mini-game-setup";
import { storeDrawResults } from "./stats-db";

/**
 * What a draw whose partners rotate keeps in its "teams" column: tonight's
 * players with their tiers (server only), how many rounds, and the mini
 * game day they came from.
 */
export type RotatingDrawInfo = { format: "rotating"; date: string | null; rounds: number; players: DrawPlayer[] };

type DrawRow = {
  id: number;
  /** Fixed-teams draws: their teams. Rotating draws: RotatingDrawInfo. */
  teams: LegacyTeam[] | RotatingDrawInfo | [];
  matches: unknown[];
  created_at: Date;
  locked_until: Date;
};

/** A rotating draw's players, tiers and rounds. (A draw stored with no info had the 16 regulars and 6 rounds.) */
function rotatingInfo(draw: DrawRow): RotatingDrawInfo {
  if (!Array.isArray(draw.teams) && draw.teams?.format === "rotating") return draw.teams;
  return { format: "rotating", date: null, rounds: DEFAULT_ROUNDS, players: LEGACY_ROSTER };
}

/**
 * Retires a draw once its one-week lock has run out, so the page goes back
 * to the pre-draw screen and a new draw can be made. Archived draws (and
 * their scores) stay in the database as history.
 */
async function archiveExpiredDraw(): Promise<void> {
  await sql`
    UPDATE mini_game_draws
    SET archived_at = NOW()
    WHERE archived_at IS NULL AND locked_until <= NOW();
  `;
}

async function activeDraw(): Promise<DrawRow | null> {
  await archiveExpiredDraw();
  const { rows } = await sql<DrawRow>`
    SELECT id, teams, matches, created_at, locked_until
    FROM mini_game_draws
    WHERE archived_at IS NULL
    LIMIT 1;
  `;
  return rows[0] ?? null;
}

async function scoresOf(drawId: number): Promise<Record<string, Score>> {
  const { rows } = await sql<{ match_id: string; score_a: number; score_b: number }>`
    SELECT match_id, score_a, score_b FROM mini_game_scores WHERE draw_id = ${drawId};
  `;
  const scores: Record<string, Score> = {};
  for (const r of rows) scores[r.match_id] = { a: r.score_a, b: r.score_b };
  return scores;
}

/**
 * Once every game of the latest round has a score, draws the next round
 * (new partners for everyone) until the night's rounds are all drawn. Two
 * last scores locked in at the same moment can't both add a round: the
 * update only goes through if the games are still the ones it was drawn
 * from. Returns the draw's games as they now stand.
 */
async function advanceRounds(draw: DrawRow, scores: Record<string, Score>): Promise<Match[]> {
  if (isLegacyDraw(draw.matches)) return legacyMatches(draw.teams as LegacyTeam[], draw.matches);
  const info = rotatingInfo(draw);
  let matches = draw.matches as Match[];
  const drawn = roundsOf(matches).length;
  if (drawn >= info.rounds || !roundFinished(matches, scores)) return matches;

  const next = [...matches, ...drawRound({ players: info.players, history: matches, round: drawn + 1 })];
  const { rows } = await sql`
    UPDATE mini_game_draws SET matches = ${JSON.stringify(next)}::jsonb
    WHERE id = ${draw.id} AND archived_at IS NULL AND jsonb_array_length(matches) = ${matches.length}
    RETURNING id;
  `;
  if (rows.length) return next;
  // Someone else drew it first: use theirs.
  const { rows: fresh } = await sql<{ matches: Match[] }>`SELECT matches FROM mini_game_draws WHERE id = ${draw.id};`;
  matches = fresh[0]?.matches ?? matches;
  return matches;
}

export async function getMiniGameState(): Promise<MiniGameState> {
  const draw = await activeDraw();
  if (!draw) {
    const setup = await getMiniGameSetup();
    return { players: setup.players.map((p) => p.name).sort(byName), setup: setupSummary(setup), draw: null };
  }

  const scores = await scoresOf(draw.id);
  // Normally the round is drawn when its last score goes in; this catches
  // a draw that didn't happen then (e.g. a dropped connection).
  const matches = await advanceRounds(draw, scores);
  const legacy = isLegacyDraw(draw.matches);
  const info = legacy ? null : rotatingInfo(draw);
  const perRound = roundsOf(matches)[0]?.[1].length ?? 0;
  const players = info ? info.players.map((p) => p.name) : (draw.teams as LegacyTeam[]).flatMap((t) => t.players);

  return {
    players: players.sort(byName),
    setup: null,
    draw: {
      id: draw.id,
      matches,
      totalMatches: info ? perRound * info.rounds : matches.length,
      totalRounds: info ? info.rounds : roundsOf(matches).length,
      scores,
      createdAt: new Date(draw.created_at).toISOString(),
      lockedUntil: new Date(draw.locked_until).toISOString(),
    },
  };
}

export type CreateDrawResult = "ok" | "exists" | "too-few";

/**
 * Starts tonight's round robin with the players, tiers and rounds from the
 * mini game day (see mini-game-setup.ts), drawing round 1, unless a live
 * draw already exists (then it is left alone). The tiers used are
 * remembered for next time.
 */
export async function createDraw(): Promise<CreateDrawResult> {
  await archiveExpiredDraw();
  const setup = await getMiniGameSetup();
  if (setup.players.length < MIN_PLAYERS) return "too-few";
  const players: DrawPlayer[] = setup.players.map((p) => ({ name: p.name, tier: p.tier }));
  const info: RotatingDrawInfo = { format: "rotating", date: setup.date, rounds: setup.rounds, players };
  const matches = drawRound({ players, history: [], round: 1 });
  try {
    await sql`
      INSERT INTO mini_game_draws (teams, matches, locked_until)
      VALUES (
        ${JSON.stringify(info)}::jsonb,
        ${JSON.stringify(matches)}::jsonb,
        NOW() + make_interval(days => ${TEAM_LOCK_DAYS})
      );
    `;
  } catch (err) {
    if ((err as { code?: string }).code !== "23505") throw err;
    return "exists";
  }
  const tiers: Record<string, 1 | 2> = {};
  for (const p of setup.players) if (p.email) tiers[p.email] = p.tier;
  if (Object.keys(tiers).length) await rememberTiers(tiers, null).catch((err) => console.error("[mini-game] tiers not remembered:", err));
  return "ok";
}

/** The live draw's mini game day and whether it is running (for Admin → Play days). */
export async function activeDrawDate(): Promise<{ running: boolean; date: string | null }> {
  const draw = await activeDraw();
  if (!draw || isLegacyDraw(draw.matches)) return { running: Boolean(draw), date: null };
  return { running: true, date: rotatingInfo(draw).date };
}

export type LockScoreResult = "ok" | "already-locked" | "stale-draw" | "invalid";

/**
 * Records a final score. Once stored it can never be changed. The round's
 * last score draws the next round.
 */
export async function lockScore(
  drawId: number,
  matchId: string,
  a: number,
  b: number,
): Promise<LockScoreResult> {
  if (!isValidScore(a, b)) return "invalid";
  const draw = await activeDraw();
  if (!draw || draw.id !== drawId) return "stale-draw";
  if (!(draw.matches as { id: string }[]).some((m) => m.id === matchId)) return "invalid";

  const { rows } = await sql`
    INSERT INTO mini_game_scores (draw_id, match_id, score_a, score_b)
    VALUES (${drawId}, ${matchId}, ${a}, ${b})
    ON CONFLICT (draw_id, match_id) DO NOTHING
    RETURNING match_id;
  `;
  if (!rows.length) return "already-locked";
  await advanceRounds(draw, await scoresOf(drawId));
  // Keep each player's round robin result (and attendance) up to date for
  // the Player tab and the leaderboard. Best effort.
  await storeDrawResults(drawId).catch((err) => console.error("[mini-game] results not stored:", err));
  return "ok";
}

