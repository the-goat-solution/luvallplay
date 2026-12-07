// Reading ratings (build sheet item 2.1; design
// docs/plans/build-sheet/2.1-rating-persistence-design.md §1 "Privacy", §5).
// Nothing here computes a rating: it shows what the job stored.
//
// Who sees what:
// - a person always sees their own ratings and history (`myRatings`,
//   `myHistory`); history names the clubs and people of their own games, so
//   it is shown to them only;
// - a club's board lists only that club's active members who show on
//   leaderboards (club_members.leaderboard_visible and
//   players.leaderboard_visible), live accounts, with a counted game;
// - another member's rating (`memberRating`) only when they are on that board.
// The caller has checked the club has the `ratings` module on and that the
// viewer is an active member of it (lib/app-ratings.ts).
import {
  RATING_ALGO_VERSION,
  leaderboard,
  ratingInterval,
  reliability,
  type RatingDiscipline,
  type Reliability,
} from "@luvallplay/core/rating";
import { DISPLAY_NAME_SQL } from "@luvallplay/core/stats-periods";
import type { Db } from "../polls/store.ts";

type Row = Record<string, unknown>;

export type RatingView = {
  discipline: RatingDiscipline;
  /** Rounded to whole points: the doubles stay in the database. */
  rating: number;
  rd: number;
  /** The 95% range, rating ± 2·RD. */
  low: number;
  high: number;
  reliability: Reliability;
  games: number;
  wins: number;
  losses: number;
  draws: number;
  lastPlayed: string | null;
};

const round = (n: number) => Math.round(n);

function view(r: Row): RatingView {
  const rating = Number(r.rating);
  const rd = Number(r.rd);
  const games = Number(r.games);
  const range = ratingInterval({ rating, rd });
  return {
    discipline: r.discipline as RatingDiscipline,
    rating: round(rating),
    rd: round(rd),
    low: round(range.low),
    high: round(range.high),
    reliability: reliability({ rd, games }),
    games,
    wins: Number(r.wins),
    losses: Number(r.losses),
    draws: Number(r.draws),
    lastPlayed: r.last_played ? String(r.last_played) : null,
  };
}

const RATING_COLUMNS = `r.discipline, r.rating, r.rd, r.games, r.wins, r.losses, r.draws, r.last_played::text AS last_played`;

/** Whether `playerId` shows on club `clubId`'s boards: an active member, live, visible on leaderboards. */
export const ON_BOARD = (club: string, who: string) =>
  `EXISTS (SELECT 1 FROM club_members cm JOIN players bp ON bp.id = cm.user_id
            WHERE cm.tenant_id = ${club} AND cm.user_id = ${who} AND cm.status = 'active'
              AND cm.leaderboard_visible AND bp.leaderboard_visible AND bp.deleted_at IS NULL)`;

export type BoardEntry = { rank: number; playerId: number; name: string; rating: number; rd: number; games: number; reliability: Reliability; you: boolean };
export type Board = { sport: string; discipline: RatingDiscipline; ranked: BoardEntry[]; provisional: BoardEntry[]; you: RatingView | null };

/** One club's board for a sport and discipline: ranked (settled) and provisional, plus the viewer's own rating. */
export async function clubBoard(db: Db, clubId: number, viewerId: number, sport: string, discipline: RatingDiscipline, today: string): Promise<Board> {
  const [rows, mine] = await Promise.all([
    db.query(
      `SELECT r.player_id, r.rating, r.rd, r.games, r.last_played::text AS last_played, ${DISPLAY_NAME_SQL} AS name
         FROM ratings r JOIN players p ON p.id = r.player_id
        WHERE r.sport = $2 AND r.discipline = $3 AND r.games > 0 AND ${ON_BOARD("$1", "r.player_id")}`,
      [clubId, sport, discipline],
    ),
    db.query(`SELECT ${RATING_COLUMNS} FROM ratings r WHERE r.player_id = $1 AND r.sport = $2 AND r.discipline = $3`, [viewerId, sport, discipline]),
  ]);
  const names = new Map(rows.rows.map((r: Row) => [Number(r.player_id), String(r.name ?? "").trim()]));
  const board = leaderboard(
    rows.rows.map((r: Row) => ({
      playerId: Number(r.player_id),
      rating: Number(r.rating),
      rd: Number(r.rd),
      games: Number(r.games),
      lastPlayed: String(r.last_played),
      optedIn: true,
      junior: false,
      city: null,
      country: null,
      birthYear: null,
      gender: null,
    })),
    { scope: "world" },
    { today },
  );
  const entry = (b: { rank: number; playerId: number; rating: number; rd: number; games: number }): BoardEntry => ({
    ...b,
    name: names.get(b.playerId) ?? "",
    reliability: reliability({ rd: b.rd, games: b.games }),
    you: b.playerId === viewerId,
  });
  return {
    sport,
    discipline,
    ranked: board.ranked.map(entry),
    provisional: board.provisional.map(entry),
    you: mine.rows[0] ? view(mine.rows[0]) : null,
  };
}

