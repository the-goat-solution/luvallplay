// Rotating-partner social nights (build sheet item 2.3, module `round-robin`;
// tables from migration 0057). The rules are packages/core/src/rotation (the
// schedule, the score check, the standings); this file reads and writes the rows
// and asks the rules every time.
//
// The model: event -> rounds -> matches -> side scores -> standings, with a
// `format`. Americano plans every round when the night is saved. Mexicano
// (item 2.6) and King of the Court (item 2.7) plan only round 1 then (seeded);
// each later round is made from the scores so far (Mexicano: the table; King of
// the Court: who won and lost on which court), in the same transaction that
// starts it, once the one before is done, and stored in the same rows. Their
// rounds are rows without matches until then, which a player never sees (a round
// that has not started is not listed).
//
// Rules of this file:
// - Every query names the club (`clubId`, the deployment's club the caller
//   checked), and row-level security narrows it again under TENANT_SCOPE=enforce.
// - A night is set up, run and scored by a club admin (the callers check the
//   role; nothing here does). Players only read: a night they can see has
//   started (live or finished); a draft or cancelled night is not theirs to see.
// - A night moves one way: draft -> live (its first round starts) -> finished,
//   or draft -> cancelled. While it is a draft the admin can plan it again
//   (new players, courts, seed); once a round has started the plan is fixed.
// - Rounds start one at a time, in order, and only when the one before is done
//   (every match has a score). A start, a score and a finish each run in one
//   short transaction that locks the night's row first, so two admins tapping
//   at once can't start the same round twice or finish a night half scored.
// - Standings are never stored: they are computed from the stored scores
//   (core standings: points, then wins, then point difference), so a corrected
//   score corrects the table. Social results never move ratings: nothing in
//   the rating code reads these tables (tests/rotation.test.ts proves it).
// - Names: a person on a night is shown by name to a club admin, to themselves,
//   to everyone else on the same night, and to anyone for a person shown on the
//   leaderboard (the polls rule, voterNameShown). Someone blocked either way, or
//   with a deleted account, is a nameless "a player" (name null).
// - No notification is sent here: lib/rotation/notify.ts is called by the
//   caller after a change that landed (`changed` in each result).
//
// Takes a small `Db` for reads and a small `Pool` (a database that hands out a
// client) for writes, like lib/club-cover.ts, so tests and scripts share it.
import { DISPLAY_NAME_SQL } from "@luvallplay/core/stats-periods";
import { voterNameShown } from "@luvallplay/core/polls";
import {
  ROTATION_FORMATS,
  ROTATION_LIMITS,
  RUNNABLE_FORMATS,
  checkScore,
  checkSetup,
  generateSchedule,
  kingStandings,
  planKingRound,
  planMexicanoRound,
  plansEachRound,
  scheduleProblem,
  scheduleStats,
  standings as computeStandings,
  type KingRound,
  type RotationFormat,
  type RotationStatus,
  type RoundStatus,
  type ScheduleRound,
  type ScheduleStats,
  type ScoreError,
  type SetupError,
} from "@luvallplay/core/rotation";
import { err, ok, type Result } from "../moderation/result.ts";
import { notBlockedSql } from "../moderation/blocks.ts";
import type { Db, Viewer } from "../polls/store.ts";

export type { Db, Viewer };

export type Client = Db & { release: () => void };
export type Pool = { connect: () => Promise<Client> };

const iso = (v: unknown): string | null => (v === null || v === undefined ? null : new Date(v as string).toISOString());
type Row = Record<string, unknown>;
/** How many nights a list shows. */
const LIST_LIMIT = 40;
/** How many members the admin's picker offers (a club has dozens, a big one a few hundred). */
const MEMBER_LIMIT = 500;

