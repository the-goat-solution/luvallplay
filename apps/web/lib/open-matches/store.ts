// Open matches (build sheet item 1.6, module `polls`; tables from migration
// 0046). The rules are packages/core/src/open-matches.ts; this file reads and
// writes the rows and asks the rules every time.
//
// Rules of this file:
// - Every query names the club (`clubId`, the deployment's club the API wrapper
//   checked), and row-level security narrows it again under TENANT_SCOPE=enforce.
// - Only an active member of the club (a live account) sees its open matches,
//   posts, joins and leaves them. Someone blocked either way with the poster
//   doesn't see the game or join it (the same helper Community uses); someone
//   suspended from Community can't post or join.
// - Every change is ONE statement, so a game is never half changed and two
//   people tapping the last slot at once can't both get it: a join is
//   `UPDATE open_matches SET filled = filled + 1 WHERE ... AND filled < slots`
//   together with the new player's row. Postgres checks that WHERE again on the
//   newest version of the row once a concurrent change has committed, so the
//   loser changes nothing and is told the game is full. The player rows'
//   primary key stops anyone joining twice (and then the whole statement,
//   counter included, is undone).
// - Names: a game's players are shown by name to a club admin, to the person
//   themselves, to the others in the same game, and to anyone for a person
//   shown on the leaderboard (the polls rule, voterNameShown); everyone else
//   is "a player" (name null).
// - No notification is sent here: lib/open-matches/notify.ts is called by the
//   caller after a change that landed (`changed` in each result).
//
// Takes a small `Db`, like lib/polls/store.ts, so tests and scripts share it.
import { DISPLAY_NAME_SQL } from "@luvallplay/core/stats-periods";
import { voterNameShown } from "@luvallplay/core/polls";
import type { ProfileDiscipline, ProfileLevel } from "@luvallplay/core/player-profile";
import { OPEN_MATCH_LIMITS, checkNewOpenMatch, freeSlots, openMatchState, type NewOpenMatchError, type NewOpenMatchInput, type OpenMatchState } from "@luvallplay/core/open-matches";
import { err, ok, type Result } from "../moderation/result.ts";
import { notBlockedSql } from "../moderation/blocks.ts";
import { notSuspendedSql } from "../moderation/suspensions.ts";
import { isMember, type Db, type Viewer } from "../polls/store.ts";

export type { Db, Viewer };

const iso = (v: unknown): string | null => (v === null || v === undefined ? null : new Date(v as string).toISOString());
/** How many matches a list shows (the club's upcoming open games; nobody can have more than a few). */
const LIST_LIMIT = 60;

export type MatchPerson = { name: string | null; you: boolean; poster: boolean };

export type OpenMatchView = {
  id: number;
  startsAt: string;
  slots: number;
  filled: number;
  freeSlots: number;
  state: OpenMatchState;
  place: string | null;
  note: string | null;
  level: ProfileLevel | null;
  discipline: ProfileDiscipline | null;
  createdAt: string;
  /** The poster's name as the viewer may see it. */
  poster: string | null;
  /** The poster's account, for blocking them; null on the viewer's own game. */
  posterId: number | null;
  /** The people in it, the poster first, then in the order they joined. */
  people: MatchPerson[];
  /** The viewer posted it. */
  mine: boolean;
  /** The viewer is in it (as the poster or as a joiner). */
  joined: boolean;
  /** The viewer could tap Join now. */
  canJoin: boolean;
  /** The viewer could leave now (in it, not the poster, it hasn't begun). */
  canLeave: boolean;
  /** The viewer could cancel it now (the poster, not begun, not cancelled). */
  canCancel: boolean;
};

const CODES_STATE = { cancelled: "cancelled", started: "started", full: "full" } as const;

type Row = Record<string, unknown>;

/** What stops `viewer` seeing or joining match rows: blocked either way with the poster (`m.created_by`). */
const VISIBLE = `${notBlockedSql("$2", "m.created_by")}`;

