// The weekly recap (build sheet item 2.5): what a club did this week, as a
// structured value. Pure: the caller reads the ledger, the week's rating lines
// and the open poll, and says who may be named; nothing here reads a database,
// the clock or a person's settings.
//
// What the recap says:
// - how many validated games counted this week (everyone's, as a number);
// - up to three notable games: the biggest upsets, a win that the ratings gave
//   the winning side a small chance of. Only games whose every player may be
//   named;
// - the top three movers: the largest rating gains of the week;
// - the biggest climb: the largest rise in place on the club's ranked board;
// - the link to the club's open availability poll, if there is one.
//
// Who may be named (`eligible`, decided by the caller): an active member who
// shows on the club's leaderboard (not opted out of ranking), a live account
// with Community in this club, not banned there and not suspended. Juniors
// have no account, so they can never be in a game or a list. Per-viewer
// privacy (a block between two people) is applied when the recap is read, not
// here, because the recap is written once for the whole club.
//
// Provisional players (fewer than 5 games or an RD over 110: "low" reliability,
// as on the board, item 2.2) never appear as movers or as a climb. A rating
// that has not settled swings by hundreds of points on one game, which says
// nothing about how well someone played, and they have no place on the ranked
// board to climb from. The same rule keeps a newcomer's first week out of it.
//
// No games, no recap: with nothing to report the job writes nothing (a quiet
// "nothing happened" note every week would train people to ignore the post).
import { isProvisional, leaderboard, type BoardPlayer } from "../rating/boards.ts";
import type { RecapWeek } from "./week.ts";

/** A rating as it stood at one moment. */
export type RecapRating = { rating: number; rd: number; games: number };

export type RecapPlayer = {
  playerId: number;
  /**
   * Shows on the club's ranked board: an active member, a live account, not
   * opted out of leaderboards. Those, and only those, hold a place, so a person
   * who opted out never moves anyone's rank. Decided by the caller.
   */
  onBoard: boolean;
  /** May be named in the recap (see the top of the file; on the board, and in Community here). Decided by the caller. */
  eligible: boolean;
  /** At the start of the week. */
  before: RecapRating & { lastPlayed: string | null };
  /** At the end of the week (now). */
  after: RecapRating & { lastPlayed: string };
  /** Rated games this week. */
  weekGames: number;
};

export type RecapMatch = {
  id: string;
  sideA: readonly number[];
  sideB: readonly number[];
  winner: "a" | "b" | "draw";
};

/** What the ratings said the player's chance of the result was (0 to 1), one line per person per game. */
export type RecapLine = { playerId: number; matchId: string; expected: number };

export type RecapPollRef = { id: number; title: string };

export type RecapInput = {
  week: RecapWeek;
  /** The validated games counted in this week (the ledger rows, not excluded). One entry per game. */
  matches: readonly RecapMatch[];
  /** The ranked board's players: everyone in the club with a rating in the week's sport and discipline. */
  players: readonly RecapPlayer[];
  lines: readonly RecapLine[];
  /**
   * People who may be named but are not in `players`: those on the club's board
   * in the club's other discipline. They take part in the week's games, so a
   * game they played can be notable, but they hold no place on this board.
   */
  alsoNamed?: readonly number[];
  /** The club's open availability poll, if any. */
  poll?: RecapPollRef | null;
};

export type NotableMatch = {
  matchId: string;
  winners: number[];
  losers: number[];
  /** The winning side's chance of winning beforehand, whole percent. */
  chance: number;
};

export type Mover = { playerId: number; before: number; after: number; change: number };
export type Climb = { playerId: number; from: number; to: number; places: number };

export type Recap = {
  week: RecapWeek;
  matches: number;
  notable: NotableMatch[];
  movers: Mover[];
  climb: Climb | null;
  poll: RecapPollRef | null;
};

export const RECAP_NOTABLE_MAX = 3;
export const RECAP_MOVERS_MAX = 3;
/** Whole percent (a chance of 0 to 1 is shown as a percentage). */
const PERCENT = 100;

/** A win counts as an upset when the ratings gave the winners this chance or less. */
export const UPSET_MAX_CHANCE = 0.4;

const round = Math.round;

