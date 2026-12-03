// Rating persistence (3-week build sheet item 2.1; design:
// docs/plans/build-sheet/2.1-rating-persistence-design.md). Pure: the job in
// apps/web/lib/ratings stores what these compute and never computes a rating
// itself, so the stored ratings can always be rebuilt, and audited, from the
// ledger of verified matches alone.
//
// - `replayRatings` rebuilds every rating of one sport and discipline from the
//   ledger, the frozen seeds and the Glicko-2 options. Same input, same output,
//   to the last bit: matches are taken in (rated period, id) order and a
//   repeated id counts once.
// - A match counts in its RATED period: the week it was played in, or, when it
//   was verified after that week froze, the oldest week still open
//   (`ratedPeriodFor`). So a late confirmation never rewrites a settled week:
//   it lands in the open one.
// - A week FREEZES once the club's date is two days past its Sunday
//   (`oldestOpenPeriod`): 48 hours for late confirmations. Frozen weeks are the
//   rating history; the open week(s) are shown as "this week", provisional.
// - A seed (`seedFromLevel` in ../player-profile.ts) starts the week before the
//   player's first counted game, so idle weeks between onboarding and that game
//   never widen it. Afterwards each whole week a player sits out widens RD
//   (`idleRating`); the rating itself never decays (build sheet: no decay in v1).
// - `explainPeriod` splits one week's change into one line per game, for "why
//   did my rating move?".
// - `reliability` maps RD and games to the low / medium / high badge.

import { DEFAULT_RATING, GLICKO2_SCALE, newRating, updateRating, type GameResult, type Glicko2Options, type Opponent, type Rating, type Score } from "./glicko2.ts";
import { isProvisional } from "./boards.ts";
import type { VerifiedMatch } from "./matches.ts";
import { idleRating, periodOf, periodStart, virtualOpponent } from "./periods.ts";

/** Bumped when the maths or its options change; every stored row says which version made it. */
export const RATING_ALGO_VERSION = 1;

/** Ratings are kept per sport and discipline. Mixed counts as doubles in v1; teams of three or more aren't rated. */
export const RATING_DISCIPLINES = ["singles", "doubles"] as const;
export type RatingDiscipline = (typeof RATING_DISCIPLINES)[number];

/** The discipline a game is rated in, from its sides' sizes: 1 v 1 singles, 2 v 2 doubles, anything else none. */
export function disciplineOfSides(sideA: number, sideB: number): RatingDiscipline | null {
  if (sideA === 1 && sideB === 1) return "singles";
  if (sideA === 2 && sideB === 2) return "doubles";
  return null;
}

// ── Weeks: open and frozen ─────────────────────────────────────────────────

/** Days after a week's Sunday during which it stays open for late confirmations. */
export const FREEZE_GRACE_DAYS = 2;

function dayIndex(date: string): number {
  return Math.round(Date.parse(`${date}T00:00:00Z`) / 86_400_000);
}

/** The oldest rating period still open on `today` (the club's local date): last week until Tuesday, then this week. */
export function oldestOpenPeriod(today: string): number {
  const p = periodOf(today);
  return dayIndex(today) - dayIndex(periodStart(p)) < FREEZE_GRACE_DAYS ? p - 1 : p;
}

/** The period a match counts in, verified on `today`: its own week, or the oldest open one when its week has frozen. */
export function ratedPeriodFor(playedOn: string, today: string): number {
  return Math.max(periodOf(playedOn), oldestOpenPeriod(today));
}

// ── Reliability ────────────────────────────────────────────────────────────

export type Reliability = "low" | "medium" | "high";

/** RD at or below this is "high": ±2·RD ≤ 150, one onboarding level step. */
export const RELIABILITY_HIGH_RD = 75;

/** Low is exactly "provisional, unranked" (fewer than 5 games or RD over 110); high is RD ≤ 75; medium in between. */
export function reliability(r: { rd: number; games: number }): Reliability {
  if (isProvisional(r)) return "low";
  return r.rd <= RELIABILITY_HIGH_RD ? "high" : "medium";
}

// ── Why a rating moved ─────────────────────────────────────────────────────

export type ExplainedGame = { opponent: Opponent; score: Score; expected: number; points: number };

/**
 * One rating period for one player, with its change split into one part per
 * game. Glicko-2's change is φ′²·Σ g(φⱼ)(sⱼ − Eⱼ) (scaled), so each game's
 * part is the change times its share of that sum: the parts add up to the
 * change exactly, also when `maxChange` clamped it (pro rata).
 */
