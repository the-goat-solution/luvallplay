// Rating persistence, stage 2 (build sheet item 2.1; design
// docs/plans/build-sheet/2.1-rating-persistence-design.md §2, §4): one sport
// and discipline's ratings rebuilt from the ledger.
//
// The model: ratings and rating_history are DERIVED. Every rebuild replays
// the whole ledger of that sport and discipline (`replayRatings`, pure, in
// packages/core) and writes only what differs. So:
// - a game moves ratings exactly once, however often it is confirmed or the
//   job is run: the ledger holds it once (its id is the primary key), and a
//   rebuild of an unchanged ledger writes nothing;
// - two rebuilds at once can't interleave: each holds a transaction-scoped
//   advisory lock for its sport and discipline, and the second then finds
//   nothing to write;
// - a game that stops counting after it moved ratings (voided, disputed) is
//   excluded from the ledger, and the next rebuild recomputes every week from
//   then on without it: no reverse delta, nothing to get out of step. A frozen
//   week's history is rewritten in that case (the design kept it until a
//   versioned replay; we chose a recompute so a stored rating always equals
//   the replay, see the report for item 2.1);
// - the stored values are always what `replayRatings` gives for the stored
//   ledger and seeds, which `auditRatings` checks.
//
// Seeds: a person's row is made when their first game is ledgered, seeded
// from their sport profile's level (`seedFromLevel`; 1500 / 350 with none),
// and the seed is never changed afterwards. A deleted account gets no row
// (its games still count for the others, from the default seed).
//
// Notifications: none. Ratings change only when a result counts, and the
// people in that game are already told (match-result notices, item 1.5); the
// design has no rating notice (docs/NOTIFICATIONS.md, "Skill ratings").
import {
  RATING_ALGO_VERSION,
  oldestOpenPeriod,
  periodStart,
  ratingDrift,
  replayRatings,
  type LedgerMatch,
  type RatedWeek,
  type RatingDiscipline,
  type RatingDrift,
  type ReplayedRating,
} from "@luvallplay/core/rating";
import { seedFromLevel } from "@luvallplay/core/player-profile";
import type { Db } from "../polls/store.ts";

type TxClient = Db & { release(destroy?: Error | boolean): void };
export type TxDb = Db & { connect(): Promise<TxClient> };
type Row = Record<string, unknown>;

export type Rebuild = {
  sport: string;
  discipline: RatingDiscipline;
  /** Ledger games replayed. */
  games: number;
  seeded: number;
  updated: number;
  reset: number;
  history: { written: number; removed: number };
  rejected: number;
};

/** Today's date (UTC) as YYYY-MM-DD: which weeks are frozen. A week's games are fixed by stage 1 in the club's own time zone. */
export const utcToday = (): string => new Date().toISOString().slice(0, 10);