function notableMatches(input: RecapInput, eligible: ReadonlySet<number>): NotableMatch[] {
  const byMatch = new Map<string, Map<number, number>>();
  for (const l of input.lines) {
    let m = byMatch.get(l.matchId);
    if (!m) byMatch.set(l.matchId, (m = new Map()));
    m.set(l.playerId, l.expected);
  }
  const out: NotableMatch[] = [];
  const seen = new Set<string>();
  for (const m of input.matches) {
    if (seen.has(m.id)) continue;
    seen.add(m.id);
    if (m.winner === "draw") continue;
    const winners = m.winner === "a" ? m.sideA : m.sideB;
    const losers = m.winner === "a" ? m.sideB : m.sideA;
    // One person left out of the recap's rules keeps the whole game out of the lists.
    if (![...winners, ...losers].every((id) => eligible.has(id))) continue;
    const expected = winners.map((id) => byMatch.get(m.id)?.get(id)).filter((e): e is number => typeof e === "number" && Number.isFinite(e));
    if (expected.length === 0) continue;
    const chance = expected.reduce((s, e) => s + e, 0) / expected.length;
    if (chance > UPSET_MAX_CHANCE) continue;
    out.push({ matchId: m.id, winners: [...winners].sort((a, b) => a - b), losers: [...losers].sort((a, b) => a - b), chance: round(chance * PERCENT) });
  }
  // Longest odds first; the id keeps a tie in a fixed order.
  out.sort((a, b) => a.chance - b.chance || a.matchId.localeCompare(b.matchId));
  return out.slice(0, RECAP_NOTABLE_MAX);
}

function moversOf(players: readonly RecapPlayer[]): Mover[] {
  const rows = players
    .filter((p) => p.eligible && p.onBoard && p.weekGames > 0 && !isProvisional(p.after))
    .map((p) => ({ p, before: round(p.before.rating), after: round(p.after.rating) }))
    .map((r) => ({ ...r, change: r.after - r.before }))
    .filter((r) => r.change >= 1);
  // On the shown whole points; a tie goes to the person who played more, then the steadier rating, then the lower id.
  rows.sort((a, b) => b.change - a.change || b.p.weekGames - a.p.weekGames || a.p.after.rd - b.p.after.rd || a.p.playerId - b.p.playerId);
  return rows.slice(0, RECAP_MOVERS_MAX).map((r) => ({ playerId: r.p.playerId, before: r.before, after: r.after, change: r.change }));
}

function climbOf(players: readonly RecapPlayer[], week: RecapWeek): Climb | null {
  const board = (at: "before" | "after"): Map<number, number> => {
    const boardPlayers: BoardPlayer[] = players
      .filter((p) => p.onBoard)
      .filter((p) => p[at].games > 0)
      .map((p) => ({
        playerId: p.playerId,
        rating: p[at].rating,
        rd: p[at].rd,
        games: p[at].games,
        lastPlayed: (at === "before" ? (p.before.lastPlayed ?? week.start) : p.after.lastPlayed) || week.start,
        optedIn: true,
        junior: false,
        city: null,
        country: null,
        birthYear: null,
        gender: null,
      }));
    return new Map(leaderboard(boardPlayers, { scope: "world" }, { today: week.end }).ranked.map((r) => [r.playerId, r.rank]));
  };
  const before = board("before");
  const after = board("after");
  let best: (Climb & { gain: number; games: number }) | null = null;
  for (const p of players) {
    if (!p.eligible || !p.onBoard) continue;
    const from = before.get(p.playerId);
    const to = after.get(p.playerId);
    // Ranked both before and after: a player who just settled has no place to climb from.
    if (from === undefined || to === undefined || p.weekGames <= 0) continue;
    const places = from - to;
    if (places < 1) continue;
    const gain = round(p.after.rating) - round(p.before.rating);
    const better = !best || places > best.places || (places === best.places && (gain > best.gain || (gain === best.gain && (p.weekGames > best.games || (p.weekGames === best.games && p.playerId < best.playerId)))));
    if (better) best = { playerId: p.playerId, from, to, places, gain, games: p.weekGames };
  }
  return best ? { playerId: best.playerId, from: best.from, to: best.to, places: best.places } : null;
}

/** The week's recap, or null when no validated game counted (nothing to post). */
export function buildRecap(input: RecapInput): Recap | null {
  const matches = new Set(input.matches.map((m) => m.id)).size;
  if (matches === 0) return null;
  const eligible = new Set([...input.players.filter((p) => p.eligible && p.onBoard).map((p) => p.playerId), ...(input.alsoNamed ?? [])]);
  return {
    week: input.week,
    matches,
    notable: notableMatches(input, eligible),
    movers: moversOf(input.players),
    climb: climbOf(input.players, input.week),
    poll: input.poll ?? null,
  };
}
