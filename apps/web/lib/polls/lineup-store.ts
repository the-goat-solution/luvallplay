// Lineups with a waiting list (build sheet item 1.4, module `polls`; tables
// from migration 0042). The rules are packages/core/src/polls/lineup.ts;
// this file reads and writes the rows and asks the rules every time.
//
// Rules of this file:
// - Every query names the club (`clubId`), and row-level security narrows it
//   again under TENANT_SCOPE=enforce.
// - A club owner or admin (the caller asks packages/auth's isClubAdmin)
//   builds a lineup from a closed poll, builds it again while it is a draft,
//   publishes it, and takes anyone off it. Only admins see a draft.
// - A member sees a published lineup, leaves it themselves (their spot goes
//   to the first person waiting) and joins late (to the end of the waiting
//   list, or straight onto a court with room). Nobody changes it once its
//   time has begun.
// - Only answers of active members with a live account count when it is
//   built. Names follow the polls rule (voterNameShown): an admin sees every
//   name; a member sees themselves and people shown on the leaderboard;
//   everyone else, and a deleted account, is a place without a name.
// - Every change is one statement that only lands on the version it was
//   computed from (poll_lineups.version), so two changes at once never
//   overwrite each other: the loser reads again and tries again.
// - No notification is sent here: lib/polls/notify.ts (item 1.7) is called by the
//   caller after a change that landed (publishLineupOnce, withdraw's `promoted`).
import { DISPLAY_NAME_SQL } from "@luvallplay/core/stats-periods";
import {
  buildLineup,
  capacityOf,
  checkLineupSetup,
  courtsOf,
  freeSpot,
  isPollOpen,
  joinLate,
  openSpots,
  voterNameShown,
  waitingList,
  type FreeSpotError,
  type JoinLateError,
  type Lineup,
  type LineupEntry,
  type LineupSetupError,
  type LineupSource,
  type LineupStatus,
  type LineupVote,
  type PollAnswer,
} from "@luvallplay/core/polls";
import { err, ok, type Result } from "../moderation/result.ts";
import { isMember, type Db, type Viewer } from "./store.ts";

const iso = (v: unknown): string | null => (v === null || v === undefined ? null : new Date(v as string).toISOString());

/** How many times a change is computed again when another change landed first. */
const TRIES = 4;

type Head = {
  id: number;
  pollId: number;
  optionId: number;
  courts: number;
  perCourt: number;
  version: number;
  publishedAt: string | null;
  startsAt: string;
  endsAt: string | null;
};
type Person = { live: boolean; visible: boolean; name: string; promotedAt: string | null };
type Stored = { head: Head; lineup: Lineup; people: Map<number, Person> };

async function readLineup(db: Db, clubId: number, pollId: number): Promise<Stored | null> {
  const h = (
    await db.query(
      `SELECT l.id, l.poll_id, l.option_id, l.courts, l.per_court, l.version, l.published_at, o.starts_at, o.ends_at
       FROM poll_lineups l JOIN poll_options o ON o.tenant_id = l.tenant_id AND o.poll_id = l.poll_id AND o.id = l.option_id
       WHERE l.tenant_id = $1 AND l.poll_id = $2`,
      [clubId, pollId],
    )
  ).rows[0];
  if (!h) return null;
  const head: Head = {
    id: Number(h.id),
    pollId: Number(h.poll_id),
    optionId: Number(h.option_id),
    courts: Number(h.courts),
    perCourt: Number(h.per_court),
    version: Number(h.version),
    publishedAt: iso(h.published_at),
    startsAt: iso(h.starts_at)!,
    endsAt: iso(h.ends_at),
  };
  const rows = (
    await db.query(
      `SELECT e.player_id, e.status, e.court, e.wait_position, e.source, e.joined_at, e.promoted_at,
              p.deleted_at IS NULL AS live, p.leaderboard_visible AS visible, ${DISPLAY_NAME_SQL} AS name
       FROM poll_lineup_entries e JOIN players p ON p.id = e.player_id
       WHERE e.tenant_id = $1 AND e.lineup_id = $2
       ORDER BY e.joined_at, e.player_id`,
      [clubId, head.id],
    )
  ).rows;
  const people = new Map<number, Person>();
  const entries = rows.map((r): LineupEntry => {
    const playerId = Number(r.player_id);
    people.set(playerId, { live: r.live === true, visible: r.visible === true, name: String(r.name ?? "").trim(), promotedAt: iso(r.promoted_at) });
    return {
      playerId,
      status: r.status as LineupStatus,
      court: r.court === null ? null : Number(r.court),
      waitPosition: r.wait_position === null ? null : Number(r.wait_position),
      source: r.source as LineupSource,
      joinedAt: iso(r.joined_at)!,
    };
  });
  return { head, lineup: { setup: { courts: head.courts, perCourt: head.perCourt }, entries }, people };
}