/** The matches' rows, with the poster's name and who is in each; one query for the rows, one for the people. */
async function load(db: Db, clubId: number, viewer: Viewer, where: string, params: unknown[], now: Date): Promise<OpenMatchView[]> {
  const heads = (
    await db.query(
      `SELECT m.id, m.starts_at, m.slots, m.filled, m.place, m.note, m.level, m.discipline, m.created_at, m.cancelled_at, m.created_by
         FROM open_matches m
        WHERE m.tenant_id = $1 AND ${VISIBLE} AND ${where}
        ORDER BY m.starts_at, m.id LIMIT ${LIST_LIMIT}`,
      [clubId, viewer.playerId, ...params],
    )
  ).rows;
  if (heads.length === 0) return [];
  const ids = heads.map((h: Row) => Number(h.id));
  const people = (
    await db.query(
      `SELECT mp.match_id, mp.player_id, p.deleted_at IS NULL AS live, p.leaderboard_visible AS visible, ${DISPLAY_NAME_SQL} AS name
         FROM open_match_players mp JOIN players p ON p.id = mp.player_id
        WHERE mp.tenant_id = $1 AND mp.match_id = ANY($2::int[])
        ORDER BY mp.joined_at, mp.player_id`,
      [clubId, ids],
    )
  ).rows;
  return heads.map((h: Row): OpenMatchView => {
    const id = Number(h.id);
    const posterId = Number(h.created_by);
    const inIt = people.filter((r: Row) => Number(r.match_id) === id);
    // The poster first, the rest in the order they joined.
    inIt.sort((a: Row, b: Row) => Number(Number(b.player_id) === posterId) - Number(Number(a.player_id) === posterId));
    const viewerIn = inIt.some((r: Row) => Number(r.player_id) === viewer.playerId);
    const list = inIt.map((r: Row): MatchPerson => {
      const pid = Number(r.player_id);
      const name = String(r.name ?? "").trim();
      const shown = r.live === true && name !== "" && (viewerIn || voterNameShown({ viewerId: viewer.playerId, voterId: pid, viewerIsAdmin: viewer.admin, voterVisible: r.visible === true }));
      return { name: shown ? name : null, you: pid === viewer.playerId, poster: pid === posterId };
    });
    const m = { cancelledAt: iso(h.cancelled_at), startsAt: iso(h.starts_at)!, filled: Number(h.filled), slots: Number(h.slots) };
    const state = openMatchState(m, now);
    const mine = posterId === viewer.playerId;
    return {
      id,
      startsAt: m.startsAt,
      slots: m.slots,
      filled: m.filled,
      freeSlots: freeSlots(m),
      state,
      place: (h.place as string | null) ?? null,
      note: (h.note as string | null) ?? null,
      level: (h.level as ProfileLevel | null) ?? null,
      discipline: (h.discipline as ProfileDiscipline | null) ?? null,
      createdAt: iso(h.created_at)!,
      poster: list.find((p) => p.poster)?.name ?? null,
      posterId: mine ? null : posterId,
      people: list,
      mine,
      joined: viewerIn,
      canJoin: state === "open" && !viewerIn,
      canLeave: viewerIn && !mine && (state === "open" || state === "full"),
      canCancel: mine && (state === "open" || state === "full"),
    };
  });
}

/** The club's games still to be played and not cancelled, soonest first (full ones too: they show as full). */
export async function listOpenMatches(db: Db, clubId: number, viewer: Viewer, now = new Date()): Promise<OpenMatchView[]> {
  return load(db, clubId, viewer, `m.cancelled_at IS NULL AND m.starts_at > now()`, [], now);
}

/** One game, in any state (a link from a notice must say "full" or "cancelled" rather than nothing); null when the club has none visible to the viewer. */
export async function getOpenMatch(db: Db, clubId: number, id: number, viewer: Viewer, now = new Date()): Promise<OpenMatchView | null> {
  return (await load(db, clubId, viewer, `m.id = $3`, [id], now))[0] ?? null;
}