export function explainPeriod(before: Rating, results: readonly GameResult[], options: Glicko2Options = {}): { after: Rating; games: ExplainedGame[] } {
  const after = updateRating(before, results, options);
  const mu = (before.rating - DEFAULT_RATING) / GLICKO2_SCALE;
  const parts = results.map(({ opponent, score }) => {
    const phiJ = opponent.rd / GLICKO2_SCALE;
    const gJ = 1 / Math.sqrt(1 + (3 * phiJ * phiJ) / (Math.PI * Math.PI));
    const expected = 1 / (1 + Math.exp(-gJ * (mu - (opponent.rating - DEFAULT_RATING) / GLICKO2_SCALE)));
    return { opponent, score, expected, weight: gJ * (score - expected) };
  });
  const sum = parts.reduce((s, p) => s + p.weight, 0);
  const change = after.rating - before.rating;
  return { after, games: parts.map(({ weight, ...p }) => ({ ...p, points: sum === 0 ? 0 : (change * weight) / sum })) };
}

// ── Replay ─────────────────────────────────────────────────────────────────

/** A ledgered match: a verified match and the period it counts in. */
export type LedgerMatch = VerifiedMatch & { period: number };

/** One game in a player's week, as the "why" screen shows it. */
export type GameLine = {
  matchId: string;
  clubId: number;
  date: string;
  partnerIds: number[];
  opponentIds: number[];
  /** The virtual opponent the player met (see periods.ts). */
  oppRating: number;
  oppRd: number;
  /** The chance the player's side was given, before the game. */
  expected: number;
  score: Score;
  /** This game's share of the week's change. */
  points: number;
};

/** One player's rated week. */
export type RatedWeek = {
  playerId: number;
  period: number;
  /** Whole weeks sat out since the last rated week (each widened RD). */
  idleWeeks: number;
  /** The rating as the week began (after the idle weeks), and as it ended. */
  before: Rating;
  after: Rating;
  games: GameLine[];
};

export type ReplayedRating = Rating & {
  playerId: number;
  games: number;
  wins: number;
  losses: number;
  draws: number;
  /** The day of the latest game that counted. */
  lastPlayed: string;
  /** The latest period that counted. */
  lastPeriod: number;
};

export type RejectReason = "wrong_sport" | "wrong_discipline" | "bad_players" | "bad_period" | "bad_date" | "bad_winner";
export type Rejected = { matchId: string; reason: RejectReason };

export type ReplayInput = {
  sport: string;
  discipline: RatingDiscipline;
  /** The frozen seed of each player who has one; anyone else starts at Glicko-2's new rating. */
  seeds?: ReadonlyMap<number, Rating>;
  options?: Glicko2Options;
};

