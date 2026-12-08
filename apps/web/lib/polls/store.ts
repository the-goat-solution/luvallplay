// Availability polls (build sheet item 1.3, module `polls`; tables from
// migration 0040). The rules are packages/core/src/polls; this file reads and
// writes the rows and asks the rules every time.
//
// Rules of this file:
// - Every query names the club (`clubId`, the deployment's club the API
//   wrapper checked), and row-level security narrows it again under
//   TENANT_SCOPE=enforce.
// - Only an active member of the club (a live account) sees its polls and
//   answers them; a club owner or admin (packages/auth's isClubAdmin, asked
//   by the caller) also makes and closes them. Someone else is `not_member`
//   or `forbidden`, before anything is read.
// - Names: a club admin sees every member who answered; a member sees
//   themselves and members shown on the leaderboard (voterNameShown). Only
//   members of this club are ever listed (a junior has no account and never
//   answers). A deleted account is a count, never a name.
// - Writes are one statement each, so a poll is never half made, and an
//   answer can't land on a poll closed a moment before: the insert itself
//   checks the poll is open and the time still ahead.
//
// Takes a small `Db`, like lib/moderation/reports.ts, so tests and scripts share it.
import { DISPLAY_NAME_SQL } from "@luvallplay/core/stats-periods";
import {
  checkNewPoll,
  checkVotes,
  isPollOpen,
  rankOptions,
  tallyOptions,
  voterNameShown,
  type NewPollError,
  type NewPollInput,
  type PollAnswer,
  type VoteError,
  type VoteInput,
} from "@luvallplay/core/polls";
import { err, ok, type Result } from "../moderation/result.ts";

export type Db = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; rowCount?: number | null }> };

/** Who is asking: their account and whether they may make and close polls. */
export type Viewer = { playerId: number; admin: boolean };

/** An active member of club $club, who is a live account. */
const MEMBER = (who: string, club: string) =>
  `EXISTS (SELECT 1 FROM club_members cm JOIN players cp ON cp.id = cm.user_id AND cp.deleted_at IS NULL
           WHERE cm.tenant_id = ${club} AND cm.user_id = ${who} AND cm.status = 'active')`;

const iso = (v: unknown): string | null => (v === null || v === undefined ? null : new Date(v as string).toISOString());

export async function isMember(db: Db, clubId: number, playerId: number): Promise<boolean> {
  return (await db.query(`SELECT ${MEMBER("$2", "$1")} AS ok`, [clubId, playerId])).rows[0]?.ok === true;
}

type PollRow = { id: number; title: string; createdAt: string; closesAt: string | null; closedAt: string | null };

function pollRow(r: Record<string, unknown>): PollRow {
  return { id: Number(r.id), title: String(r.title), createdAt: iso(r.created_at)!, closesAt: iso(r.closes_at), closedAt: iso(r.closed_at) };
}

/** Every poll of the club: open ones first, then closed; newest first in each. */
export async function listPolls(db: Db, clubId: number, viewer: Viewer, now = new Date()) {
  const { rows } = await db.query(
    `SELECT p.id, p.title, p.created_at, p.closes_at, p.closed_at,
            (SELECT min(o.starts_at) FROM poll_options o WHERE o.tenant_id = p.tenant_id AND o.poll_id = p.id) AS first_starts_at,
            (SELECT max(o.starts_at) FROM poll_options o WHERE o.tenant_id = p.tenant_id AND o.poll_id = p.id) AS last_starts_at,
            (SELECT count(DISTINCT v.player_id)::int FROM poll_votes v JOIN club_members m ON m.tenant_id = v.tenant_id AND m.user_id = v.player_id AND m.status = 'active'
              WHERE v.tenant_id = p.tenant_id AND v.poll_id = p.id) AS responders,
            EXISTS (SELECT 1 FROM poll_votes v WHERE v.tenant_id = p.tenant_id AND v.poll_id = p.id AND v.player_id = $2) AS answered
     FROM polls p WHERE p.tenant_id = $1
     ORDER BY p.created_at DESC, p.id DESC LIMIT 100`,
    [clubId, viewer.playerId],
  );
  const polls = rows.map((r) => {
    const p = pollRow(r);
    return {
      ...p,
      open: isPollOpen(p, now),
      responders: Number(r.responders),
      answered: r.answered === true,
      firstStartsAt: iso(r.first_starts_at)!,
      lastStartsAt: iso(r.last_starts_at)!,
    };
  });
  // Open first; the query already put each group newest first (a stable sort keeps it).
  return polls.sort((a, b) => Number(b.open) - Number(a.open));
}