/**
 * Writes `lineup` over what is stored, only if the lineup is still at
 * `version` (and still a draft, with `draftOnly`). `promoted`: who moved from
 * waiting onto a court in this change. `fresh`: a new build, which forgets
 * earlier promotions and may change the time and the courts. True when it landed.
 */
async function save(
  db: Db,
  clubId: number,
  head: Head,
  lineup: Lineup,
  o: { promoted?: number | null; fresh?: { optionId: number }; draftOnly?: boolean } = {},
): Promise<boolean> {
  const rows = lineup.entries.map((e) => ({
    player_id: e.playerId,
    status: e.status,
    court: e.court,
    wait_position: e.waitPosition,
    source: e.source,
    joined_at: e.joinedAt,
    promoted: e.playerId === o.promoted,
  }));
  const r = await db.query(
    `WITH upd AS (
       UPDATE poll_lineups SET version = version + 1, updated_at = now(),
         option_id = COALESCE($6, option_id), courts = $7, per_court = $8
       WHERE tenant_id = $1 AND id = $2 AND version = $3 AND ($9::boolean IS NOT TRUE OR published_at IS NULL)
       RETURNING id
     ), del AS (
       DELETE FROM poll_lineup_entries e USING upd
       WHERE e.tenant_id = $1 AND e.lineup_id = upd.id AND NOT (e.player_id = ANY ($4::int[]))
     ), ins AS (
       INSERT INTO poll_lineup_entries (tenant_id, lineup_id, player_id, status, court, wait_position, source, joined_at, promoted_at)
       SELECT $1, upd.id, x.player_id, x.status, x.court, x.wait_position, x.source, x.joined_at, CASE WHEN x.promoted THEN now() END
       FROM upd, jsonb_to_recordset($5::jsonb) AS x(player_id integer, status text, court smallint, wait_position integer, source text, joined_at timestamptz, promoted boolean)
       ON CONFLICT (tenant_id, lineup_id, player_id) DO UPDATE SET
         status = EXCLUDED.status, court = EXCLUDED.court, wait_position = EXCLUDED.wait_position,
         source = EXCLUDED.source, joined_at = EXCLUDED.joined_at,
         promoted_at = CASE WHEN $10::boolean THEN EXCLUDED.promoted_at ELSE COALESCE(EXCLUDED.promoted_at, poll_lineup_entries.promoted_at) END,
         updated_at = CASE WHEN (poll_lineup_entries.status, poll_lineup_entries.court, poll_lineup_entries.wait_position)
                                IS DISTINCT FROM (EXCLUDED.status, EXCLUDED.court, EXCLUDED.wait_position)
                           THEN now() ELSE poll_lineup_entries.updated_at END
       RETURNING 1
     )
     SELECT count(*)::int AS n FROM upd`,
    [
      clubId,
      head.id,
      head.version,
      lineup.entries.map((e) => e.playerId),
      JSON.stringify(rows),
      o.fresh?.optionId ?? null,
      lineup.setup.courts,
      lineup.setup.perCourt,
      o.draftOnly === true,
      o.fresh !== undefined,
    ],
  );
  return Number(r.rows[0]?.n) === 1;
}

type PollHead = { id: number; closedAt: string | null; closesAt: string | null };

async function readPoll(db: Db, clubId: number, pollId: number): Promise<PollHead | null> {
  const r = (await db.query(`SELECT id, closes_at, closed_at FROM polls WHERE tenant_id = $1 AND id = $2`, [clubId, pollId])).rows[0];
  return r ? { id: Number(r.id), closedAt: iso(r.closed_at), closesAt: iso(r.closes_at) } : null;
}