export type ReplayResult = {
  ratings: Map<number, ReplayedRating>;
  /** Every player's rated weeks, by period then player. */
  weeks: RatedWeek[];
  /** Ledger entries that can't be rated (never thrown: the job marks them excluded). */
  rejected: Rejected[];
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const isId = (v: unknown) => typeof v === "number" && Number.isInteger(v) && v > 0;

function checkMatch(m: LedgerMatch, input: ReplayInput): RejectReason | null {
  if (m.sport !== input.sport) return "wrong_sport";
  if (!Array.isArray(m.sideA) || !Array.isArray(m.sideB) || ![...m.sideA, ...m.sideB].every(isId)) return "bad_players";
  // Nobody plays themselves, and nobody is listed twice (a merge of two accounts can make that).
  if (new Set([...m.sideA, ...m.sideB]).size !== m.sideA.length + m.sideB.length) return "bad_players";
  if (disciplineOfSides(m.sideA.length, m.sideB.length) !== input.discipline) return "wrong_discipline";
  if (!Number.isInteger(m.period)) return "bad_period";
  if (typeof m.date !== "string" || !ISO_DATE.test(m.date)) return "bad_date";
  // A match never counts before the week it was played in.
  try {
    if (m.period < periodOf(m.date)) return "bad_period";
  } catch {
    return "bad_date";
  }
  if (m.winner !== "a" && m.winner !== "b" && m.winner !== "draw") return "bad_winner";
  return null;
}

type State = ReplayedRating;

/**
 * Rebuilds every rating of one sport and discipline from its ledger. Pure and
 * deterministic: the same ledger, seeds and options always give the same
 * numbers, whatever order the ledger is in.
 */
export function replayRatings(ledger: readonly LedgerMatch[], input: ReplayInput): ReplayResult {
  const options = input.options ?? {};
  const rejected: Rejected[] = [];
  const seen = new Set<string>();
  const valid: LedgerMatch[] = [];
  for (const m of [...ledger].sort((a, b) => a.period - b.period || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    if (seen.has(m.id)) continue;
    seen.add(m.id);
    const reason = checkMatch(m, input);
    if (reason) rejected.push({ matchId: m.id, reason });
    else valid.push(m);
  }

  const state = new Map<number, State>();
  const weeks: RatedWeek[] = [];
  let i = 0;
  while (i < valid.length) {
    const period = valid[i].period;
    const games: LedgerMatch[] = [];
    while (i < valid.length && valid[i].period === period) games.push(valid[i++]);

    // Everyone's rating as the week begins.
    const before = new Map<number, { rating: Rating; idleWeeks: number }>();
    const standing = (id: number): Rating => {
      let b = before.get(id);
      if (!b) {
        const known = state.get(id);
        const seed = input.seeds?.get(id) ?? newRating();
        b = known
          ? { rating: idleRating(known, period, options), idleWeeks: Math.max(0, period - known.lastPeriod - 1) }
          : { rating: { rating: seed.rating, rd: seed.rd, volatility: seed.volatility }, idleWeeks: 0 };
        before.set(id, b);
      }
      return b.rating;
    };

    const results = new Map<number, { results: GameResult[]; lines: Omit<GameLine, "points">[] }>();
    const record = (id: number, opponent: Opponent, score: Score, m: LedgerMatch, partnerIds: number[], opponentIds: number[]) => {
      let entry = results.get(id);
      if (!entry) results.set(id, (entry = { results: [], lines: [] }));
      entry.results.push({ opponent, score });
      entry.lines.push({ matchId: m.id, clubId: m.clubId, date: m.date, partnerIds, opponentIds, oppRating: opponent.rating, oppRd: opponent.rd, expected: 0, score });
    };
    for (const m of games) {
      const scoreA: Score = m.winner === "a" ? 1 : m.winner === "b" ? 0 : 0.5;
      const scoreB = (1 - scoreA) as Score;
      const a = m.sideA.map(standing);
      const b = m.sideB.map(standing);
      m.sideA.forEach((id, k) => record(id, virtualOpponent(a[k], a.filter((_, j) => j !== k), b), scoreA, m, m.sideA.filter((x) => x !== id), [...m.sideB]));
      m.sideB.forEach((id, k) => record(id, virtualOpponent(b[k], b.filter((_, j) => j !== k), a), scoreB, m, m.sideB.filter((x) => x !== id), [...m.sideA]));
    }

    for (const id of [...results.keys()].sort((x, y) => x - y)) {
      const { results: played, lines } = results.get(id)!;
      const start = before.get(id)!;
      const { after, games: parts } = explainPeriod(start.rating, played, options);
      const known = state.get(id);
      let wins = known?.wins ?? 0;
      let losses = known?.losses ?? 0;
      let draws = known?.draws ?? 0;
      let lastPlayed = known?.lastPlayed ?? lines[0].date;
      for (const l of lines) {
        if (l.score === 1) wins++;
        else if (l.score === 0) losses++;
        else draws++;
        if (l.date > lastPlayed) lastPlayed = l.date;
      }
      state.set(id, { playerId: id, ...after, games: (known?.games ?? 0) + played.length, wins, losses, draws, lastPlayed, lastPeriod: period });
      weeks.push({
        playerId: id,
        period,
        idleWeeks: start.idleWeeks,
        before: { ...start.rating },
        after,
        games: lines.map((l, k) => ({ ...l, expected: parts[k].expected, points: parts[k].points })),
      });
    }
  }
  return { ratings: state, weeks, rejected };
}

// ── Audit ──────────────────────────────────────────────────────────────────

export type StoredRating = Rating & { playerId: number; games: number };
export type RatingDrift = { playerId: number; stored: StoredRating | null; replayed: ReplayedRating | null };

/**
 * Where stored ratings differ from a replay (nothing when they agree). A
 * stored player the replay has no games for must have none either.
 */
export function ratingDrift(stored: readonly StoredRating[], replayed: ReadonlyMap<number, ReplayedRating>, tolerance = 0): RatingDrift[] {
  const out: RatingDrift[] = [];
  const byId = new Map(stored.map((s) => [s.playerId, s]));
  const close = (x: number, y: number) => Math.abs(x - y) <= tolerance;
  for (const id of new Set([...byId.keys(), ...replayed.keys()])) {
    const s = byId.get(id) ?? null;
    const r = replayed.get(id) ?? null;
    if (!r) {
      if (s && s.games !== 0) out.push({ playerId: id, stored: s, replayed: null });
      continue;
    }
    if (!s || s.games !== r.games || !close(s.rating, r.rating) || !close(s.rd, r.rd) || !close(s.volatility, r.volatility)) out.push({ playerId: id, stored: s, replayed: r });
  }
  return out.sort((a, b) => a.playerId - b.playerId);
}