async function inTransaction<T>(db: TxDb, fn: (tx: Db) => Promise<T>): Promise<T> {
  if (typeof db.connect !== "function") throw new Error("ratings: the database must give a connection (connect()).");
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const out = await fn(client);
    const done = (await client.query("COMMIT")) as { command?: string };
    if (done.command === "ROLLBACK") throw new Error("ratings: the transaction didn't commit.");
    return out;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

const ints = (v: unknown): number[] => (Array.isArray(v) ? v.map(Number) : []);

/** The ledger of one sport and discipline: every game that counts. */
export async function loadLedger(db: Db, sport: string, discipline: RatingDiscipline): Promise<LedgerMatch[]> {
  const rows = (
    await db.query(
      `SELECT match_id, source, club_id, sport, played_on::text AS played_on, side_a, side_b, winner, rated_period
         FROM rating_matches WHERE sport = $1 AND discipline = $2 AND excluded_at IS NULL`,
      [sport, discipline],
    )
  ).rows;
  return rows.map((r: Row) => ({
    id: String(r.match_id),
    source: r.source as LedgerMatch["source"],
    sport: String(r.sport),
    clubId: Number(r.club_id),
    date: String(r.played_on),
    sideA: ints(r.side_a),
    sideB: ints(r.side_b),
    winner: r.winner as LedgerMatch["winner"],
    period: Number(r.rated_period),
  }));
}

/** The frozen seeds of everyone with a row in this sport and discipline. */
async function loadSeeds(db: Db, sport: string, discipline: RatingDiscipline) {
  const rows = (await db.query(`SELECT player_id, seed_rating, seed_rd, seed_volatility FROM ratings WHERE sport = $1 AND discipline = $2`, [sport, discipline])).rows;
  return new Map(rows.map((r: Row) => [Number(r.player_id), { rating: Number(r.seed_rating), rd: Number(r.seed_rd), volatility: Number(r.seed_volatility) }]));
}

/** A row, seeded from the level, for each live account in the ledger without one. The seed is frozen from here on. */
async function seedNewPlayers(db: Db, sport: string, discipline: RatingDiscipline, ledger: readonly LedgerMatch[], known: ReadonlySet<number>): Promise<number> {
  const ids = [...new Set(ledger.flatMap((m) => [...m.sideA, ...m.sideB]))].filter((id) => !known.has(id));
  if (ids.length === 0) return 0;
  const found = (
    await db.query(
      `SELECT p.id, sp.level FROM players p
         LEFT JOIN player_sport_profiles sp ON sp.player_id = p.id AND sp.sport = $2
        WHERE p.id = ANY($1::int[]) AND p.deleted_at IS NULL`,
      [ids, sport],
    )
  ).rows;
  if (found.length === 0) return 0;
  const seeds = found.map((r: Row) => {
    const s = seedFromLevel(r.level);
    return { player_id: Number(r.id), rating: s.rating, rd: s.rd, volatility: s.volatility, level: s.level, source: s.source };
  });
  const done = await db.query(
    `INSERT INTO ratings (player_id, sport, discipline, rating, rd, volatility, seed_rating, seed_rd, seed_volatility, seed_level, seed_source, algo_version)
     SELECT x.player_id, $2, $3, x.rating, x.rd, x.volatility, x.rating, x.rd, x.volatility, x.level, x.source, $4
       FROM jsonb_to_recordset($1::jsonb) AS x(player_id integer, rating double precision, rd double precision, volatility double precision, level text, source text)
     ON CONFLICT (player_id, sport, discipline) DO NOTHING
     RETURNING player_id`,
    [JSON.stringify(seeds), sport, discipline, RATING_ALGO_VERSION],
  );
  return done.rows.length;
}

/** A week as stored: "pending" and the history's games column carry the same shape. */
function weekJson(w: RatedWeek) {
  return {
    period: w.period,
    periodStart: periodStart(w.period),
    idleWeeks: w.idleWeeks,
    before: w.before,
    after: w.after,
    games: w.games,
  };
}

/**
 * Rebuilds one sport and discipline from its ledger, in one transaction under
 * its advisory lock. Writes only rows whose values differ, so a second run
 * over the same ledger writes nothing. `today` decides which weeks have frozen
 * (history) and which are still open (pending).
 */
export async function rebuildRatings(db: TxDb, sport: string, discipline: RatingDiscipline, today: string = utcToday()): Promise<Rebuild> {
  return inTransaction(db, async (tx) => {
    await tx.query(`SELECT pg_advisory_xact_lock(hashtext('ratings:' || $1 || ':' || $2))`, [sport, discipline]);
    const ledger = await loadLedger(tx, sport, discipline);
    const before = await loadSeeds(tx, sport, discipline);
    const seeded = await seedNewPlayers(tx, sport, discipline, ledger, new Set(before.keys()));
    const seeds = seeded > 0 ? await loadSeeds(tx, sport, discipline) : before;

    const replay = replayRatings(ledger, { sport, discipline, seeds });
    if (replay.rejected.length > 0) {
      await tx.query(
        `UPDATE rating_matches m SET excluded_at = now(), excluded_reason = left('replay:' || x.reason, 40)
           FROM jsonb_to_recordset($1::jsonb) AS x(match_id text, reason text)
          WHERE m.match_id = x.match_id AND m.excluded_at IS NULL`,
        [JSON.stringify(replay.rejected.map((r) => ({ match_id: r.matchId, reason: r.reason })))],
      );
    }

    // Only people with a row (live accounts) are stored.
    const open = oldestOpenPeriod(today);
    const pending = new Map<number, ReturnType<typeof weekJson>[]>();
    const frozen: Row[] = [];
    for (const w of replay.weeks) {
      if (!seeds.has(w.playerId)) continue;
      if (w.period >= open) {
        const list = pending.get(w.playerId) ?? [];
        list.push(weekJson(w));
        pending.set(w.playerId, list);
      } else {
        frozen.push({
          player_id: w.playerId,
          period: w.period,
          period_start: periodStart(w.period),
          idle_weeks: w.idleWeeks,
          before_rating: w.before.rating,
          before_rd: w.before.rd,
          before_volatility: w.before.volatility,
          after_rating: w.after.rating,
          after_rd: w.after.rd,
          after_volatility: w.after.volatility,
          games: w.games,
        });
      }
    }
    const current = [...replay.ratings.values()]
      .filter((r: ReplayedRating) => seeds.has(r.playerId))
      .map((r) => ({
        player_id: r.playerId,
        rating: r.rating,
        rd: r.rd,
        volatility: r.volatility,
        games: r.games,
        wins: r.wins,
        losses: r.losses,
        draws: r.draws,
        last_played: r.lastPlayed,
        last_period: r.lastPeriod,
        pending: pending.get(r.playerId) ?? null,
      }));

    const updated = current.length === 0 ? 0 : (
      await tx.query(
        `UPDATE ratings t SET rating = x.rating, rd = x.rd, volatility = x.volatility, games = x.games, wins = x.wins, losses = x.losses,
                draws = x.draws, last_played = x.last_played::date, last_period = x.last_period, pending = x.pending, algo_version = $3, updated_at = now()
           FROM jsonb_to_recordset($4::jsonb) AS x(player_id integer, rating double precision, rd double precision, volatility double precision,
                games integer, wins integer, losses integer, draws integer, last_played text, last_period integer, pending jsonb)
          WHERE t.player_id = x.player_id AND t.sport = $1 AND t.discipline = $2
            AND (t.rating, t.rd, t.volatility, t.games, t.wins, t.losses, t.draws, t.last_played, t.last_period, t.pending, t.algo_version)
                IS DISTINCT FROM (x.rating, x.rd, x.volatility, x.games, x.wins, x.losses, x.draws, x.last_played::date, x.last_period, x.pending, $3::smallint)
         RETURNING t.player_id`,
        [sport, discipline, RATING_ALGO_VERSION, JSON.stringify(current)],
      )
    ).rows.length;

    // Someone whose every game stopped counting goes back to their seed.
    const reset = (
      await tx.query(
        `UPDATE ratings SET rating = seed_rating, rd = seed_rd, volatility = seed_volatility, games = 0, wins = 0, losses = 0, draws = 0,
                last_played = NULL, last_period = NULL, pending = NULL, algo_version = $3, updated_at = now()
          WHERE sport = $1 AND discipline = $2 AND NOT (player_id = ANY($4::int[]))
            AND (games <> 0 OR rating <> seed_rating OR rd <> seed_rd OR volatility <> seed_volatility OR pending IS NOT NULL)
         RETURNING player_id`,
        [sport, discipline, RATING_ALGO_VERSION, current.map((r) => r.player_id)],
      )
    ).rows.length;

    const written = frozen.length === 0 ? 0 : (
      await tx.query(
        `INSERT INTO rating_history AS h (player_id, sport, discipline, algo_version, period, period_start, idle_weeks,
                before_rating, before_rd, before_volatility, after_rating, after_rd, after_volatility, games)
         SELECT x.player_id, $1, $2, $3, x.period, x.period_start::date, x.idle_weeks,
                x.before_rating, x.before_rd, x.before_volatility, x.after_rating, x.after_rd, x.after_volatility, x.games
           FROM jsonb_to_recordset($4::jsonb) AS x(player_id integer, period integer, period_start text, idle_weeks integer,
                before_rating double precision, before_rd double precision, before_volatility double precision,
                after_rating double precision, after_rd double precision, after_volatility double precision, games jsonb)
         ON CONFLICT (player_id, sport, discipline, algo_version, period) DO UPDATE SET
                idle_weeks = EXCLUDED.idle_weeks, before_rating = EXCLUDED.before_rating, before_rd = EXCLUDED.before_rd,
                before_volatility = EXCLUDED.before_volatility, after_rating = EXCLUDED.after_rating, after_rd = EXCLUDED.after_rd,
                after_volatility = EXCLUDED.after_volatility, games = EXCLUDED.games, updated_at = now()
          WHERE (h.idle_weeks, h.before_rating, h.before_rd, h.before_volatility, h.after_rating, h.after_rd, h.after_volatility, h.games)
                IS DISTINCT FROM (EXCLUDED.idle_weeks, EXCLUDED.before_rating, EXCLUDED.before_rd, EXCLUDED.before_volatility,
                EXCLUDED.after_rating, EXCLUDED.after_rd, EXCLUDED.after_volatility, EXCLUDED.games)
         RETURNING h.player_id`,
        [sport, discipline, RATING_ALGO_VERSION, JSON.stringify(frozen)],
      )
    ).rows.length;

    // History the replay no longer has (a game in that week stopped counting, or the week is open again).
    const removed = (
      await tx.query(
        `DELETE FROM rating_history h
          WHERE h.sport = $1 AND h.discipline = $2 AND h.algo_version = $3
            AND NOT EXISTS (SELECT 1 FROM jsonb_to_recordset($4::jsonb) AS x(player_id integer, period integer)
                             WHERE x.player_id = h.player_id AND x.period = h.period)
         RETURNING h.player_id`,
        [sport, discipline, RATING_ALGO_VERSION, JSON.stringify(frozen.map((f) => ({ player_id: f.player_id, period: f.period })))],
      )
    ).rows.length;

    return { sport, discipline, games: ledger.length, seeded, updated, reset, history: { written, removed }, rejected: replay.rejected.length };
  });
}

/** Every sport and discipline the ledger has a game in. */
export async function ledgerGroups(db: Db): Promise<{ sport: string; discipline: RatingDiscipline }[]> {
  const rows = (await db.query(`SELECT DISTINCT sport, discipline FROM rating_matches ORDER BY sport, discipline`)).rows;
  return rows.map((r: Row) => ({ sport: String(r.sport), discipline: r.discipline as RatingDiscipline }));
}

/**
 * The audit: the stored ratings of one sport and discipline against a fresh
 * replay of the stored ledger and seeds. Empty when they agree (exactly: the
 * job stores the replay's doubles as they are).
 */
export async function auditRatings(db: Db, sport: string, discipline: RatingDiscipline, tolerance = 0): Promise<RatingDrift[]> {
  const [ledger, seeds, stored] = await Promise.all([
    loadLedger(db, sport, discipline),
    loadSeeds(db, sport, discipline),
    db.query(`SELECT player_id, rating, rd, volatility, games FROM ratings WHERE sport = $1 AND discipline = $2`, [sport, discipline]),
  ]);
  const replay = replayRatings(ledger, { sport, discipline, seeds });
  const live = new Map([...replay.ratings].filter(([id]) => seeds.has(id)));
  return ratingDrift(
    stored.rows.map((r: Row) => ({ playerId: Number(r.player_id), rating: Number(r.rating), rd: Number(r.rd), volatility: Number(r.volatility), games: Number(r.games) })),
    live,
    tolerance,
  );
}