export type CreateError = NewOpenMatchError | "suspended" | "too_many";

/** Posts a game: the poster is in it from the start. At most OPEN_MATCH_LIMITS.perPlayer open games per person. */
export async function createOpenMatch(db: Db, clubId: number, viewer: Viewer, input: NewOpenMatchInput, now = new Date()): Promise<Result<OpenMatchView, CreateError>> {
  const checked = checkNewOpenMatch(input, now);
  if (!checked.ok) return err(checked.code);
  const m = checked.value;
  const standing = (await db.query(`SELECT ${notSuspendedSql("p.id", "social")} AS ok FROM players p WHERE p.id = $1 AND p.deleted_at IS NULL`, [viewer.playerId])).rows[0];
  if (standing?.ok !== true) return err("suspended");
  const made = (
    await db.query(
      `WITH m AS (
         INSERT INTO open_matches (tenant_id, created_by, starts_at, slots, place, level, discipline, note)
         SELECT $1, $2, $3, $4, $5, $6, $7, $8
          WHERE (SELECT count(*) FROM open_matches x WHERE x.tenant_id = $1 AND x.created_by = $2 AND x.cancelled_at IS NULL AND x.starts_at > now()) < $9
         RETURNING id, tenant_id, created_by
       ), p AS (
         INSERT INTO open_match_players (tenant_id, match_id, player_id) SELECT tenant_id, id, created_by FROM m
       )
       SELECT id FROM m`,
      [clubId, viewer.playerId, m.startsAt, m.slots, m.place, m.level, m.discipline, m.note, OPEN_MATCH_LIMITS.perPlayer],
    )
  ).rows[0];
  if (!made) return err("too_many");
  const view = await getOpenMatch(db, clubId, Number(made.id), viewer, now);
  return view ? ok(view) : err("too_many");
}

export type JoinError = "not_found" | "suspended" | "already_in" | "full" | "started" | "cancelled";

export type Change = { match: OpenMatchView; changed: boolean };

/**
 * Whether `viewer` may touch game `id` at all, and where it stands, read once.
 * Null when there is no such game for them (none, another club's, or blocked).
 */
async function standing(db: Db, clubId: number, id: number, viewer: Viewer) {
  const r = (
    await db.query(
      `SELECT m.created_by, m.cancelled_at, m.starts_at, m.filled, m.slots,
              EXISTS (SELECT 1 FROM open_match_players mp WHERE mp.tenant_id = m.tenant_id AND mp.match_id = m.id AND mp.player_id = $2) AS inside
         FROM open_matches m WHERE m.tenant_id = $1 AND m.id = $3 AND ${VISIBLE}`,
      [clubId, viewer.playerId, id],
    )
  ).rows[0];
  if (!r) return null;
  return { posterId: Number(r.created_by), inside: r.inside === true, state: openMatchState({ cancelledAt: iso(r.cancelled_at), startsAt: iso(r.starts_at)!, filled: Number(r.filled), slots: Number(r.slots) }, new Date()) };
}