/** One poll with its times, counts, the overlap summary and the names the viewer may see; null when the club has no such poll. */
export async function getPoll(db: Db, clubId: number, pollId: number, viewer: Viewer, now = new Date()) {
  const head = (await db.query(`SELECT id, title, created_at, closes_at, closed_at FROM polls WHERE tenant_id = $1 AND id = $2`, [clubId, pollId])).rows[0];
  if (!head) return null;
  const poll = pollRow(head);
  const options = (
    await db.query(`SELECT id, position, starts_at, ends_at, capacity FROM poll_options WHERE tenant_id = $1 AND poll_id = $2 ORDER BY position`, [clubId, pollId])
  ).rows.map((r) => ({
    id: Number(r.id),
    position: Number(r.position),
    startsAt: iso(r.starts_at)!,
    endsAt: iso(r.ends_at),
    capacity: r.capacity === null ? null : Number(r.capacity),
  }));
  // Only answers of people still in the club count; deleted accounts count, without a name.
  const votes = (
    await db.query(
      `SELECT v.option_id, v.player_id, v.answer, p.deleted_at IS NULL AS live, p.leaderboard_visible AS visible, ${DISPLAY_NAME_SQL} AS name
       FROM poll_votes v
       JOIN players p ON p.id = v.player_id
       JOIN club_members m ON m.tenant_id = v.tenant_id AND m.user_id = v.player_id AND m.status = 'active'
       WHERE v.tenant_id = $1 AND v.poll_id = $2
       ORDER BY name, v.player_id`,
      [clubId, pollId],
    )
  ).rows.map((r) => ({
    optionId: Number(r.option_id),
    playerId: Number(r.player_id),
    answer: r.answer as PollAnswer,
    live: r.live === true,
    visible: r.visible === true,
    name: String(r.name ?? "").trim(),
  }));
  const ranked = rankOptions(tallyOptions(options, votes));
  const shown = (v: (typeof votes)[number]) => v.live && v.name !== "" && voterNameShown({ viewerId: viewer.playerId, voterId: v.playerId, viewerIsAdmin: viewer.admin, voterVisible: v.visible });
  const namesFor = (optionId: number, answer: PollAnswer) =>
    votes.filter((v) => v.optionId === optionId && v.answer === answer && shown(v)).map((v) => ({ id: v.playerId, name: v.name }));
  const byId = new Map(ranked.map((o) => [o.id, o]));
  const responders = new Set(votes.map((v) => v.playerId)).size;
  return {
    ...poll,
    open: isPollOpen(poll, now),
    responders,
    answered: votes.some((v) => v.playerId === viewer.playerId),
    firstStartsAt: options[0]?.startsAt ?? poll.createdAt,
    lastStartsAt: options[options.length - 1]?.startsAt ?? poll.createdAt,
    options: options.map((o) => {
      const r = byId.get(o.id)!;
      return {
        ...o,
        yes: r.yes,
        maybe: r.maybe,
        no: r.no,
        spotsLeft: r.spotsLeft,
        rank: r.rank,
        best: r.best,
        myAnswer: votes.find((v) => v.optionId === o.id && v.playerId === viewer.playerId)?.answer ?? null,
        voters: { yes: namesFor(o.id, "yes"), maybe: namesFor(o.id, "maybe"), no: namesFor(o.id, "no") },
      };
    }),
    ranking: ranked.map((o) => o.id),
  };
}

export type PollDetail = NonNullable<Awaited<ReturnType<typeof getPoll>>>;