/** One short transaction on one connection; rolls back on any throw. */
async function inTx<T>(pool: Pool, fn: (tx: Db) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    const out = await fn(c);
    await c.query("COMMIT");
    return out;
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

// ── Views ─────────────────────────────────────────────────────────────────

/** A person on a night as the viewer may see them. `id` is for the admin console only: the API never sends it. */
export type PersonView = { id: number; name: string | null; you: boolean };

export type EventSummary = {
  id: number;
  format: RotationFormat;
  title: string;
  playedOn: string;
  status: RotationStatus;
  courts: number;
  pointsPerMatch: number;
  roundsPlanned: number;
  /** Rounds that have started (live or done). */
  roundsStarted: number;
  players: number;
  /** The viewer is playing. */
  mine: boolean;
};

export type StandingView = { rank: number; person: PersonView; /** King of the Court: the court reached (1 is the King court); null for the other formats. */ court: number | null; played: number; wins: number; draws: number; losses: number; pointsFor: number; pointsAgainst: number; diff: number };
export type MatchView = { court: number; a: PersonView[]; b: PersonView[]; scoreA: number | null; scoreB: number | null; mine: boolean };
export type RoundView = { round: number; status: RoundStatus; startedAt: string | null; matches: MatchView[]; byes: PersonView[] };
export type MineView = {
  rank: number | null;
  next: { round: number; court: number; partner: PersonView; opponents: PersonView[]; /** King of the Court: how they got to this court from their last game (null otherwise, in round 1 and after sitting out). */ move: "up" | "down" | "stay" | null } | null;
  sittingOut: boolean;
};
export type EventView = EventSummary & {
  standings: StandingView[];
  rounds: RoundView[];
  me: MineView | null;
  /** The people in the order they were picked (the admin's editor). */
  playerIds: number[];
};

const SUMMARY_SQL = `
  e.id, e.format, e.title, to_char(e.played_on, 'YYYY-MM-DD') AS played_on, e.status, e.courts, e.points_per_match, e.rounds_planned, e.seed,
  (SELECT count(*) FROM rotation_rounds r WHERE r.tenant_id = e.tenant_id AND r.event_id = e.id AND r.status <> 'pending')::int AS rounds_started,
  (SELECT count(*) FROM rotation_event_players ep WHERE ep.tenant_id = e.tenant_id AND ep.event_id = e.id)::int AS players,
  EXISTS (SELECT 1 FROM rotation_event_players ep WHERE ep.tenant_id = e.tenant_id AND ep.event_id = e.id AND ep.player_id = $2) AS mine`;

const summary = (r: Row): EventSummary => ({
  id: Number(r.id),
  format: r.format as RotationFormat,
  title: String(r.title),
  playedOn: String(r.played_on),
  status: r.status as RotationStatus,
  courts: Number(r.courts),
  pointsPerMatch: Number(r.points_per_match),
  roundsPlanned: Number(r.rounds_planned),
  roundsStarted: Number(r.rounds_started),
  players: Number(r.players),
  mine: r.mine === true,
});

/** The players' list: nights that have started, newest first. */
export async function listForApp(db: Db, clubId: number, viewer: Viewer): Promise<EventSummary[]> {
  const rows = (
    await db.query(
      `SELECT ${SUMMARY_SQL} FROM rotation_events e
        WHERE e.tenant_id = $1 AND e.status IN ('live', 'finished')
        ORDER BY e.played_on DESC, e.id DESC LIMIT ${LIST_LIMIT}`,
      [clubId, viewer.playerId],
    )
  ).rows;
  return rows.map(summary);
}

/** The admin's list: every night, drafts and cancelled ones too. */
export async function listForAdmin(db: Db, clubId: number, adminId: number): Promise<EventSummary[]> {
  const rows = (
    await db.query(`SELECT ${SUMMARY_SQL} FROM rotation_events e WHERE e.tenant_id = $1 ORDER BY e.played_on DESC, e.id DESC LIMIT ${LIST_LIMIT}`, [clubId, adminId])
  ).rows;
  return rows.map(summary);
}

/**
 * One whole night as the viewer may see it, in any state (the callers decide
 * which states a player may see). Null when the club has no such night.
 */
export async function loadEvent(db: Db, clubId: number, id: number, viewer: Viewer): Promise<EventView | null> {
  const head = (await db.query(`SELECT ${SUMMARY_SQL} FROM rotation_events e WHERE e.tenant_id = $1 AND e.id = $3`, [clubId, viewer.playerId, id])).rows[0];
  if (!head) return null;
  const base = summary(head);
  const people = (
    await db.query(
      `SELECT ep.player_id, p.deleted_at IS NULL AS live, p.leaderboard_visible AS visible, ${DISPLAY_NAME_SQL} AS name,
              (ep.player_id <> $2 AND NOT ${notBlockedSql("$2", "ep.player_id")}) AS blocked
         FROM rotation_event_players ep JOIN players p ON p.id = ep.player_id
        WHERE ep.tenant_id = $1 AND ep.event_id = $3 ORDER BY ep.seat`,
      [clubId, viewer.playerId, id],
    )
  ).rows;
  const playerIds = people.map((r: Row) => Number(r.player_id));
  const inIt = playerIds.includes(viewer.playerId);
  const person = new Map<number, PersonView>();
  for (const r of people) {
    const pid = Number(r.player_id);
    const name = String(r.name ?? "").trim();
    const shown = r.live === true && name !== "" && (viewer.admin || (r.blocked !== true && (inIt || voterNameShown({ viewerId: viewer.playerId, voterId: pid, viewerIsAdmin: false, voterVisible: r.visible === true }))));
    person.set(pid, { id: pid, name: shown ? name : null, you: pid === viewer.playerId });
  }
  const who = (pid: number): PersonView => person.get(pid) ?? { id: pid, name: null, you: pid === viewer.playerId };

  const [roundRows, matchRows, sideRows, byeRows] = await Promise.all([
    db.query(`SELECT id, round_no, status, started_at FROM rotation_rounds WHERE tenant_id = $1 AND event_id = $2 ORDER BY round_no`, [clubId, id]),
    db.query(
      `SELECT m.id, m.round_id, m.court_no, m.score_a, m.score_b
         FROM rotation_matches m JOIN rotation_rounds r ON r.tenant_id = m.tenant_id AND r.id = m.round_id
        WHERE m.tenant_id = $1 AND r.event_id = $2 ORDER BY r.round_no, m.court_no`,
      [clubId, id],
    ),
    db.query(
      `SELECT mp.match_id, mp.player_id, mp.side
         FROM rotation_match_players mp JOIN rotation_rounds r ON r.tenant_id = mp.tenant_id AND r.id = mp.round_id
        WHERE mp.tenant_id = $1 AND r.event_id = $2 ORDER BY mp.match_id, mp.side, mp.player_id`,
      [clubId, id],
    ),
    db.query(
      `SELECT b.round_id, b.player_id FROM rotation_byes b JOIN rotation_rounds r ON r.tenant_id = b.tenant_id AND r.id = b.round_id
        WHERE b.tenant_id = $1 AND r.event_id = $2 ORDER BY b.round_id, b.player_id`,
      [clubId, id],
    ),
  ]);

  const sides = new Map<number, { a: number[]; b: number[] }>();
  for (const r of sideRows.rows) {
    const k = Number(r.match_id);
    const s = sides.get(k) ?? { a: [], b: [] };
    (r.side === "a" ? s.a : s.b).push(Number(r.player_id));
    sides.set(k, s);
  }
  const roundOf = new Map<number, number>(roundRows.rows.map((r) => [Number(r.id), Number(r.round_no)]));
  const matchesByRound = new Map<number, MatchView[]>();
  const scored: { a: [number, number]; b: [number, number]; scoreA: number | null; scoreB: number | null }[] = [];
  for (const m of matchRows.rows) {
    const s = sides.get(Number(m.id)) ?? { a: [], b: [] };
    const scoreA = m.score_a === null ? null : Number(m.score_a);
    const scoreB = m.score_b === null ? null : Number(m.score_b);
    const view: MatchView = { court: Number(m.court_no), a: s.a.map(who), b: s.b.map(who), scoreA, scoreB, mine: [...s.a, ...s.b].includes(viewer.playerId) };
    const rn = roundOf.get(Number(m.round_id))!;
    matchesByRound.set(rn, [...(matchesByRound.get(rn) ?? []), view]);
    if (s.a.length === 2 && s.b.length === 2) scored.push({ a: [s.a[0], s.a[1]], b: [s.b[0], s.b[1]], scoreA, scoreB });
  }
  const byesByRound = new Map<number, PersonView[]>();
  for (const b of byeRows.rows) {
    const rn = roundOf.get(Number(b.round_id))!;
    byesByRound.set(rn, [...(byesByRound.get(rn) ?? []), who(Number(b.player_id))]);
  }
  // King of the Court's table and moves need the plain rounds (ids and scores).
  const king = base.format === "king_of_court";
  const raw = new Map<number, KingRound<number>>(roundRows.rows.map((r) => [Number(r.round_no), { round: Number(r.round_no), matches: [], byes: [] }]));
  if (king) {
    for (const m of matchRows.rows) {
      const sd = sides.get(Number(m.id));
      if (!sd || sd.a.length !== 2 || sd.b.length !== 2) continue;
      raw.get(roundOf.get(Number(m.round_id))!)?.matches.push({ court: Number(m.court_no), a: [sd.a[0], sd.a[1]], b: [sd.b[0], sd.b[1]], scoreA: m.score_a === null ? null : Number(m.score_a), scoreB: m.score_b === null ? null : Number(m.score_b) });
    }
    for (const b of byeRows.rows) raw.get(roundOf.get(Number(b.round_id))!)?.byes.push(Number(b.player_id));
  }
  const rounds: RoundView[] = roundRows.rows.map((r) => {
    const rn = Number(r.round_no);
    return { round: rn, status: r.status as RoundStatus, startedAt: iso(r.started_at), matches: matchesByRound.get(rn) ?? [], byes: byesByRound.get(rn) ?? [] };
  });

  const kingTable = king ? kingStandings(playerIds, base.courts, [...raw.values()], Number(head.seed)) : null;
  const table = kingTable ?? computeStandings(playerIds, scored);
  const courtOf = new Map<number, number | null>((kingTable ?? []).map((s) => [s.player, s.court]));
  const standingViews: StandingView[] = table.map((s) => ({ rank: s.rank, person: who(s.player), court: king ? (courtOf.get(s.player) ?? null) : null, played: s.played, wins: s.wins, draws: s.draws, losses: s.losses, pointsFor: s.pointsFor, pointsAgainst: s.pointsAgainst, diff: s.diff }));

  let me: MineView | null = null;
  if (inIt) {
    const mineRow = table.find((s) => s.player === viewer.playerId);
    const live = rounds.find((r) => r.status === "live");
    const match = live?.matches.find((m) => m.mine && m.scoreA === null);
    let next: MineView["next"] = null;
    if (live && match) {
      const mySide = match.a.some((p) => p.you) ? match.a : match.b;
      const other = mySide === match.a ? match.b : match.a;
      const partner = mySide.find((p) => !p.you);
      if (partner) {
        // King of the Court: from the court they played last round to this one (nothing in round 1 or when they were sitting out).
        const from = king ? rounds.find((r) => r.round === live.round - 1)?.matches.find((m) => m.mine)?.court : undefined;
        const move = from === undefined ? null : match.court === from ? "stay" : match.court < from ? "up" : "down";
        next = { round: live.round, court: match.court, partner, opponents: other, move };
      }
    }
    me = { rank: mineRow && mineRow.played > 0 ? mineRow.rank : null, next, sittingOut: !!live && live.byes.some((p) => p.you) };
  }
  return { ...base, standings: standingViews, rounds, me, playerIds };
}

/** One night for a player: only one that has started; a draft or cancelled night is not theirs (null). Rounds not started are never listed. */
export async function getForApp(db: Db, clubId: number, id: number, viewer: Viewer): Promise<EventView | null> {
  const view = await loadEvent(db, clubId, id, viewer);
  if (!view || (view.status !== "live" && view.status !== "finished")) return null;
  return { ...view, rounds: view.rounds.filter((r) => r.status !== "pending") };
}

/** One night for the admin console: every state, every round, every name. */
export async function getForAdmin(db: Db, clubId: number, id: number, adminId: number): Promise<EventView | null> {
  return loadEvent(db, clubId, id, { playerId: adminId, admin: true });
}

/** The club's active members with a live account, by name: the admin's picker. */
export async function listMembers(db: Db, clubId: number): Promise<{ id: number; name: string }[]> {
  const rows = (
    await db.query(
      `SELECT p.id, ${DISPLAY_NAME_SQL} AS name
         FROM club_members cm JOIN players p ON p.id = cm.user_id AND p.deleted_at IS NULL
        WHERE cm.tenant_id = $1 AND cm.status = 'active'
        ORDER BY lower(${DISPLAY_NAME_SQL}), p.id LIMIT ${MEMBER_LIMIT}`,
      [clubId],
    )
  ).rows;
  return rows.map((r) => ({ id: Number(r.id), name: String(r.name ?? "").trim() || `#${Number(r.id)}` }));
}

/** Whether `viewer` is an active member of the club (a live account). */
export { isMember } from "../polls/store.ts";

// ── Setting a night up ────────────────────────────────────────────────────

export type DraftInput = {
  /** Plan an existing draft again; omit to start a new night. */
  id?: number;
  title: unknown;
  /** The club's local date of the night, YYYY-MM-DD. */
  playedOn: unknown;
  courts: unknown;
  pointsPerMatch: unknown;
  /** Defaults to enough rounds for everyone to partner everyone once. */
  rounds?: unknown;
  /** Member ids, in the order picked. */
  players: unknown;
  format?: unknown;
  /** Same seed, same schedule. Omitted: a new random one (saving again re-plans). */
  seed?: unknown;
};

export type DraftError = SetupError | "format_unsupported" | "date_invalid" | "players_duplicate" | "not_members" | "not_found" | "not_draft";

const validDate = (v: unknown): v is string => {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
};

/**
 * Writes the matches, their sides and the sit-outs of `rounds` into round rows
 * that already exist (Americano: all of them when the night is saved; Mexicano:
 * round 1 then, and each later round as it is started).
 */
async function insertPlan(tx: Db, clubId: number, eventId: number, rounds: readonly ScheduleRound<number>[]): Promise<void> {
  const plan = JSON.stringify(rounds.flatMap((r) => r.matches.map((m) => ({ round: r.round, court: m.court, a: m.a, b: m.b }))));
  const byes = JSON.stringify(rounds.flatMap((r) => r.byes.map((p) => ({ round: r.round, player: p }))));
  await tx.query(
    `INSERT INTO rotation_matches (tenant_id, round_id, court_no)
     SELECT $1, r.id, (m->>'court')::smallint
       FROM jsonb_array_elements($3::jsonb) m
       JOIN rotation_rounds r ON r.tenant_id = $1 AND r.event_id = $2 AND r.round_no = (m->>'round')::int`,
    [clubId, eventId, plan],
  );
  await tx.query(
    `INSERT INTO rotation_match_players (tenant_id, match_id, round_id, player_id, side)
     SELECT $1, mt.id, mt.round_id, x.pid::int, x.side
       FROM jsonb_array_elements($3::jsonb) m
       JOIN rotation_rounds r ON r.tenant_id = $1 AND r.event_id = $2 AND r.round_no = (m->>'round')::int
       JOIN rotation_matches mt ON mt.tenant_id = $1 AND mt.round_id = r.id AND mt.court_no = (m->>'court')::int
      CROSS JOIN LATERAL (VALUES ('a', m->'a'->>0), ('a', m->'a'->>1), ('b', m->'b'->>0), ('b', m->'b'->>1)) AS x(side, pid)`,
    [clubId, eventId, plan],
  );
  await tx.query(
    `INSERT INTO rotation_byes (tenant_id, round_id, player_id)
     SELECT $1, r.id, (b->>'player')::int
       FROM jsonb_array_elements($3::jsonb) b
       JOIN rotation_rounds r ON r.tenant_id = $1 AND r.event_id = $2 AND r.round_no = (b->>'round')::int`,
    [clubId, eventId, byes],
  );
}

/**
 * Saves a night as a draft with its whole plan (every round, match and sit-out),
 * or plans an existing draft again. Nobody is told: a draft is the admin's.
 */
export async function saveDraft(pool: Pool, clubId: number, actorId: number, input: DraftInput): Promise<Result<{ id: number; stats: ScheduleStats }, DraftError>> {
  const format = input.format === undefined ? "americano" : input.format;
  if (typeof format !== "string" || !(ROTATION_FORMATS as readonly string[]).includes(format) || !(RUNNABLE_FORMATS as readonly string[]).includes(format)) return err("format_unsupported");
  const ids = Array.isArray(input.players) ? input.players : null;
  if (!ids || !ids.every((v) => typeof v === "number" && Number.isSafeInteger(v) && v > 0 && v <= 2147483647)) return err("players_invalid");
  const players = ids as number[];
  const setup = checkSetup({ title: input.title, players: players.length, courts: input.courts, pointsPerMatch: input.pointsPerMatch, rounds: input.rounds });
  if (!setup.ok) return err(setup.code);
  if (!validDate(input.playedOn)) return err("date_invalid");
  const s = setup.value;
  const problem = scheduleProblem({ players, courts: s.courts, rounds: s.rounds });
  if (problem) return err(problem === "players_duplicate" ? "players_duplicate" : problem === "courts_invalid" ? "courts_invalid" : problem === "rounds_invalid" ? "rounds_invalid" : "players_invalid");
  const seed = typeof input.seed === "number" && Number.isSafeInteger(input.seed) && input.seed >= 0 && input.seed <= 2147483647 ? input.seed : Math.floor(Math.random() * 2147483647);
  // Americano: every round now. Mexicano and King of the Court: only round 1 (the seeded draw); the rest wait for the scores.
  let planned: ScheduleRound<number>[];
  let stats: ScheduleStats;
  if (format === "mexicano") {
    planned = [planMexicanoRound({ players, courts: s.courts, previous: [], seed })];
    stats = scheduleStats(players, s.courts, planned);
  } else if (format === "king_of_court") {
    planned = [planKingRound({ players, courts: s.courts, previous: [], seed })];
    stats = scheduleStats(players, s.courts, planned);
  } else {
    ({ rounds: planned, stats } = generateSchedule({ players, courts: s.courts, rounds: s.rounds, seed }));
  }

  return inTx(pool, async (tx) => {
    const members = (
      await tx.query(
        `SELECT count(*)::int AS n FROM club_members cm JOIN players p ON p.id = cm.user_id AND p.deleted_at IS NULL
          WHERE cm.tenant_id = $1 AND cm.status = 'active' AND cm.user_id = ANY($2::int[])`,
        [clubId, players],
      )
    ).rows[0];
    if (Number(members?.n) !== players.length) return err("not_members");

    let eventId: number;
    if (input.id !== undefined) {
      eventId = input.id;
      const cur = (await tx.query(`SELECT status FROM rotation_events WHERE tenant_id = $1 AND id = $2 FOR UPDATE`, [clubId, eventId])).rows[0];
      if (!cur) return err("not_found");
      if (cur.status !== "draft") return err("not_draft");
      await tx.query(
        `UPDATE rotation_events SET title = $3, played_on = $4, courts = $5, points_per_match = $6, rounds_planned = $7, seed = $8, format = $9, updated_at = now()
          WHERE tenant_id = $1 AND id = $2`,
        [clubId, eventId, s.title, input.playedOn, s.courts, s.pointsPerMatch, s.rounds, seed, format],
      );
      const rounds = `SELECT id FROM rotation_rounds WHERE tenant_id = $1 AND event_id = $2`;
      await tx.query(`DELETE FROM rotation_byes WHERE tenant_id = $1 AND round_id IN (${rounds})`, [clubId, eventId]);
      await tx.query(`DELETE FROM rotation_match_players WHERE tenant_id = $1 AND round_id IN (${rounds})`, [clubId, eventId]);
      await tx.query(`DELETE FROM rotation_matches WHERE tenant_id = $1 AND round_id IN (${rounds})`, [clubId, eventId]);
      await tx.query(`DELETE FROM rotation_rounds WHERE tenant_id = $1 AND event_id = $2`, [clubId, eventId]);
      await tx.query(`DELETE FROM rotation_event_players WHERE tenant_id = $1 AND event_id = $2`, [clubId, eventId]);
    } else {
      const made = (
        await tx.query(
          `INSERT INTO rotation_events (tenant_id, format, title, played_on, courts, points_per_match, rounds_planned, seed, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
          [clubId, format, s.title, input.playedOn, s.courts, s.pointsPerMatch, s.rounds, seed, actorId],
        )
      ).rows[0];
      eventId = Number(made.id);
    }

    await tx.query(
      `INSERT INTO rotation_event_players (tenant_id, event_id, player_id, seat)
       SELECT $1, $2, p.id, (p.ord - 1)::smallint FROM unnest($3::int[]) WITH ORDINALITY AS p(id, ord)`,
      [clubId, eventId, players],
    );
    await tx.query(`INSERT INTO rotation_rounds (tenant_id, event_id, round_no) SELECT $1, $2, n::smallint FROM generate_series(1, $3::int) AS n`, [clubId, eventId, s.rounds]);
    await insertPlan(tx, clubId, eventId, planned);
    return ok({ id: eventId, stats });
  });
}

export type CancelError = "not_found" | "not_draft";

/** Cancels a draft (a started night is finished, never cancelled). Cancelling a cancelled night changes nothing. */
export async function cancelDraft(db: Db, clubId: number, id: number): Promise<Result<{ changed: boolean }, CancelError>> {
  const done = await db.query(`UPDATE rotation_events SET status = 'cancelled', updated_at = now() WHERE tenant_id = $1 AND id = $2 AND status = 'draft' RETURNING id`, [clubId, id]);
  if (done.rows.length > 0) return ok({ changed: true });
  const cur = (await db.query(`SELECT status FROM rotation_events WHERE tenant_id = $1 AND id = $2`, [clubId, id])).rows[0];
  if (!cur) return err("not_found");
  return cur.status === "cancelled" ? ok({ changed: false }) : err("not_draft");
}

// ── Running it ────────────────────────────────────────────────────────────

export type StartError = "not_found" | "not_startable" | "round_open" | "no_more_rounds";

/**
 * Makes round `roundNo` of a Mexicano or King of the Court night from the scores
 * of the rounds before it (the table, or who won and lost on which court), and
 * stores it in the round's row. The round before is done (the
 * caller checked), so every match so far has a score. Runs inside the
 * transaction that starts the round, with the night's row locked, so two admins
 * tapping at once can't make it twice.
 */
async function planNextRound(tx: Db, clubId: number, eventId: number, roundNo: number, ev: Row): Promise<void> {
  const [people, matchRows, sideRows, byeRows, roundRows] = await Promise.all([
    tx.query(`SELECT player_id FROM rotation_event_players WHERE tenant_id = $1 AND event_id = $2 ORDER BY seat`, [clubId, eventId]),
    tx.query(
      `SELECT m.id, r.round_no, m.court_no, m.score_a, m.score_b FROM rotation_matches m JOIN rotation_rounds r ON r.tenant_id = m.tenant_id AND r.id = m.round_id
        WHERE m.tenant_id = $1 AND r.event_id = $2 AND r.round_no < $3 ORDER BY r.round_no, m.court_no`,
      [clubId, eventId, roundNo],
    ),
    tx.query(
      `SELECT mp.match_id, mp.player_id, mp.side FROM rotation_match_players mp JOIN rotation_rounds r ON r.tenant_id = mp.tenant_id AND r.id = mp.round_id
        WHERE mp.tenant_id = $1 AND r.event_id = $2 AND r.round_no < $3 ORDER BY mp.match_id, mp.side, mp.player_id`,
      [clubId, eventId, roundNo],
    ),
    tx.query(
      `SELECT r.round_no, b.player_id FROM rotation_byes b JOIN rotation_rounds r ON r.tenant_id = b.tenant_id AND r.id = b.round_id
        WHERE b.tenant_id = $1 AND r.event_id = $2 AND r.round_no < $3 ORDER BY r.round_no, b.player_id`,
      [clubId, eventId, roundNo],
    ),
    tx.query(`SELECT round_no FROM rotation_rounds WHERE tenant_id = $1 AND event_id = $2 AND round_no < $3 ORDER BY round_no`, [clubId, eventId, roundNo]),
  ]);
  const playerIds = people.rows.map((r: Row) => Number(r.player_id));
  const sides = new Map<number, { a: number[]; b: number[] }>();
  for (const r of sideRows.rows) {
    const k = Number(r.match_id);
    const sd = sides.get(k) ?? { a: [], b: [] };
    (r.side === "a" ? sd.a : sd.b).push(Number(r.player_id));
    sides.set(k, sd);
  }
  const previous = new Map<number, KingRound<number>>(roundRows.rows.map((r: Row) => [Number(r.round_no), { round: Number(r.round_no), matches: [], byes: [] }]));
  const scored: { a: [number, number]; b: [number, number]; scoreA: number | null; scoreB: number | null }[] = [];
  for (const m of matchRows.rows) {
    const sd = sides.get(Number(m.id));
    if (!sd || sd.a.length !== 2 || sd.b.length !== 2) continue;
    const a: [number, number] = [sd.a[0], sd.a[1]];
    const b: [number, number] = [sd.b[0], sd.b[1]];
    const scoreA = m.score_a === null ? null : Number(m.score_a);
    const scoreB = m.score_b === null ? null : Number(m.score_b);
    previous.get(Number(m.round_no))?.matches.push({ court: Number(m.court_no), a, b, scoreA, scoreB });
    scored.push({ a, b, scoreA, scoreB });
  }
  for (const b of byeRows.rows) previous.get(Number(b.round_no))?.byes.push(Number(b.player_id));
  const before = [...previous.values()].sort((x, y) => x.round - y.round);
  const next =
    ev.format === "king_of_court"
      ? planKingRound({ players: playerIds, courts: Number(ev.courts), previous: before, seed: Number(ev.seed) })
      : planMexicanoRound({ players: playerIds, courts: Number(ev.courts), previous: before, standings: computeStandings(playerIds, scored), seed: Number(ev.seed) });
  await insertPlan(tx, clubId, eventId, [{ ...next, round: roundNo }]);
}

/**
 * Starts the next round. Only when the night is a draft (this is its first
 * round: it goes live) or live, nothing is being played (the last round is
 * done) and a planned round is left. `first` says it was the night's first.
 *
 * A Mexicano or King of the Court round is made here, from the scores of the
 * rounds before it, then started in the same transaction (round 1 was drawn when
 * the night was saved). `extend` lets an admin keep such a night going past its
 * planned rounds (up to the most a night may have): it adds one round and makes it.
 */
export async function startRound(pool: Pool, clubId: number, id: number, opts: { extend?: boolean } = {}): Promise<Result<{ round: number; first: boolean }, StartError>> {
  return inTx(pool, async (tx) => {
    const ev = (await tx.query(`SELECT status, format, courts, seed, rounds_planned FROM rotation_events WHERE tenant_id = $1 AND id = $2 FOR UPDATE`, [clubId, id])).rows[0];
    if (!ev) return err("not_found");
    if (ev.status !== "draft" && ev.status !== "live") return err("not_startable");
    const rounds = (await tx.query(`SELECT round_no, status FROM rotation_rounds WHERE tenant_id = $1 AND event_id = $2 ORDER BY round_no`, [clubId, id])).rows;
    if (rounds.some((r) => r.status === "live")) return err("round_open");
    let next = rounds.find((r) => r.status === "pending");
    if (!next && opts.extend === true && plansEachRound(String(ev.format)) && ev.status === "live") {
      if (rounds.length >= ROTATION_LIMITS.maxRounds) return err("no_more_rounds");
      const roundNo = rounds.length + 1;
      await tx.query(`INSERT INTO rotation_rounds (tenant_id, event_id, round_no) VALUES ($1, $2, $3)`, [clubId, id, roundNo]);
      await tx.query(`UPDATE rotation_events SET rounds_planned = $3, updated_at = now() WHERE tenant_id = $1 AND id = $2`, [clubId, id, roundNo]);
      next = { round_no: roundNo, status: "pending" };
    }
    if (!next) return err("no_more_rounds");
    if (plansEachRound(String(ev.format))) {
      const has = (await tx.query(`SELECT 1 FROM rotation_matches m JOIN rotation_rounds r ON r.tenant_id = m.tenant_id AND r.id = m.round_id WHERE m.tenant_id = $1 AND r.event_id = $2 AND r.round_no = $3 LIMIT 1`, [clubId, id, next.round_no])).rows[0];
      if (!has) await planNextRound(tx, clubId, id, Number(next.round_no), ev);
    }
    await tx.query(`UPDATE rotation_rounds SET status = 'live', started_at = now() WHERE tenant_id = $1 AND event_id = $2 AND round_no = $3`, [clubId, id, next.round_no]);
    const first = ev.status === "draft";
    if (first) await tx.query(`UPDATE rotation_events SET status = 'live', started_at = now(), updated_at = now() WHERE tenant_id = $1 AND id = $2`, [clubId, id]);
    return ok({ round: Number(next.round_no), first });
  });
}

export type ScoreMatchError = ScoreError | "not_found" | "not_live" | "round_not_live" | "result_locked";

/**
 * Saves one match's side scores (they add up to the night's points per match).
 * Scoring again corrects it (the table follows). On a King of the Court night,
 * once a later round has started the winner of an earlier game can no longer
 * change (that round was made from it): a correction that keeps the winner is fine. The round is done once every
 * match in it has a score: `roundDone` is true only for the call that made it so.
 */
export async function scoreMatch(
  pool: Pool,
  clubId: number,
  id: number,
  input: { round: number; court: number; scoreA: unknown; scoreB: unknown; scoredBy: number },
): Promise<Result<{ roundDone: boolean }, ScoreMatchError>> {
  return inTx(pool, async (tx) => {
    const ev = (await tx.query(`SELECT status, format, points_per_match FROM rotation_events WHERE tenant_id = $1 AND id = $2 FOR UPDATE`, [clubId, id])).rows[0];
    if (!ev) return err("not_found");
    if (ev.status !== "live") return err("not_live");
    const round = (await tx.query(`SELECT id, status FROM rotation_rounds WHERE tenant_id = $1 AND event_id = $2 AND round_no = $3`, [clubId, id, input.round])).rows[0];
    if (!round) return err("not_found");
    if (round.status === "pending") return err("round_not_live");
    const match = (await tx.query(`SELECT id, score_a, score_b FROM rotation_matches WHERE tenant_id = $1 AND round_id = $2 AND court_no = $3`, [clubId, round.id, input.court])).rows[0];
    if (!match) return err("not_found");
    const checked = checkScore(input.scoreA, input.scoreB, Number(ev.points_per_match));
    if (!checked.ok) return err(checked.code);
    if (ev.format === "king_of_court" && match.score_a !== null && match.score_b !== null) {
      const later = (await tx.query(`SELECT 1 FROM rotation_rounds WHERE tenant_id = $1 AND event_id = $2 AND round_no > $3 AND status <> 'pending' LIMIT 1`, [clubId, id, input.round])).rows[0];
      const side = (x: number, y: number) => Math.sign(x - y);
      if (later && side(Number(match.score_a), Number(match.score_b)) !== side(input.scoreA as number, input.scoreB as number)) return err("result_locked");
    }
    await tx.query(`UPDATE rotation_matches SET score_a = $3, score_b = $4, scored_by = $5, scored_at = now() WHERE tenant_id = $1 AND id = $2`, [clubId, match.id, input.scoreA, input.scoreB, input.scoredBy]);
    const open = (await tx.query(`SELECT count(*)::int AS n FROM rotation_matches WHERE tenant_id = $1 AND round_id = $2 AND score_a IS NULL`, [clubId, round.id])).rows[0];
    let roundDone = false;
    if (Number(open.n) === 0 && round.status === "live") {
      await tx.query(`UPDATE rotation_rounds SET status = 'done', completed_at = now() WHERE tenant_id = $1 AND id = $2`, [clubId, round.id]);
      roundDone = true;
    }
    return ok({ roundDone });
  });
}

export type FinishError = "not_found" | "not_live" | "round_open";

/**
 * Ends the night: no round may be half played. Rounds never started are left as
 * planned. Finishing a finished night changes nothing (`changed` false), so
 * nobody is told twice.
 */
export async function finishEvent(pool: Pool, clubId: number, id: number): Promise<Result<{ changed: boolean }, FinishError>> {
  return inTx(pool, async (tx) => {
    const ev = (await tx.query(`SELECT status FROM rotation_events WHERE tenant_id = $1 AND id = $2 FOR UPDATE`, [clubId, id])).rows[0];
    if (!ev) return err("not_found");
    if (ev.status === "finished") return ok({ changed: false });
    if (ev.status !== "live") return err("not_live");
    const live = (await tx.query(`SELECT 1 FROM rotation_rounds WHERE tenant_id = $1 AND event_id = $2 AND status = 'live' LIMIT 1`, [clubId, id])).rows[0];
    if (live) return err("round_open");
    await tx.query(`UPDATE rotation_events SET status = 'finished', finished_at = now(), updated_at = now() WHERE tenant_id = $1 AND id = $2`, [clubId, id]);
    return ok({ changed: true });
  });
}