/** The viewer's own rating for one sport and discipline (null before their first counted game): shown on every board, whatever they opted in to. */
export async function ownRating(db: Db, viewerId: number, sport: string, discipline: RatingDiscipline): Promise<RatingView | null> {
  const r = await db.query(`SELECT ${RATING_COLUMNS} FROM ratings r WHERE r.player_id = $1 AND r.sport = $2 AND r.discipline = $3`, [viewerId, sport, discipline]);
  return r.rows[0] ? view(r.rows[0]) : null;
}

export type TrendPoint = { periodStart: string; rating: number };
export type MyRating = RatingView & { trend: TrendPoint[]; thisWeek: number };

/** The viewer's own ratings in a sport, one per discipline they have, with the last weeks' trend. */
export async function myRatings(db: Db, playerId: number, sport: string): Promise<MyRating[]> {
  const [rows, trend] = await Promise.all([
    db.query(`SELECT ${RATING_COLUMNS}, r.pending FROM ratings r WHERE r.player_id = $1 AND r.sport = $2 ORDER BY r.discipline`, [playerId, sport]),
    db.query(
      `SELECT discipline, period_start::text AS period_start, after_rating FROM (
         SELECT h.*, row_number() OVER (PARTITION BY h.discipline ORDER BY h.period DESC) AS n
           FROM rating_history h WHERE h.player_id = $1 AND h.sport = $2 AND h.algo_version = $3) t
        WHERE n <= 12 ORDER BY discipline, period_start`,
      [playerId, sport, RATING_ALGO_VERSION],
    ),
  ]);
  return rows.rows.map((r: Row) => {
    const pending = Array.isArray(r.pending) ? (r.pending as { games?: unknown[] }[]) : [];
    return {
      ...view(r),
      trend: trend.rows.filter((t: Row) => t.discipline === r.discipline).map((t: Row) => ({ periodStart: String(t.period_start), rating: round(Number(t.after_rating)) })),
      thisWeek: pending.reduce((n, w) => n + (Array.isArray(w.games) ? w.games.length : 0), 0),
    };
  });
}

type StoredGame = { matchId: string; clubId: number; date: string; partnerIds: number[]; opponentIds: number[]; oppRating: number; oppRd: number; expected: number; score: number; points: number };
type StoredWeek = { period: number; periodStart: string; idleWeeks: number; before: { rating: number; rd: number }; after: { rating: number; rd: number }; games: StoredGame[] };

export type HistoryPerson = { name: string | null };
export type HistoryGame = { date: string; partners: HistoryPerson[]; opponents: HistoryPerson[]; expected: number; result: "win" | "loss" | "draw"; points: number };
export type HistoryWeek = { periodStart: string; idleWeeks: number; before: number; after: number; change: number; games: HistoryGame[] };
export type History = { discipline: RatingDiscipline; weeks: HistoryWeek[]; pending: HistoryWeek[]; nextBefore: string | null };

export const HISTORY_PAGE = 20;

/**
 * The viewer's own rated weeks, newest first: frozen weeks (a page of
 * HISTORY_PAGE, older ones with `before`, a week's start date), and this
 * week's, still open. Each game names the people in it (a deleted account is
 * null: "a former player"); no club is named.
 */