/** One tap: the viewer takes a free slot. `changed` is false only when they were already in (never: that is `already_in`). */
export async function joinOpenMatch(db: Db, clubId: number, id: number, viewer: Viewer, now = new Date()): Promise<Result<Change & { nowFull: boolean }, JoinError>> {
  const before = await standing(db, clubId, id, viewer);
  if (!before) return err("not_found");
  if (before.inside) return err("already_in");
  if (before.state !== "open") return err(CODES_STATE[before.state as keyof typeof CODES_STATE]);
  const okStanding = (await db.query(`SELECT ${notSuspendedSql("p.id", "social")} AS ok FROM players p WHERE p.id = $1 AND p.deleted_at IS NULL`, [viewer.playerId])).rows[0];
  if (okStanding?.ok !== true) return err("suspended");
  let row: Row | undefined;
  try {
    row = (
      await db.query(
        `WITH m AS (
           UPDATE open_matches SET filled = filled + 1, updated_at = now()
            WHERE tenant_id = $1 AND id = $2 AND cancelled_at IS NULL AND starts_at > now() AND filled < slots
           RETURNING tenant_id, id, filled, slots
         ), p AS (
           INSERT INTO open_match_players (tenant_id, match_id, player_id) SELECT tenant_id, id, $3 FROM m
         )
         SELECT filled, slots FROM m`,
        [clubId, id, viewer.playerId],
      )
    ).rows[0];
  } catch (e) {
    // The same person tapped twice at once: the other tap got the slot and this statement was undone whole.
    if ((e as { code?: string }).code === "23505") return err("already_in");
    throw e;
  }
  if (!row) {
    // Lost the slot (or the game ended) between the read and the write: say which.
    const after = await standing(db, clubId, id, viewer);
    if (!after) return err("not_found");
    if (after.inside) return err("already_in");
    return err(after.state === "open" ? "full" : CODES_STATE[after.state as keyof typeof CODES_STATE]);
  }
  const match = await getOpenMatch(db, clubId, id, viewer, now);
  return match ? ok({ match, changed: true, nowFull: Number(row.filled) >= Number(row.slots) }) : err("not_found");
}

export type LeaveError = "not_found" | "not_in" | "poster" | "started" | "cancelled";

/** A joiner gives their slot back; the game is open again. The poster cancels instead (`poster`). */
export async function leaveOpenMatch(db: Db, clubId: number, id: number, viewer: Viewer, now = new Date()): Promise<Result<Change & { wasFull: boolean }, LeaveError>> {
  const before = await standing(db, clubId, id, viewer);
  if (!before) return err("not_found");
  if (before.posterId === viewer.playerId) return err("poster");
  if (!before.inside) return err("not_in");
  if (before.state === "cancelled" || before.state === "started") return err(before.state);
  const row = (
    await db.query(
      `WITH d AS (
         DELETE FROM open_match_players p USING open_matches m
          WHERE m.tenant_id = $1 AND m.id = $2 AND p.tenant_id = m.tenant_id AND p.match_id = m.id AND p.player_id = $3
            AND m.created_by <> $3 AND m.cancelled_at IS NULL AND m.starts_at > now()
         RETURNING p.match_id
       ), u AS (
         UPDATE open_matches SET filled = filled - 1, updated_at = now()
          WHERE tenant_id = $1 AND id IN (SELECT match_id FROM d)
         RETURNING filled, slots
       )
       SELECT filled, slots FROM u`,
      [clubId, id, viewer.playerId],
    )
  ).rows[0];
  const match = await getOpenMatch(db, clubId, id, viewer, now);
  if (!match) return err("not_found");
  // Nothing deleted: they left a moment ago (another tap) or the game ended meanwhile.
  if (!row) return match.state === "cancelled" || match.state === "started" ? err(match.state) : err("not_in");
  return ok({ match, changed: true, wasFull: Number(row.filled) + 1 >= Number(row.slots) });
}

export type CancelError = "not_found" | "forbidden" | "started";

/** The poster cancels. Cancelling a cancelled game changes nothing (`changed` false), so nobody is told twice. */
export async function cancelOpenMatch(db: Db, clubId: number, id: number, viewer: Viewer, now = new Date()): Promise<Result<Change, CancelError>> {
  const before = await standing(db, clubId, id, viewer);
  if (!before) return err("not_found");
  if (before.posterId !== viewer.playerId) return err("forbidden");
  const done = await db.query(
    `UPDATE open_matches SET cancelled_at = now(), updated_at = now()
      WHERE tenant_id = $1 AND id = $2 AND created_by = $3 AND cancelled_at IS NULL AND starts_at > now() RETURNING id`,
    [clubId, id, viewer.playerId],
  );
  const match = await getOpenMatch(db, clubId, id, viewer, now);
  if (!match) return err("not_found");
  if (done.rows.length === 0 && match.state === "started") return err("started");
  return ok({ match, changed: done.rows.length > 0 });
}

export { isMember };