/** The lineup as the viewer sees it (names by the polls rule; who left only for admins). */
function view(s: Stored, viewer: Viewer, now: Date) {
  const person = (e: LineupEntry) => {
    const p = s.people.get(e.playerId);
    const shown = !!p && p.live && p.name !== "" && voterNameShown({ viewerId: viewer.playerId, voterId: e.playerId, viewerIsAdmin: viewer.admin, voterVisible: p.visible });
    return {
      id: e.playerId,
      name: shown ? p!.name : null,
      me: e.playerId === viewer.playerId,
      status: e.status,
      court: e.court,
      waitPosition: e.waitPosition,
      source: e.source,
      joinedAt: e.joinedAt,
      promotedAt: p?.promotedAt ?? null,
    };
  };
  const mine = s.lineup.entries.find((e) => e.playerId === viewer.playerId) ?? null;
  const started = Date.parse(s.head.startsAt) <= now.getTime();
  const published = s.head.publishedAt !== null;
  return {
    id: s.head.id,
    pollId: s.head.pollId,
    optionId: s.head.optionId,
    startsAt: s.head.startsAt,
    endsAt: s.head.endsAt,
    courts: s.head.courts,
    perCourt: s.head.perCourt,
    capacity: capacityOf(s.lineup.setup),
    openSpots: openSpots(s.lineup),
    published,
    publishedAt: s.head.publishedAt,
    started,
    courtList: courtsOf(s.lineup).map((c) => ({ court: c.court, players: c.players.map(person) })),
    waiting: waitingList(s.lineup).map(person),
    withdrawn: viewer.admin ? s.lineup.entries.filter((e) => e.status === "withdrawn").map(person) : [],
    mine: mine ? { status: mine.status, court: mine.court, waitPosition: mine.waitPosition } : null,
    canJoin: published && !started && (!mine || mine.status === "withdrawn"),
    canLeave: published && !started && !!mine && mine.status !== "withdrawn",
  };
}

export type LineupView = ReturnType<typeof view>;

/** The poll's lineup: null when there is none yet, or (for a member) while it is a draft. */
export async function getLineup(db: Db, clubId: number, pollId: number, viewer: Viewer, now = new Date()): Promise<Result<LineupView | null, "not_found">> {
  if (!(await readPoll(db, clubId, pollId))) return err("not_found");
  const s = await readLineup(db, clubId, pollId);
  if (!s || (!viewer.admin && s.head.publishedAt === null)) return ok(null);
  return ok(view(s, viewer, now));
}

export type BuildInput = { optionId: number; courts: number; perCourt: number };
export type BuildError = LineupSetupError | "forbidden" | "not_found" | "poll_open" | "unknown_option" | "published" | "conflict";

/**
 * An admin builds the lineup for one time of a closed poll, or builds it
 * again (another time, other courts) while it is a draft. Each build starts
 * from the answers: anyone taken off or joined late before is forgotten.
 */
export async function buildPollLineup(db: Db, clubId: number, pollId: number, viewer: Viewer, input: BuildInput, now = new Date()): Promise<Result<LineupView, BuildError>> {
  if (!viewer.admin) return err("forbidden");
  const poll = await readPoll(db, clubId, pollId);
  if (!poll) return err("not_found");
  if (isPollOpen(poll, now)) return err("poll_open");
  const setup = checkLineupSetup({ courts: input.courts, perCourt: input.perCourt });
  if (!setup.ok) return setup;
  const option = (await db.query(`SELECT id FROM poll_options WHERE tenant_id = $1 AND poll_id = $2 AND id = $3`, [clubId, pollId, input.optionId])).rows[0];
  if (!option) return err("unknown_option");
  // Only answers of active members with a live account; the time of the answer is the last time it changed.
  const votes = (
    await db.query(
      `SELECT v.player_id, v.answer, v.updated_at
       FROM poll_votes v
       JOIN players p ON p.id = v.player_id AND p.deleted_at IS NULL
       JOIN club_members m ON m.tenant_id = v.tenant_id AND m.user_id = v.player_id AND m.status = 'active'
       WHERE v.tenant_id = $1 AND v.poll_id = $2 AND v.option_id = $3`,
      [clubId, pollId, input.optionId],
    )
  ).rows.map((r): LineupVote => ({ playerId: Number(r.player_id), answer: r.answer as PollAnswer, votedAt: iso(r.updated_at)! }));
  const lineup = buildLineup(votes, setup.value);
  for (let i = 0; i < TRIES; i++) {
    let s = await readLineup(db, clubId, pollId);
    if (!s) {
      await db.query(
        `INSERT INTO poll_lineups (tenant_id, poll_id, option_id, courts, per_court, created_by) VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (tenant_id, poll_id) DO NOTHING`,
        [clubId, pollId, input.optionId, setup.value.courts, setup.value.perCourt, viewer.playerId],
      );
      s = await readLineup(db, clubId, pollId);
      if (!s) throw new Error("polls: a lineup just made can't be read back");
    }
    if (s.head.publishedAt !== null) return err("published");
    if (await save(db, clubId, s.head, lineup, { fresh: { optionId: input.optionId }, draftOnly: true })) {
      return ok(view((await readLineup(db, clubId, pollId))!, viewer, now));
    }
  }
  return err("conflict");
}