export async function myHistory(db: Db, playerId: number, sport: string, discipline: RatingDiscipline, before: string | null): Promise<History> {
  const [weeks, current] = await Promise.all([
    db.query(
      `SELECT period, period_start::text AS period_start, idle_weeks, before_rating, before_rd, after_rating, after_rd, games
         FROM rating_history
        WHERE player_id = $1 AND sport = $2 AND discipline = $3 AND algo_version = $4 AND ($5::date IS NULL OR period_start < $5::date)
        ORDER BY period DESC LIMIT ${HISTORY_PAGE + 1}`,
      [playerId, sport, discipline, RATING_ALGO_VERSION, before],
    ),
    db.query(`SELECT pending FROM ratings WHERE player_id = $1 AND sport = $2 AND discipline = $3`, [playerId, sport, discipline]),
  ]);
  const frozen: StoredWeek[] = weeks.rows.slice(0, HISTORY_PAGE).map((r: Row) => ({
    period: Number(r.period),
    periodStart: String(r.period_start),
    idleWeeks: Number(r.idle_weeks),
    before: { rating: Number(r.before_rating), rd: Number(r.before_rd) },
    after: { rating: Number(r.after_rating), rd: Number(r.after_rd) },
    games: Array.isArray(r.games) ? (r.games as StoredGame[]) : [],
  }));
  const pendingRaw = current.rows[0]?.pending;
  const open: StoredWeek[] = Array.isArray(pendingRaw) ? [...(pendingRaw as StoredWeek[])].sort((a, b) => b.period - a.period) : [];

  const ids = [...new Set([...frozen, ...open].flatMap((w) => w.games.flatMap((g) => [...(g.partnerIds ?? []), ...(g.opponentIds ?? [])])))];
  const names = new Map<number, string>();
  if (ids.length > 0) {
    const found = (await db.query(`SELECT p.id, ${DISPLAY_NAME_SQL} AS name FROM players p WHERE p.id = ANY($1::int[]) AND p.deleted_at IS NULL`, [ids])).rows;
    for (const r of found) {
      const name = String(r.name ?? "").trim();
      if (name) names.set(Number(r.id), name);
    }
  }
  const person = (id: number): HistoryPerson => ({ name: names.get(Number(id)) ?? null });
  const shape = (w: StoredWeek): HistoryWeek => ({
    periodStart: w.periodStart,
    idleWeeks: w.idleWeeks,
    before: round(w.before.rating),
    after: round(w.after.rating),
    change: Math.round((w.after.rating - w.before.rating) * 10) / 10,
    games: w.games.map((g) => ({
      date: String(g.date),
      partners: (g.partnerIds ?? []).map(person),
      opponents: (g.opponentIds ?? []).map(person),
      // A chance, 0 to 1, to two decimals (not money).
      expected: Number(Number(g.expected).toFixed(2)),
      result: g.score === 1 ? "win" : g.score === 0 ? "loss" : "draw",
      points: Math.round(Number(g.points) * 10) / 10,
    })),
  });
  const more = weeks.rows.length > HISTORY_PAGE;
  return { discipline, weeks: frozen.map(shape), pending: open.map(shape), nextBefore: more && frozen.length > 0 ? frozen[frozen.length - 1].periodStart : null };
}

/**
 * Another member's ratings in a sport: only when they show on this club's
 * board (or it is the viewer). null otherwise, exactly as for nobody.
 */
export async function memberRating(db: Db, clubId: number, viewerId: number, targetId: number, sport: string): Promise<{ name: string; ratings: RatingView[] } | null> {
  const who = (
    await db.query(
      `SELECT ${DISPLAY_NAME_SQL} AS name FROM players p
        WHERE p.id = $2 AND p.deleted_at IS NULL AND ($2 = $3 OR ${ON_BOARD("$1", "p.id")})`,
      [clubId, targetId, viewerId],
    )
  ).rows[0];
  if (!who) return null;
  const rows = (await db.query(`SELECT ${RATING_COLUMNS} FROM ratings r WHERE r.player_id = $1 AND r.sport = $2 AND r.games > 0 ORDER BY r.discipline`, [targetId, sport])).rows;
  return { name: String(who.name ?? "").trim(), ratings: rows.map(view) };
}