/** A new poll, made by a club owner or admin (the caller checked). One statement: the poll and its times, or nothing. */
export async function createPoll(db: Db, clubId: number, viewer: Viewer, input: NewPollInput, now = new Date()): Promise<Result<PollDetail, NewPollError | "forbidden">> {
  if (!viewer.admin) return err("forbidden");
  const checked = checkNewPoll(input, now);
  if (!checked.ok) return checked;
  const { title, options, closesAt } = checked.value;
  const made = await db.query(
    `WITH p AS (
       INSERT INTO polls (tenant_id, title, created_by, closes_at) VALUES ($1, $2, $3, $4) RETURNING id
     ), o AS (
       INSERT INTO poll_options (tenant_id, poll_id, position, starts_at, ends_at, capacity)
       SELECT $1, p.id, x.position, x.starts_at, x.ends_at, x.capacity
       FROM p, jsonb_to_recordset($5::jsonb) AS x(position smallint, starts_at timestamptz, ends_at timestamptz, capacity integer)
       RETURNING poll_id
     )
     SELECT id FROM p`,
    [clubId, title, viewer.playerId, closesAt, JSON.stringify(options.map((o) => ({ position: o.position, starts_at: o.startsAt, ends_at: o.endsAt, capacity: o.capacity })))],
  );
  const id = Number(made.rows[0]?.id);
  const poll = await getPoll(db, clubId, id, viewer, now);
  if (!poll) throw new Error("polls: a poll just made can't be read back");
  return ok(poll);
}

/**
 * A member's answers: each replaces what they answered for that time before
 * (PUT: the same answers again change nothing, not even updated_at). Only
 * an active member answers; only while the poll is open and the time ahead.
 */
export async function vote(
  db: Db,
  clubId: number,
  pollId: number,
  viewer: Viewer,
  votes: readonly VoteInput[],
  now = new Date(),
): Promise<Result<PollDetail, VoteError | "not_member" | "not_found">> {
  if (!(await isMember(db, clubId, viewer.playerId))) return err("not_member");
  const poll = await getPoll(db, clubId, pollId, viewer, now);
  if (!poll) return err("not_found");
  const checked = checkVotes(poll, votes, now);
  if (!checked.ok) return checked;
  const saved = await db.query(
    `INSERT INTO poll_votes (tenant_id, poll_id, option_id, player_id, answer)
     SELECT $1, $2, o.id, $3, x.answer
     FROM jsonb_to_recordset($4::jsonb) AS x(option_id integer, answer text)
     JOIN poll_options o ON o.tenant_id = $1 AND o.poll_id = $2 AND o.id = x.option_id AND o.starts_at > now()
     JOIN polls p ON p.tenant_id = $1 AND p.id = $2 AND p.closed_at IS NULL AND (p.closes_at IS NULL OR p.closes_at > now())
     ON CONFLICT (tenant_id, option_id, player_id) DO UPDATE SET
       answer = EXCLUDED.answer,
       updated_at = CASE WHEN poll_votes.answer IS DISTINCT FROM EXCLUDED.answer THEN now() ELSE poll_votes.updated_at END
     RETURNING option_id`,
    [clubId, pollId, viewer.playerId, JSON.stringify(checked.value.map((v) => ({ option_id: v.optionId, answer: v.answer })))],
  );
  // Closed, or a time began, between the check and the write: nothing was saved for that time. Say which.
  if (saved.rows.length < checked.value.length) {
    const fresh = await getPoll(db, clubId, pollId, viewer, new Date());
    const again = fresh ? checkVotes(fresh, votes, new Date()) : null;
    return err(again && !again.ok ? again.code : "poll_closed");
  }
  return ok((await getPoll(db, clubId, pollId, viewer, now))!);
}

/**
 * An admin closes a poll early. Closing a closed poll changes nothing and answers the poll as it is.
 * `closedNow` is true only for the call that closed it (the one that may tell people, lib/polls/notify.ts).
 */
export async function closePollOnce(db: Db, clubId: number, pollId: number, viewer: Viewer, now = new Date()): Promise<Result<{ poll: PollDetail; closedNow: boolean }, "forbidden" | "not_found">> {
  if (!viewer.admin) return err("forbidden");
  const closed = await db.query(`UPDATE polls SET closed_at = now(), closed_by = $3 WHERE tenant_id = $1 AND id = $2 AND closed_at IS NULL RETURNING id`, [clubId, pollId, viewer.playerId]);
  const poll = await getPoll(db, clubId, pollId, viewer, now);
  return poll ? ok({ poll, closedNow: closed.rows.length > 0 }) : err("not_found");
}

/** An admin closes a poll early. Closing a closed poll changes nothing and answers the poll as it is. */
export async function closePoll(db: Db, clubId: number, pollId: number, viewer: Viewer, now = new Date()): Promise<Result<PollDetail, "forbidden" | "not_found">> {
  const r = await closePollOnce(db, clubId, pollId, viewer, now);
  return r.ok ? ok(r.value.poll) : r;
}