/**
 * An admin publishes the draft: members see it from now on. Publishing it again changes nothing.
 * `publishedNow` is true only for the call that published it (the one that may tell people, lib/polls/notify.ts).
 */
export async function publishLineupOnce(db: Db, clubId: number, pollId: number, viewer: Viewer, now = new Date()): Promise<Result<{ lineup: LineupView; publishedNow: boolean }, "forbidden" | "not_found" | "no_lineup">> {
  if (!viewer.admin) return err("forbidden");
  if (!(await readPoll(db, clubId, pollId))) return err("not_found");
  const done = await db.query(
    `UPDATE poll_lineups SET published_at = now(), published_by = $3, version = version + 1, updated_at = now()
     WHERE tenant_id = $1 AND poll_id = $2 AND published_at IS NULL RETURNING id`,
    [clubId, pollId, viewer.playerId],
  );
  const s = await readLineup(db, clubId, pollId);
  return s ? ok({ lineup: view(s, viewer, now), publishedNow: done.rows.length > 0 }) : err("no_lineup");
}

/** An admin publishes the draft: members see it from now on. Publishing it again changes nothing. */
export async function publishLineup(db: Db, clubId: number, pollId: number, viewer: Viewer, now = new Date()): Promise<Result<LineupView, "forbidden" | "not_found" | "no_lineup">> {
  const r = await publishLineupOnce(db, clubId, pollId, viewer, now);
  return r.ok ? ok(r.value.lineup) : r;
}

type ChangeError = "forbidden" | "not_found" | "no_lineup" | "not_published" | "started" | "conflict";

/**
 * Reads the lineup, asks `change` what it becomes, and writes it on the
 * version it read; tries again when another change landed first.
 */
async function change<E extends string>(
  db: Db,
  clubId: number,
  pollId: number,
  viewer: Viewer,
  now: Date,
  o: { adminInDraft: boolean },
  step: (l: Lineup) => Result<{ lineup: Lineup; promoted: number | null }, E>,
): Promise<Result<{ lineup: LineupView; promoted: number | null }, E | ChangeError>> {
  if (!(await readPoll(db, clubId, pollId))) return err("not_found");
  for (let i = 0; i < TRIES; i++) {
    const s = await readLineup(db, clubId, pollId);
    if (!s || (!viewer.admin && s.head.publishedAt === null)) return err("no_lineup");
    if (s.head.publishedAt === null && !(o.adminInDraft && viewer.admin)) return err("not_published");
    if (Date.parse(s.head.startsAt) <= now.getTime()) return err("started");
    const next = step(s.lineup);
    if (!next.ok) return next;
    if (await save(db, clubId, s.head, next.value.lineup, { promoted: next.value.promoted })) {
      return ok({ lineup: view((await readLineup(db, clubId, pollId))!, viewer, now), promoted: next.value.promoted });
    }
  }
  return err("conflict");
}

/**
 * Someone leaves the lineup: an admin takes anyone off (a draft too), a
 * member only themselves (once it is published). If they were playing, the
 * first person waiting takes their place (`promoted`).
 */
export async function withdrawFromLineup(
  db: Db,
  clubId: number,
  pollId: number,
  viewer: Viewer,
  playerId: number,
  now = new Date(),
): Promise<Result<{ lineup: LineupView; promoted: number | null }, FreeSpotError | ChangeError>> {
  if (!viewer.admin && playerId !== viewer.playerId) return err("forbidden");
  return change(db, clubId, pollId, viewer, now, { adminInDraft: true }, (l) => freeSpot(l, playerId));
}

/** A member joins a published lineup late: onto a court with room when nobody waits, else to the end of the waiting list. */
export async function joinLineup(
  db: Db,
  clubId: number,
  pollId: number,
  viewer: Viewer,
  now = new Date(),
): Promise<Result<{ lineup: LineupView; promoted: number | null }, JoinLateError | ChangeError | "not_member">> {
  if (!(await isMember(db, clubId, viewer.playerId))) return err("not_member");
  return change(db, clubId, pollId, viewer, now, { adminInDraft: false }, (l) => {
    const r = joinLate(l, viewer.playerId, now.toISOString());
    return r.ok ? ok({ lineup: r.value.lineup, promoted: null }) : r;
  });
}
