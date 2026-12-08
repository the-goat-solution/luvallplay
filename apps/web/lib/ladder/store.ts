// The pairs ladder and challenge matches (build sheet item 2.8, module `polls`,
// whose recorded results the challenge games are played through; tables from
// migration 0061). The rules are packages/core/src/ladder; this file reads and
// writes the rows and asks the rules every time.
//
// The model: two members register as a PAIR (the partner says yes), the club's
// active pairs sit on one LADDER (position 1 is the top), and a pair may
// CHALLENGE a pair up to three places above. The challenged pair accepts (an
// ordinary open game of the four players is made, lib/open-matches), declines,
// or lets it lapse. The game's result is entered and validated by the existing
// flow (lib/match-results), which is also what moves ratings; when it is
// validated `settleAfterResult` moves the ladder.
//
// Rules of this file:
// - Every query names the club (`clubId`, the deployment's club the caller
//   checked), and row-level security narrows it again under TENANT_SCOPE=enforce.
// - Only active members of the club (a live account) are on its ladder, and only
//   they read it. A person is in at most one live (pending or active) pair.
// - Every write runs in one short transaction that first takes the club's
//   ladder lock (`pg_advisory_xact_lock(61, club)`), so two people tapping at
//   once, a lapse running while someone answers, and a result settling can't
//   leave a position twice or move a pair twice. Every change names the status
//   it expects, so a repeat changes nothing (`changed` is false) and nobody is
//   told twice.
// - The ladder only moves in `settleAfterResult` (a validated result), in
//   `sweepLadder` (a lapse that counts as a forfeit win), in `answerChallenge`
//   (a decline past the pair's free ones gives the challenger its place), when
//   a pair leaves (everyone below moves up), and by the swap of a won challenge. Nothing here
//   touches a rating: ratings read only the validated result itself.
// - Names: a person is shown by name to a club admin, to themselves, to their
//   partner and to the pairs in a challenge with theirs, and to anyone for a
//   person shown on the leaderboard (the polls rule, voterNameShown). Someone
//   blocked either way, or with a deleted account, is a nameless "a player".
// - A pair can PAUSE (a holiday): while `paused_until` is ahead nobody can challenge it, it cannot challenge, its place is kept and
//   the sweep ignores it; after the pause nobody can challenge it for `pauseGraceDays` (`protected_until`). A pause is judged by
//   the clock, so a pair is back on time even before the nightly job tidies its row. The club admin can end the SEASON: the final
//   table is saved (ladder_seasons, ladder_season_results) and points count only the bonuses settled after the latest season ended.
// - No notification is sent here: lib/ladder/notify.ts is called by the caller
//   after a change that landed (the `events` each change returns).
//
// Takes a small `Db` for reads and a small `Pool` for writes, like
// lib/rotation/store.ts, so tests and scripts share it.
import { DISPLAY_NAME_SQL } from "@luvallplay/core/stats-periods";
import { voterNameShown } from "@luvallplay/core/polls";
import {
  LADDER_RULES,
  acceptedOverdue,
  cleanPairName,
  finalStandings,
  graceEnd,
  inPauseGrace,
  isPaused,
  pauseBlocksChallenge,
  pauseEnd,
  pauseProblem,
  pauseWindowStart,
  parseSeasonEnd,
  formatSeasonEnd,
  declineOutcome,
  declineWindowStart,
  inDeclineCooldown,
  inRematchCooldown,
  lapseOutcome,
  normalisePair,
  pendingOverdue,
  playBy,
  reachProblem,
  respondBy,
  settlement,
  winningPair,
  type PairError,
  type PauseError,
} from "@luvallplay/core/ladder";
import { err, ok, type Result } from "../moderation/result.ts";
import { blockedEitherWay, notBlockedSql } from "../moderation/blocks.ts";
import { notSuspendedSql } from "../moderation/suspensions.ts";
import type { Db, Viewer } from "../polls/store.ts";

export type { Db, Viewer };
export { isMember } from "../polls/store.ts";

export type Client = Db & { release: () => void };
export type Pool = { connect: () => Promise<Client> };

type Row = Record<string, unknown>;
const iso = (v: unknown): string | null => (v === null || v === undefined ? null : new Date(v as string).toISOString());
/** How many settled challenges the ladder lists. */
const RECENT_LIMIT = 15;
/** How many members the partner picker offers. */
const PARTNER_LIMIT = 100;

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

/**
 * A condition on challenge alias `c`: neither of its pairs is on a holiday pause at `now`. The sweep ignores a paused pair (its
 * challenges were cancelled when the pause started and none can be made, so this is a guard, not a filter that skips real work).
 */
const NOT_PAUSED = (c: string, now: string) =>
  `NOT EXISTS (SELECT 1 FROM ladder_pairs pp WHERE pp.tenant_id = ${c}.tenant_id AND pp.id IN (${c}.challenger_pair_id, ${c}.defender_pair_id) AND pp.paused_until > ${now})`;

/** The club's ladder lock, held until the transaction ends. */
const lock = (tx: Db, clubId: number) => tx.query(`SELECT pg_advisory_xact_lock(61, $1)`, [clubId]);

// ── The history the rules read ──────────────────────────────────────────────

/** When `pairId` last climbed without playing, as the challenger: a lapse that was a forfeit, or a decline that gave it the place (both are `swapped` with no game). */
async function lastFreeClimb(db: Db, clubId: number, pairId: number): Promise<string | null> {
  const r = (await db.query(`SELECT max(settled_at) AS at FROM ladder_challenges WHERE tenant_id = $1 AND challenger_pair_id = $2 AND swapped AND status IN ('lapsed', 'declined')`, [clubId, pairId])).rows[0];
  return iso(r?.at);
}

/** How many challenges `pairId` declined (as the defender) since `since`, not counting challenge `except`. */
async function declinesSince(db: Db, clubId: number, pairId: number, since: Date, except = 0): Promise<number> {
  const r = (await db.query(`SELECT count(*)::int AS n FROM ladder_challenges WHERE tenant_id = $1 AND defender_pair_id = $2 AND status = 'declined' AND responded_at >= $3 AND id <> $4`, [clubId, pairId, since.toISOString(), except])).rows[0];
  return Number(r?.n ?? 0);
}

/** Whether, if the defender declined challenge `c` now, the challenger would take its place (the rules' `declineOutcome`, on the rows as they are). */
export async function declineGivesPlace(db: Db, clubId: number, c: { id: number; challengerPairId: number; defenderPairId: number }, now: Date): Promise<boolean> {
  const declines = await declinesSince(db, clubId, c.defenderPairId, declineWindowStart(now), c.id);
  if (declines < LADDER_RULES.freeDeclines) return false;
  const pos = (await db.query(`SELECT id, position FROM ladder_pairs WHERE tenant_id = $1 AND id IN ($2, $3) AND status = 'active'`, [clubId, c.challengerPairId, c.defenderPairId])).rows;
  const cp = pos.find((p) => Number(p.id) === c.challengerPairId)?.position;
  const dp = pos.find((p) => Number(p.id) === c.defenderPairId)?.position;
  const challengerBelow = cp !== undefined && dp !== undefined && Number(cp) > Number(dp);
  return declineOutcome({ declinesInWindow: declines, lastFreeClimbAt: await lastFreeClimb(db, clubId, c.challengerPairId), challengerBelow, now }) === "gives_place";
}

// ── What a change tells the notifier ────────────────────────────────────────

/** What happened, for lib/ladder/notify.ts (it reads the rows again at send time). `actorId` 0 is the system (a lapse, a settled result). */
export type LadderEvent =
  | { type: "pairInvited"; pairId: number; actorId: number }
  | { type: "pairAnswered"; pairId: number; actorId: number; accepted: boolean }
  | { type: "pairEnded"; pairId: number; actorId: number; by: "player" | "admin" | "left_club" }
  | { type: "challenged"; challengeId: number; actorId: number }
  | { type: "challengeAnswered"; challengeId: number; actorId: number; accepted: boolean }
  | { type: "challengeCancelled"; challengeId: number; actorId: number; why: "withdrawn" | "pair_ended" | "admin" | "paused"; /** With why "paused": the pair that paused (the other pair is told). */ pausedPairId?: number }
  | { type: "challengeLapsed"; challengeId: number; actorId: 0 }
  | { type: "challengeExpired"; challengeId: number; actorId: 0 }
  | { type: "challengeSettled"; challengeId: number; actorId: 0 }
  /** The one "about 2 days left to answer" for the defender pair, claimed by the sweep (`reminded_at`). */
  | { type: "challengeReminder"; challengeId: number; actorId: 0 }
  /** The one "about 2 days left to play" for both pairs, claimed by the sweep (`play_reminded_at`). */
  | { type: "playReminder"; challengeId: number; actorId: 0 }
  /** A player started a holiday pause: the partner is told. */
  | { type: "pairPaused"; pairId: number; actorId: number; until: string }
  /** A pause ended: early by `actorId`, or (actor 0) by its date, claimed by the sweep. */
  | { type: "pauseEnded"; pairId: number; actorId: number; early: boolean }
  /** The admin ended the season: every pair on its final table is told where it finished. */
  | { type: "seasonEnded"; seasonId: number; actorId: 0 };

// ── Views ───────────────────────────────────────────────────────────────────

/** A person as the viewer may see them. `id` is for the admin console only: the API never sends it. */
export type PersonView = { id: number; name: string | null; you: boolean };

export type PairView = {
  id: number;
  name: string | null;
  /** 1 is the top; null for a pair that is not on the ladder. */
  position: number | null;
  status: "pending" | "active" | "retired";
  players: PersonView[];
  /** Ladder points: the bonuses this pair has won. */
  points: number;
  wins: number;
  losses: number;
  /** The viewer is one of the two. */
  mine: boolean;
  /** The viewer may challenge this pair now. */
  canChallenge: boolean;
  /** On a holiday pause until this instant (everyone in the club sees it); null when not paused. */
  pausedUntil: string | null;
  /** Nobody may challenge the pair before this instant (the grace days after a pause); null when not in grace. */
  protectedUntil: string | null;
};

export type ChallengeView = {
  id: number;
  status: "pending" | "accepted" | "declined" | "lapsed" | "played" | "expired" | "cancelled";
  challenger: PairView;
  defender: PairView;
  issuedAt: string;
  respondBy: string;
  playBy: string | null;
  settledAt: string | null;
  /** The game to play (and enter the result of); only for the four players and the club's admins. */
  openMatchId: number | null;
  winner: "challenger" | "defender" | null;
  forfeit: boolean;
  swapped: boolean;
  bonus: number;
  /** Which side the viewer is on, if either. */
  side: "challenger" | "defender" | null;
  canAnswer: boolean;
  canCancel: boolean;
  /** For the challenged pair while it may answer: declining now would give the challenger its place (it is past its free declines). Shown before they decide. */
  declineCostsPlace: boolean;
};

/** What the viewer's own active pair may do about a pause, for the pause form. */
export type PauseInfo = {
  maxDays: number;
  /** Pauses the two players may still start in the rolling 12 months. */
  left: number;
  /** When the next pause may start if none is left (the oldest one in the window ages out); null otherwise. */
  nextAt: string | null;
  /** Pending challenges that starting a pause would cancel (the person confirms first). */
  pending: number;
  /** Null when it may start; otherwise why not. */
  blocked: "already_paused" | "has_accepted" | "limit" | null;
};

export type MyPair = { pair: PairView; /** The viewer proposed it (and waits for the partner). */ proposedByMe: boolean; /** Only for an active pair. */ pause: PauseInfo | null };

/** One line of a season's final table. `pairId` is for the admin console only: the API never sends it. */
export type SeasonLineView = { pairId: number; position: number; points: number; name: string | null; players: PersonView[]; mine: boolean };
export type SeasonView = { id: number; endedAt: string; lines: SeasonLineView[] };

export type LadderView = {
  /** Active pairs, position 1 first. */
  pairs: PairView[];
  /** The viewer's own pending or active pair, if any. */
  me: MyPair | null;
  /** Challenges still going (waiting for an answer, or accepted and waiting for a result). */
  open: ChallengeView[];
  /** The last settled challenges, newest first. */
  recent: ChallengeView[];
  /** Pending pairs (admin only): the club's invitations not yet answered. */
  pending: PairView[];
  /** The final table of the season that ended last, if any. */
  lastSeason: SeasonView | null;
};

type PairRow = { id: number; name: string | null; position: number | null; status: PairView["status"]; a: number; b: number; createdBy: number; points: number; wins: number; losses: number; pausedUntil: string | null; protectedUntil: string | null };

const PAIR_SQL = `
  lp.id, lp.name, lp.position, lp.status, lp.player_a, lp.player_b, lp.created_by, lp.paused_until, lp.protected_until,
  -- Ladder points count from the club's latest season end: a season reset changes no challenge, it moves this line.
  (SELECT COALESCE(sum(c.bonus), 0)::int FROM ladder_challenges c WHERE c.tenant_id = lp.tenant_id AND c.winner_pair_id = lp.id
      AND c.settled_at > COALESCE((SELECT max(s.ended_at) FROM ladder_seasons s WHERE s.tenant_id = lp.tenant_id), '-infinity'::timestamptz)) AS points,
  (SELECT count(*)::int FROM ladder_challenges c WHERE c.tenant_id = lp.tenant_id AND c.winner_pair_id = lp.id) AS wins,
  (SELECT count(*)::int FROM ladder_challenges c WHERE c.tenant_id = lp.tenant_id AND c.winner_pair_id IS NOT NULL AND c.winner_pair_id <> lp.id
      AND (c.challenger_pair_id = lp.id OR c.defender_pair_id = lp.id)) AS losses`;

const pairRow = (r: Row): PairRow => ({
  id: Number(r.id),
  name: (r.name as string | null) ?? null,
  position: r.position === null ? null : Number(r.position),
  status: r.status as PairView["status"],
  a: Number(r.player_a),
  b: Number(r.player_b),
  createdBy: Number(r.created_by),
  points: Number(r.points),
  wins: Number(r.wins),
  losses: Number(r.losses),
  pausedUntil: iso(r.paused_until),
  protectedUntil: iso(r.protected_until),
});

/** Who the viewer may see by name (the polls rule), for these players. `involved` are people the viewer is playing with or against. */
async function personViews(db: Db, clubId: number, viewer: Viewer, ids: readonly number[], involved: ReadonlySet<number>): Promise<Map<number, PersonView>> {
  const out = new Map<number, PersonView>();
  if (ids.length === 0) return out;
  const rows = (
    await db.query(
      `SELECT p.id, p.deleted_at IS NULL AS live, p.leaderboard_visible AS visible, ${DISPLAY_NAME_SQL} AS name,
              (p.id <> $2 AND NOT ${notBlockedSql("$2", "p.id")}) AS blocked
         FROM players p WHERE p.id = ANY($1::int[])`,
      [[...new Set(ids)], viewer.playerId],
    )
  ).rows;
  for (const r of rows) {
    const pid = Number(r.id);
    const name = String(r.name ?? "").trim();
    const shown =
      r.live === true && name !== "" && (viewer.admin || pid === viewer.playerId || (r.blocked !== true && (involved.has(pid) || voterNameShown({ viewerId: viewer.playerId, voterId: pid, viewerIsAdmin: false, voterVisible: r.visible === true }))));
    out.set(pid, { id: pid, name: shown ? name : null, you: pid === viewer.playerId });
  }
  for (const id of ids) if (!out.has(id)) out.set(id, { id, name: null, you: id === viewer.playerId });
  return out;
}

type ChallengeRow = {
  id: number; status: ChallengeView["status"]; challengerPairId: number; defenderPairId: number; issuedBy: number; issuedAt: string; respondBy: string; respondedAt: string | null;
  playBy: string | null; settledAt: string | null; openMatchId: number | null; winnerPairId: number | null; forfeit: boolean; swapped: boolean; bonus: number;
};
const challengeRow = (r: Row): ChallengeRow => ({
  id: Number(r.id),
  status: r.status as ChallengeView["status"],
  challengerPairId: Number(r.challenger_pair_id),
  defenderPairId: Number(r.defender_pair_id),
  issuedBy: Number(r.issued_by),
  issuedAt: iso(r.issued_at)!,
  respondBy: iso(r.respond_by)!,
  respondedAt: iso(r.responded_at),
  playBy: iso(r.play_by),
  settledAt: iso(r.settled_at),
  openMatchId: r.open_match_id === null ? null : Number(r.open_match_id),
  winnerPairId: r.winner_pair_id === null ? null : Number(r.winner_pair_id),
  forfeit: r.forfeit === true,
  swapped: r.swapped === true,
  bonus: Number(r.bonus),
});

const CHALLENGE_SQL = `c.id, c.status, c.challenger_pair_id, c.defender_pair_id, c.issued_by, c.issued_at, c.respond_by, c.responded_at, c.play_by, c.settled_at, c.open_match_id, c.winner_pair_id, c.forfeit, c.swapped, c.bonus`;

/** The whole ladder as the viewer may see it: pairs, their own pair, the challenges going and the last ones settled. */
export async function loadLadder(db: Db, clubId: number, viewer: Viewer, now = new Date()): Promise<LadderView> {
  const active = (await db.query(`SELECT ${PAIR_SQL} FROM ladder_pairs lp WHERE lp.tenant_id = $1 AND lp.status = 'active' ORDER BY lp.position`, [clubId])).rows.map(pairRow);
  const mineRow = (await db.query(`SELECT ${PAIR_SQL} FROM ladder_pairs lp WHERE lp.tenant_id = $1 AND lp.status IN ('pending', 'active') AND $2 IN (lp.player_a, lp.player_b)`, [clubId, viewer.playerId])).rows.map(pairRow)[0] ?? null;
  const open = (await db.query(`SELECT ${CHALLENGE_SQL} FROM ladder_challenges c WHERE c.tenant_id = $1 AND c.status IN ('pending', 'accepted') ORDER BY c.issued_at, c.id`, [clubId])).rows.map(challengeRow);
  const recent = (await db.query(`SELECT ${CHALLENGE_SQL} FROM ladder_challenges c WHERE c.tenant_id = $1 AND c.status NOT IN ('pending', 'accepted') ORDER BY c.settled_at DESC, c.id DESC LIMIT ${RECENT_LIMIT}`, [clubId])).rows.map(challengeRow);
  const pending = viewer.admin ? (await db.query(`SELECT ${PAIR_SQL} FROM ladder_pairs lp WHERE lp.tenant_id = $1 AND lp.status = 'pending' ORDER BY lp.created_at, lp.id`, [clubId])).rows.map(pairRow) : [];

  // Pairs named only by a challenge (retired since) are read too.
  const known = new Map<number, PairRow>([...active, ...pending, ...(mineRow ? [mineRow] : [])].map((p) => [p.id, p]));
  const missing = [...new Set([...open, ...recent].flatMap((c) => [c.challengerPairId, c.defenderPairId]))].filter((id) => !known.has(id));
  if (missing.length > 0) for (const r of (await db.query(`SELECT ${PAIR_SQL} FROM ladder_pairs lp WHERE lp.tenant_id = $1 AND lp.id = ANY($2::int[])`, [clubId, missing])).rows.map(pairRow)) known.set(r.id, r);

  // The viewer's pair and, while challenges are open between pairs, their opponents: shown by name whatever the leaderboard setting says.
  const myPairId = mineRow && mineRow.status === "active" ? mineRow.id : null;
  const involved = new Set<number>();
  if (mineRow) [mineRow.a, mineRow.b].forEach((p) => involved.add(p));
  for (const c of open) {
    if (myPairId !== null && (c.challengerPairId === myPairId || c.defenderPairId === myPairId)) for (const id of [c.challengerPairId, c.defenderPairId]) {
      const p = known.get(id);
      if (p) [p.a, p.b].forEach((x) => involved.add(x));
    }
  }
  const people = await personViews(db, clubId, viewer, [...known.values()].flatMap((p) => [p.a, p.b]), involved);

  const busy = new Set(open.flatMap((c) => [c.challengerPairId, c.defenderPairId]));
  const mineActive = myPairId === null ? null : known.get(myPairId) ?? null;
  const cooldowns = new Map<number, string>();
  const rematches = new Map<number, string>();
  if (mineActive) {
    for (const r of (await db.query(`SELECT defender_pair_id, max(responded_at) AS at FROM ladder_challenges WHERE tenant_id = $1 AND challenger_pair_id = $2 AND status = 'declined' GROUP BY defender_pair_id`, [clubId, mineActive.id])).rows) cooldowns.set(Number(r.defender_pair_id), iso(r.at)!);
    for (const r of (
      await db.query(
        `SELECT CASE WHEN challenger_pair_id = $2 THEN defender_pair_id ELSE challenger_pair_id END AS other, max(settled_at) AS at
           FROM ladder_challenges WHERE tenant_id = $1 AND status = 'played' AND $2 IN (challenger_pair_id, defender_pair_id) GROUP BY 1`,
        [clubId, mineActive.id],
      )
    ).rows) rematches.set(Number(r.other), iso(r.at)!);
  }
  // The challenged pair is told before it decides whether a decline would give its place away.
  const costly = new Set<number>();
  if (myPairId !== null) for (const c of open) if (c.status === "pending" && c.defenderPairId === myPairId && (await declineGivesPlace(db, clubId, c, now))) costly.add(c.id);

  const view = (p: PairRow): PairView => ({
    pausedUntil: isPaused(p.pausedUntil, now) ? p.pausedUntil : null,
    protectedUntil: inPauseGrace(p.protectedUntil, now) ? p.protectedUntil : null,
    id: p.id,
    name: p.name,
    position: p.position,
    status: p.status,
    players: [people.get(p.a)!, people.get(p.b)!],
    points: p.points,
    wins: p.wins,
    losses: p.losses,
    mine: p.a === viewer.playerId || p.b === viewer.playerId,
    canChallenge:
      !!mineActive && p.status === "active" && p.id !== mineActive.id && mineActive.position !== null && p.position !== null &&
      reachProblem(mineActive.position, p.position) === null && !busy.has(p.id) && !busy.has(mineActive.id) &&
      pauseBlocksChallenge({ challengerPausedUntil: mineActive.pausedUntil, defenderPausedUntil: p.pausedUntil, defenderGraceUntil: p.protectedUntil, now }) === null && !inDeclineCooldown(cooldowns.get(p.id) ?? null, now) && !inRematchCooldown(rematches.get(p.id) ?? null, now),
  });
  const cView = (c: ChallengeRow): ChallengeView => {
    const challenger = known.get(c.challengerPairId)!;
    const defender = known.get(c.defenderPairId)!;
    const side = myPairId === null ? null : c.challengerPairId === myPairId ? "challenger" : c.defenderPairId === myPairId ? "defender" : null;
    const players = side !== null || viewer.admin;
    return {
      id: c.id,
      status: c.status,
      challenger: view(challenger),
      defender: view(defender),
      issuedAt: c.issuedAt,
      respondBy: c.respondBy,
      playBy: c.playBy,
      settledAt: c.settledAt,
      openMatchId: players ? c.openMatchId : null,
      winner: c.winnerPairId === null ? null : c.winnerPairId === c.challengerPairId ? "challenger" : "defender",
      forfeit: c.forfeit,
      swapped: c.swapped,
      bonus: c.bonus,
      side,
      canAnswer: side === "defender" && c.status === "pending" && !pendingOverdue(c.respondBy, now),
      canCancel: side === "challenger" && c.status === "pending",
      declineCostsPlace: side === "defender" && c.status === "pending" && costly.has(c.id),
    };
  };

  // What the viewer's own pair may do about a pause.
  let pause: PauseInfo | null = null;
  if (mineActive) {
    const mine = open.filter((c) => c.challengerPairId === mineActive.id || c.defenderPairId === mineActive.id);
    const ages = (
      await db.query(
        `SELECT pa.started_at FROM ladder_pauses pa JOIN ladder_pairs lp ON lp.tenant_id = pa.tenant_id AND lp.id = pa.pair_id
          WHERE pa.tenant_id = $1 AND lp.player_a = $2 AND lp.player_b = $3 AND pa.started_at >= $4 ORDER BY pa.started_at`,
        [clubId, mineActive.a, mineActive.b, pauseWindowStart(now).toISOString()],
      )
    ).rows.map((r) => iso(r.started_at)!);
    const left = Math.max(0, LADDER_RULES.pausesPerYear - ages.length);
    const problem = pauseProblem({ days: 1, pausedUntil: mineActive.pausedUntil, acceptedOpen: mine.some((c) => c.status === "accepted"), startedInWindow: ages.length, now });
    pause = {
      maxDays: LADDER_RULES.pauseMaxDays,
      left,
      nextAt: left === 0 && ages.length > 0 ? new Date(new Date(ages[ages.length - LADDER_RULES.pausesPerYear]!).getTime() + LADDER_RULES.pauseWindowDays * 86_400_000).toISOString() : null,
      pending: mine.filter((c) => c.status === "pending").length,
      blocked: problem === "bad_days" ? null : problem,
    };
  }

  return {
    pairs: active.map(view),
    me: mineRow ? { pair: view(mineRow), proposedByMe: mineRow.createdBy === viewer.playerId, pause } : null,
    open: open.map(cView),
    recent: recent.map(cView),
    pending: pending.map(view),
    lastSeason: (await loadSeasons(db, clubId, viewer, 1))[0] ?? null,
  };
}

/** The last `limit` seasons' final tables (newest first), names shown by the polls rule (an admin sees every name; a player their own pair's and those shown on the leaderboard). */
export async function loadSeasons(db: Db, clubId: number, viewer: Viewer, limit: number): Promise<SeasonView[]> {
  const seasons = (await db.query(`SELECT id, ended_at FROM ladder_seasons WHERE tenant_id = $1 ORDER BY ended_at DESC, id DESC LIMIT $2`, [clubId, limit])).rows;
  if (seasons.length === 0) return [];
  const rows = (
    await db.query(
      `SELECT r.season_id, r.pair_id, r.position, r.points, lp.name, lp.player_a, lp.player_b
         FROM ladder_season_results r JOIN ladder_pairs lp ON lp.tenant_id = r.tenant_id AND lp.id = r.pair_id
        WHERE r.tenant_id = $1 AND r.season_id = ANY($2::int[]) ORDER BY r.season_id, r.position`,
      [clubId, seasons.map((r) => Number(r.id))],
    )
  ).rows;
  // The viewer's own pair is shown by name whatever the leaderboard setting says.
  const involved = new Set<number>();
  for (const r of rows) if ([Number(r.player_a), Number(r.player_b)].includes(viewer.playerId)) [Number(r.player_a), Number(r.player_b)].forEach((x) => involved.add(x));
  const people = await personViews(db, clubId, viewer, rows.flatMap((r) => [Number(r.player_a), Number(r.player_b)]), involved);
  return seasons.map((s) => ({
    id: Number(s.id),
    endedAt: iso(s.ended_at)!,
    lines: rows
      .filter((r) => Number(r.season_id) === Number(s.id))
      .map((r) => ({
        pairId: Number(r.pair_id),
        position: Number(r.position),
        points: Number(r.points),
        name: (r.name as string | null) ?? null,
        players: [people.get(Number(r.player_a))!, people.get(Number(r.player_b))!],
        mine: [Number(r.player_a), Number(r.player_b)].includes(viewer.playerId),
      })),
  }));
}

export type PartnerOption = { id: number; name: string };

/**
 * Members the viewer could propose as a partner: active, a live account, not in
 * a pair already, not blocked either way, not suspended, and (the polls rule)
 * shown by name to the viewer. `q` narrows by name.
 */
export async function listPartners(db: Db, clubId: number, viewer: Viewer, q: string | null): Promise<PartnerOption[]> {
  const rows = (
    await db.query(
      `SELECT p.id, p.leaderboard_visible AS visible, ${DISPLAY_NAME_SQL} AS name
         FROM club_members cm JOIN players p ON p.id = cm.user_id AND p.deleted_at IS NULL
        WHERE cm.tenant_id = $1 AND cm.status = 'active' AND p.id <> $2
          AND NOT EXISTS (SELECT 1 FROM ladder_pairs lp WHERE lp.tenant_id = cm.tenant_id AND lp.status IN ('pending', 'active') AND p.id IN (lp.player_a, lp.player_b))
          AND ${notBlockedSql("$2", "p.id")} AND ${notSuspendedSql("p.id", "social")}
          AND ($3::text IS NULL OR lower(${DISPLAY_NAME_SQL}) LIKE '%' || lower($3) || '%')
        ORDER BY lower(${DISPLAY_NAME_SQL}), p.id LIMIT ${PARTNER_LIMIT * 4}`,
      [clubId, viewer.playerId, q && q.trim() ? q.trim().replace(/[\\%_]/g, "") : null],
    )
  ).rows;
  return rows
    .filter((r) => String(r.name ?? "").trim() !== "" && (viewer.admin || voterNameShown({ viewerId: viewer.playerId, voterId: Number(r.id), viewerIsAdmin: false, voterVisible: r.visible === true })))
    .slice(0, PARTNER_LIMIT)
    .map((r) => ({ id: Number(r.id), name: String(r.name).trim() }));
}

// ── Pairs ───────────────────────────────────────────────────────────────────

export type ProposeError = PairError | "not_member" | "partner_not_member" | "suspended" | "blocked" | "already_paired" | "partner_paired" | "ladder_full";
export type Change<T = unknown> = { changed: boolean; events: LadderEvent[] } & T;

/** Whether the person is free of a Community suspension (the same standing open games ask for). */
async function notSuspended(db: Db, playerId: number): Promise<boolean> {
  return (await db.query(`SELECT ${notSuspendedSql("p.id", "social")} AS ok FROM players p WHERE p.id = $1 AND p.deleted_at IS NULL`, [playerId])).rows[0]?.ok === true;
}

/** An active member of the club with a live account who may be put on a ladder. */
const OK_MEMBER = (who: string) => `EXISTS (SELECT 1 FROM club_members cm JOIN players p ON p.id = cm.user_id AND p.deleted_at IS NULL WHERE cm.tenant_id = $1 AND cm.user_id = ${who} AND cm.status = 'active')`;

/** Proposes a pair with `partnerId`; the partner is asked. A person is in one live pair at a time. */
export async function proposePair(pool: Pool, clubId: number, actorId: number, input: { partnerId: number; name?: string | null }): Promise<Result<{ pairId: number; events: LadderEvent[] }, ProposeError>> {
  const pair = normalisePair(actorId, input.partnerId);
  if (!pair.ok) return err(pair.code);
  const name = cleanPairName(input.name ?? null);
  if (!name.ok) return err(name.code);
  return inTx(pool, async (tx) => {
    await lock(tx, clubId);
    const who = (await tx.query(`SELECT ${OK_MEMBER("$2")} AS me, ${OK_MEMBER("$3")} AS partner`, [clubId, actorId, input.partnerId])).rows[0];
    if (who?.me !== true) return err("not_member");
    if (who.partner !== true) return err("partner_not_member");
    if (!(await notSuspended(tx, actorId))) return err("suspended");
    if (await blockedEitherWay(tx, actorId, input.partnerId)) return err("blocked");
    const taken = (await tx.query(`SELECT $2 IN (player_a, player_b) AS me FROM ladder_pairs WHERE tenant_id = $1 AND status IN ('pending', 'active') AND ($2 IN (player_a, player_b) OR $3 IN (player_a, player_b))`, [clubId, actorId, input.partnerId])).rows;
    if (taken.some((r) => r.me === true)) return err("already_paired");
    if (taken.length > 0) return err("partner_paired");
    const count = Number((await tx.query(`SELECT count(*)::int AS n FROM ladder_pairs WHERE tenant_id = $1 AND status IN ('pending', 'active')`, [clubId])).rows[0].n);
    if (count >= LADDER_RULES.maxPairs) return err("ladder_full");
    const made = (await tx.query(`INSERT INTO ladder_pairs (tenant_id, player_a, player_b, name, created_by) VALUES ($1, $2, $3, $4, $5) RETURNING id`, [clubId, pair.a, pair.b, name.name, actorId])).rows[0];
    const pairId = Number(made.id);
    return ok({ pairId, events: [{ type: "pairInvited", pairId, actorId } as LadderEvent] });
  });
}

export type PairAnswerError = "not_found" | "forbidden" | "not_pending" | "not_member" | "ladder_full";

/** The partner says yes (the pair joins the bottom of the ladder) or no. Answering twice the same way changes nothing. */
export async function answerPair(pool: Pool, clubId: number, actorId: number, pairId: number, accept: boolean): Promise<Result<Change, PairAnswerError>> {
  return inTx(pool, async (tx) => {
    await lock(tx, clubId);
    const p = (await tx.query(`SELECT status, player_a, player_b, created_by FROM ladder_pairs WHERE tenant_id = $1 AND id = $2 FOR UPDATE`, [clubId, pairId])).rows[0];
    if (!p) return err("not_found");
    // Only the person who was asked (not the one who proposed) answers.
    if (![Number(p.player_a), Number(p.player_b)].includes(actorId) || Number(p.created_by) === actorId) return err("forbidden");
    const status = String(p.status);
    if (status !== "pending") {
      // A repeat of what already happened is harmless; the other answer is refused.
      if ((accept && status === "active") || (!accept && status === "retired")) return ok({ changed: false, events: [] });
      return err("not_pending");
    }
    if (!accept) {
      await tx.query(`UPDATE ladder_pairs SET status = 'retired', retired_at = now(), updated_at = now() WHERE tenant_id = $1 AND id = $2`, [clubId, pairId]);
      return ok({ changed: true, events: [{ type: "pairAnswered", pairId, actorId, accepted: false } as LadderEvent] });
    }
    const members = (await tx.query(`SELECT ${OK_MEMBER("$2")} AS a, ${OK_MEMBER("$3")} AS b`, [clubId, p.player_a, p.player_b])).rows[0];
    if (members?.a !== true || members?.b !== true) return err("not_member");
    const n = Number((await tx.query(`SELECT count(*)::int AS n FROM ladder_pairs WHERE tenant_id = $1 AND status = 'active'`, [clubId])).rows[0].n);
    if (n >= LADDER_RULES.maxPairs) return err("ladder_full");
    await tx.query(`UPDATE ladder_pairs SET status = 'active', position = $3, activated_at = now(), updated_at = now() WHERE tenant_id = $1 AND id = $2`, [clubId, pairId, n + 1]);
    return ok({ changed: true, events: [{ type: "pairAnswered", pairId, actorId, accepted: true } as LadderEvent] });
  });
}

/** Takes a pair off the ladder inside a transaction (positions below close up) and cancels its open challenges. Returns the events. */
async function retireTx(tx: Db, clubId: number, pairId: number, actorId: number, by: "player" | "admin" | "left_club"): Promise<LadderEvent[]> {
  const cur = (await tx.query(`SELECT status, position FROM ladder_pairs WHERE tenant_id = $1 AND id = $2 FOR UPDATE`, [clubId, pairId])).rows[0];
  if (!cur || cur.status === "retired") return [];
  const events: LadderEvent[] = [];
  const cancelled = (
    await tx.query(
      `UPDATE ladder_challenges SET status = 'cancelled', settled_at = now(), updated_at = now()
        WHERE tenant_id = $1 AND status IN ('pending', 'accepted') AND $2 IN (challenger_pair_id, defender_pair_id) RETURNING id, open_match_id`,
      [clubId, pairId],
    )
  ).rows;
  const games = cancelled.map((c) => c.open_match_id).filter((x) => x !== null).map(Number);
  if (games.length > 0) await tx.query(`UPDATE open_matches SET cancelled_at = now(), updated_at = now() WHERE tenant_id = $1 AND id = ANY($2::int[]) AND cancelled_at IS NULL`, [clubId, games]);
  await tx.query(`UPDATE ladder_pairs SET status = 'retired', position = NULL, retired_at = now(), paused_until = NULL, protected_until = NULL, updated_at = now() WHERE tenant_id = $1 AND id = $2`, [clubId, pairId]);
  await tx.query(`UPDATE ladder_pauses SET ended_at = GREATEST(now(), started_at) WHERE tenant_id = $1 AND pair_id = $2 AND ended_at IS NULL`, [clubId, pairId]);
  if (cur.status === "active") await tx.query(`UPDATE ladder_pairs SET position = position - 1, updated_at = now() WHERE tenant_id = $1 AND status = 'active' AND position > $2`, [clubId, cur.position]);
  events.push({ type: "pairEnded", pairId, actorId, by });
  for (const c of cancelled) events.push({ type: "challengeCancelled", challengeId: Number(c.id), actorId, why: by === "admin" ? "admin" : "pair_ended" });
  return events;
}

export type LeaveError = "not_found" | "forbidden";

/**
 * A player of the pair ends it (or, while it waits for the partner's answer,
 * the person who proposed it takes it back). Its open challenges are cancelled
 * and the pairs below move up. Ending an ended pair changes nothing. A club
 * admin may end any pair (`admin`).
 */
export async function leavePair(pool: Pool, clubId: number, viewer: Viewer, pairId: number): Promise<Result<Change, LeaveError>> {
  return inTx(pool, async (tx) => {
    await lock(tx, clubId);
    const p = (await tx.query(`SELECT status, player_a, player_b FROM ladder_pairs WHERE tenant_id = $1 AND id = $2`, [clubId, pairId])).rows[0];
    if (!p) return err("not_found");
    const inIt = [Number(p.player_a), Number(p.player_b)].includes(viewer.playerId);
    if (!inIt && !viewer.admin) return err("forbidden");
    if (p.status === "retired") return ok({ changed: false, events: [] });
    const events = await retireTx(tx, clubId, pairId, viewer.playerId, inIt ? "player" : "admin");
    return ok({ changed: events.length > 0, events });
  });
}

// ── Challenges ──────────────────────────────────────────────────────────────

export type ChallengeError =
  | "not_member" | "suspended" | "no_pair" | "not_found" | "not_active" | "not_above" | "too_far" | "busy" | "defender_busy" | "cooldown" | "blocked"
  | "paused" | "defender_paused" | "defender_resting";

/** The pair of `playerId` that is on the ladder, or null. */
const activePairOf = async (tx: Db, clubId: number, playerId: number) =>
  (await tx.query(`SELECT id, position, player_a, player_b, paused_until, protected_until FROM ladder_pairs WHERE tenant_id = $1 AND status = 'active' AND $2 IN (player_a, player_b) FOR UPDATE`, [clubId, playerId])).rows[0] ?? null;

/** A pair challenges the pair `defenderPairId`, up to three places above it. The challenged pair has seven days to answer. */
export async function issueChallenge(pool: Pool, clubId: number, actorId: number, defenderPairId: number, now = new Date()): Promise<Result<{ challengeId: number; events: LadderEvent[] }, ChallengeError>> {
  return inTx(pool, async (tx) => {
    await lock(tx, clubId);
    const who = (await tx.query(`SELECT ${OK_MEMBER("$2")} AS me`, [clubId, actorId])).rows[0];
    if (who?.me !== true) return err("not_member");
    if (!(await notSuspended(tx, actorId))) return err("suspended");
    const mine = await activePairOf(tx, clubId, actorId);
    if (!mine) return err("no_pair");
    const theirs = (await tx.query(`SELECT id, position, status, player_a, player_b, paused_until, protected_until FROM ladder_pairs WHERE tenant_id = $1 AND id = $2 FOR UPDATE`, [clubId, defenderPairId])).rows[0];
    if (!theirs) return err("not_found");
    if (theirs.status !== "active") return err("not_active");
    // A pair on a holiday pause cannot challenge, nobody can challenge it, and nobody can for the grace days after it ends.
    const paused = pauseBlocksChallenge({ challengerPausedUntil: iso(mine.paused_until), defenderPausedUntil: iso(theirs.paused_until), defenderGraceUntil: iso(theirs.protected_until), now });
    if (paused) return err(paused);
    const reach = reachProblem(Number(mine.position), Number(theirs.position));
    if (reach) return err(reach);
    // Neither pair is in another challenge; and nobody on the other pair has blocked, or been blocked by, the challenger.
    const busy = (await tx.query(`SELECT challenger_pair_id, defender_pair_id FROM ladder_challenges WHERE tenant_id = $1 AND status IN ('pending', 'accepted') AND (challenger_pair_id = ANY($2::int[]) OR defender_pair_id = ANY($2::int[]))`, [clubId, [Number(mine.id), defenderPairId]])).rows;
    if (busy.some((r) => [Number(r.challenger_pair_id), Number(r.defender_pair_id)].includes(Number(mine.id)))) return err("busy");
    if (busy.length > 0) return err("defender_busy");
    const declined = (await tx.query(`SELECT max(responded_at) AS at FROM ladder_challenges WHERE tenant_id = $1 AND challenger_pair_id = $2 AND defender_pair_id = $3 AND status = 'declined'`, [clubId, mine.id, defenderPairId])).rows[0];
    if (inDeclineCooldown(iso(declined?.at), now)) return err("cooldown");
    // No instant rematch: two pairs that just played a challenge (either way round) wait before challenging each other again.
    const played = (await tx.query(`SELECT max(settled_at) AS at FROM ladder_challenges WHERE tenant_id = $1 AND status = 'played' AND ((challenger_pair_id = $2 AND defender_pair_id = $3) OR (challenger_pair_id = $3 AND defender_pair_id = $2))`, [clubId, mine.id, defenderPairId])).rows[0];
    if (inRematchCooldown(iso(played?.at), now)) return err("cooldown");
    if ((await blockedEitherWay(tx, actorId, Number(theirs.player_a))) || (await blockedEitherWay(tx, actorId, Number(theirs.player_b)))) return err("blocked");
    const made = (
      await tx.query(
        `INSERT INTO ladder_challenges (tenant_id, challenger_pair_id, defender_pair_id, challenger_position, defender_position, issued_by, issued_at, respond_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
        [clubId, mine.id, defenderPairId, mine.position, theirs.position, actorId, now.toISOString(), respondBy(now).toISOString()],
      )
    ).rows[0];
    const challengeId = Number(made.id);
    return ok({ challengeId, events: [{ type: "challenged", challengeId, actorId } as LadderEvent] });
  });
}

export type AnswerError = "not_found" | "forbidden" | "not_pending" | "too_late" | "players_invalid";

/**
 * The challenged pair answers. Yes: an open game of the four players is made
 * (starting now, so the result can be entered as soon as it is played) and the
 * pairs have 14 days to play it. No: the challenge is declined (the same pair
 * can't challenge again for 7 days); past the pair's one free decline in 30
 * days, the decline gives the challenger its place (`declineGivesPlace`, which
 * the app shows the pair before they answer). After the answer window an answer is
 * `too_late` (the sweep lapses it). Answering the same way twice changes nothing.
 */
export async function answerChallenge(pool: Pool, clubId: number, actorId: number, id: number, accept: boolean, now = new Date()): Promise<Result<Change, AnswerError>> {
  return inTx(pool, async (tx) => {
    await lock(tx, clubId);
    const c = (await tx.query(`SELECT c.*, d.player_a AS d_a, d.player_b AS d_b, ch.player_a AS c_a, ch.player_b AS c_b FROM ladder_challenges c
                                JOIN ladder_pairs d ON d.tenant_id = c.tenant_id AND d.id = c.defender_pair_id
                                JOIN ladder_pairs ch ON ch.tenant_id = c.tenant_id AND ch.id = c.challenger_pair_id
                               WHERE c.tenant_id = $1 AND c.id = $2 FOR UPDATE OF c`, [clubId, id])).rows[0];
    if (!c) return err("not_found");
    if (![Number(c.d_a), Number(c.d_b)].includes(actorId)) return err("forbidden");
    if (c.status !== "pending") {
      if ((accept && c.status === "accepted") || (!accept && c.status === "declined")) return ok({ changed: false, events: [] });
      return err("not_pending");
    }
    if (pendingOverdue(iso(c.respond_by)!, now)) return err("too_late");
    if (!accept) {
      // Past the pair's free declines, a decline gives the challenger its place: a swap with no game, no points, no win or loss.
      const givesPlace = await declineGivesPlace(tx, clubId, { id, challengerPairId: Number(c.challenger_pair_id), defenderPairId: Number(c.defender_pair_id) }, now);
      if (givesPlace) await swapTx(tx, clubId, Number(c.challenger_pair_id), Number(c.defender_pair_id));
      await tx.query(`UPDATE ladder_challenges SET status = 'declined', responded_by = $3, responded_at = $4, settled_at = $4, swapped = $5, updated_at = now() WHERE tenant_id = $1 AND id = $2`, [clubId, id, actorId, now.toISOString(), givesPlace]);
      return ok({ changed: true, events: [{ type: "challengeAnswered", challengeId: id, actorId, accepted: false } as LadderEvent] });
    }
    const players = [Number(c.c_a), Number(c.c_b), Number(c.d_a), Number(c.d_b)];
    const all = (await tx.query(`SELECT count(*)::int AS n FROM club_members cm JOIN players p ON p.id = cm.user_id AND p.deleted_at IS NULL WHERE cm.tenant_id = $1 AND cm.status = 'active' AND cm.user_id = ANY($2::int[])`, [clubId, players])).rows[0];
    if (Number(all?.n) !== 4) return err("players_invalid");
    // The game is the challenger's (they are its poster) and starts now: its result can be entered at once.
    const game = (await tx.query(`INSERT INTO open_matches (tenant_id, created_by, starts_at, slots, filled, discipline) VALUES ($1, $2, $3, 4, 4, 'doubles') RETURNING id`, [clubId, c.issued_by, now.toISOString()])).rows[0];
    await tx.query(`INSERT INTO open_match_players (tenant_id, match_id, player_id) SELECT $1, $2, x FROM unnest($3::int[]) AS x`, [clubId, game.id, players]);
    await tx.query(
      `UPDATE ladder_challenges SET status = 'accepted', responded_by = $3, responded_at = $4, open_match_id = $5, play_by = $6, updated_at = now() WHERE tenant_id = $1 AND id = $2`,
      [clubId, id, actorId, now.toISOString(), game.id, playBy(now).toISOString()],
    );
    return ok({ changed: true, events: [{ type: "challengeAnswered", challengeId: id, actorId, accepted: true } as LadderEvent] });
  });
}

export type CancelError = "not_found" | "forbidden" | "not_pending";

/** The challenging pair takes back a challenge nobody has answered; a club admin may cancel one that was accepted too. */
export async function cancelChallenge(pool: Pool, clubId: number, viewer: Viewer, id: number): Promise<Result<Change, CancelError>> {
  return inTx(pool, async (tx) => {
    await lock(tx, clubId);
    const c = (await tx.query(`SELECT c.status, c.open_match_id, ch.player_a, ch.player_b FROM ladder_challenges c JOIN ladder_pairs ch ON ch.tenant_id = c.tenant_id AND ch.id = c.challenger_pair_id WHERE c.tenant_id = $1 AND c.id = $2 FOR UPDATE OF c`, [clubId, id])).rows[0];
    if (!c) return err("not_found");
    const mine = [Number(c.player_a), Number(c.player_b)].includes(viewer.playerId);
    if (!mine && !viewer.admin) return err("forbidden");
    if (c.status === "cancelled") return ok({ changed: false, events: [] });
    if (c.status !== "pending" && !(viewer.admin && c.status === "accepted")) return err("not_pending");
    await tx.query(`UPDATE ladder_challenges SET status = 'cancelled', settled_at = now(), updated_at = now() WHERE tenant_id = $1 AND id = $2`, [clubId, id]);
    if (c.open_match_id !== null) await tx.query(`UPDATE open_matches SET cancelled_at = now(), updated_at = now() WHERE tenant_id = $1 AND id = $2 AND cancelled_at IS NULL`, [clubId, c.open_match_id]);
    return ok({ changed: true, events: [{ type: "challengeCancelled", challengeId: id, actorId: viewer.playerId, why: mine ? "withdrawn" : "admin" } as LadderEvent] });
  });
}

// ── Pausing ─────────────────────────────────────────────────────────────────

export type PauseStartError = "not_found" | "forbidden" | "not_active" | PauseError | "confirm_cancel";

/**
 * A player of the pair starts a holiday pause of `days` days (1 to 21; at most twice in a rolling 12 months for the same two
 * players). Refused while the pair is in an accepted challenge (a game is arranged: finish or cancel it first). Pending
 * challenges the pair is in are cancelled (nobody moves, no points), but only once the caller says it knows
 * (`confirmCancel`); without it the answer is `confirm_cancel` and nothing changes. The place is kept; the pair cannot
 * challenge or be challenged until the pause ends, and for `pauseGraceDays` more nobody can challenge it.
 */
export async function startPause(pool: Pool, clubId: number, actorId: number, pairId: number, input: { days: number; confirmCancel?: boolean }, now = new Date()): Promise<Result<Change, PauseStartError>> {
  return inTx(pool, async (tx) => {
    await lock(tx, clubId);
    const p = (await tx.query(`SELECT id, status, player_a, player_b, paused_until FROM ladder_pairs WHERE tenant_id = $1 AND id = $2 FOR UPDATE`, [clubId, pairId])).rows[0];
    if (!p) return err("not_found");
    if (![Number(p.player_a), Number(p.player_b)].includes(actorId)) return err("forbidden");
    if (p.status !== "active") return err("not_active");
    const open = (await tx.query(`SELECT id, status, open_match_id FROM ladder_challenges WHERE tenant_id = $1 AND status IN ('pending', 'accepted') AND $2 IN (challenger_pair_id, defender_pair_id) ORDER BY id FOR UPDATE`, [clubId, pairId])).rows;
    const used = Number(
      (
        await tx.query(
          `SELECT count(*)::int AS n FROM ladder_pauses pa JOIN ladder_pairs lp ON lp.tenant_id = pa.tenant_id AND lp.id = pa.pair_id
            WHERE pa.tenant_id = $1 AND lp.player_a = $2 AND lp.player_b = $3 AND pa.started_at >= $4`,
          [clubId, p.player_a, p.player_b, pauseWindowStart(now).toISOString()],
        )
      ).rows[0].n,
    );
    const problem = pauseProblem({ days: input.days, pausedUntil: iso(p.paused_until), acceptedOpen: open.some((c) => c.status === "accepted"), startedInWindow: used, now });
    if (problem) return err(problem);
    const pending = open.filter((c) => c.status === "pending");
    if (pending.length > 0 && input.confirmCancel !== true) return err("confirm_cancel");
    const until = pauseEnd(now, input.days);
    const events: LadderEvent[] = [];
    for (const c of pending) {
      await tx.query(`UPDATE ladder_challenges SET status = 'cancelled', settled_at = $3, updated_at = now() WHERE tenant_id = $1 AND id = $2 AND status = 'pending'`, [clubId, c.id, now.toISOString()]);
      events.push({ type: "challengeCancelled", challengeId: Number(c.id), actorId, why: "paused", pausedPairId: pairId });
    }
    await tx.query(`INSERT INTO ladder_pauses (tenant_id, pair_id, started_by, started_at, until_at, cancelled_challenges) VALUES ($1, $2, $3, $4, $5, $6)`, [clubId, pairId, actorId, now.toISOString(), until.toISOString(), pending.length]);
    await tx.query(`UPDATE ladder_pairs SET paused_until = $3, protected_until = $4, updated_at = now() WHERE tenant_id = $1 AND id = $2`, [clubId, pairId, until.toISOString(), graceEnd(until).toISOString()]);
    events.unshift({ type: "pairPaused", pairId, actorId, until: until.toISOString() });
    return ok({ changed: true, events });
  });
}

export type PauseEndError = "not_found" | "forbidden";

/** A player of the pair ends its pause early: the pair is back on the ladder at once, and nobody may challenge it for `pauseGraceDays`. Ending a pause that is not going changes nothing. */
export async function endPause(pool: Pool, clubId: number, actorId: number, pairId: number, now = new Date()): Promise<Result<Change, PauseEndError>> {
  return inTx(pool, async (tx) => {
    await lock(tx, clubId);
    const p = (await tx.query(`SELECT status, player_a, player_b, paused_until FROM ladder_pairs WHERE tenant_id = $1 AND id = $2 FOR UPDATE`, [clubId, pairId])).rows[0];
    if (!p) return err("not_found");
    if (![Number(p.player_a), Number(p.player_b)].includes(actorId)) return err("forbidden");
    if (p.status !== "active" || !isPaused(iso(p.paused_until), now)) return ok({ changed: false, events: [] });
    await tx.query(`UPDATE ladder_pairs SET paused_until = NULL, protected_until = $3, updated_at = now() WHERE tenant_id = $1 AND id = $2`, [clubId, pairId, graceEnd(now).toISOString()]);
    await tx.query(`UPDATE ladder_pauses SET ended_at = GREATEST($3::timestamptz, started_at), ended_by = $4 WHERE tenant_id = $1 AND pair_id = $2 AND ended_at IS NULL`, [clubId, pairId, now.toISOString(), actorId]);
    return ok({ changed: true, events: [{ type: "pauseEnded", pairId, actorId, early: true }] });
  });
}

// ── Settling ────────────────────────────────────────────────────────────────

/** Swaps two pairs' places in one statement (the unique index is checked at its end). */
async function swapTx(tx: Db, clubId: number, a: number, b: number): Promise<void> {
  await tx.query(
    `UPDATE ladder_pairs SET position = CASE id WHEN $2 THEN (SELECT position FROM ladder_pairs WHERE tenant_id = $1 AND id = $3) ELSE (SELECT position FROM ladder_pairs WHERE tenant_id = $1 AND id = $2) END, updated_at = now()
      WHERE tenant_id = $1 AND id IN ($2, $3) AND status = 'active'`,
    [clubId, a, b],
  );
}

/**
 * A result was validated: if it is the result of an accepted challenge's game,
 * settle the challenge. The winner is the pair whose two players were on the
 * winning side. A challenger who won swaps places with the pair above (when
 * they still stand that way) and earns the bonus ladder points; a defender who
 * won keeps their place. Settling twice changes nothing.
 */
export async function settleAfterResult(pool: Pool, clubId: number, resultId: number): Promise<Change> {
  return inTx(pool, async (tx) => {
    await lock(tx, clubId);
    return settleTx(tx, clubId, resultId);
  });
}

/** The settling itself, inside a transaction that holds the club's lock. */
async function settleTx(tx: Db, clubId: number, resultId: number): Promise<Change> {
  {
    const r = (await tx.query(`SELECT open_match_id, status, winner FROM match_results WHERE tenant_id = $1 AND id = $2`, [clubId, resultId])).rows[0];
    if (!r || r.status !== "validated") return { changed: false, events: [] };
    const c = (
      await tx.query(
        `SELECT c.id, c.challenger_pair_id, c.defender_pair_id, ch.player_a AS c_a, ch.player_b AS c_b, d.player_a AS d_a, d.player_b AS d_b
           FROM ladder_challenges c
           JOIN ladder_pairs ch ON ch.tenant_id = c.tenant_id AND ch.id = c.challenger_pair_id
           JOIN ladder_pairs d ON d.tenant_id = c.tenant_id AND d.id = c.defender_pair_id
          WHERE c.tenant_id = $1 AND c.open_match_id = $2 AND c.status = 'accepted' FOR UPDATE OF c`,
        [clubId, r.open_match_id],
      )
    ).rows[0];
    if (!c) return { changed: false, events: [] };
    const sides = (await tx.query(`SELECT side, player_id FROM match_result_players WHERE tenant_id = $1 AND result_id = $2`, [clubId, resultId])).rows;
    const on = (s: string) => sides.filter((x) => x.side === s).map((x) => Number(x.player_id));
    const won = winningPair(r.winner as "a" | "b", { a: on("a"), b: on("b") }, [Number(c.c_a), Number(c.c_b)], [Number(c.d_a), Number(c.d_b)]);
    // Someone other than the two pairs played it: not this challenge's result.
    if (won === null) return { changed: false, events: [] };
    const pos = (await tx.query(`SELECT id, position FROM ladder_pairs WHERE tenant_id = $1 AND id IN ($2, $3) AND status = 'active'`, [clubId, c.challenger_pair_id, c.defender_pair_id])).rows;
    const cp = pos.find((p) => Number(p.id) === Number(c.challenger_pair_id))?.position;
    const dp = pos.find((p) => Number(p.id) === Number(c.defender_pair_id))?.position;
    // Both still on the ladder and the challenger still below: they swap. Otherwise a win only earns its points.
    const canSwap = cp !== undefined && dp !== undefined && Number(cp) > Number(dp);
    const s = settlement({ challengerWon: won === "challenger", forfeit: false });
    const swap = s.swap && canSwap;
    if (swap) await swapTx(tx, clubId, Number(c.challenger_pair_id), Number(c.defender_pair_id));
    const winnerPair = won === "challenger" ? Number(c.challenger_pair_id) : Number(c.defender_pair_id);
    await tx.query(
      `UPDATE ladder_challenges SET status = 'played', settled_at = clock_timestamp(), winner_pair_id = $3, swapped = $4, bonus = $5, updated_at = now() WHERE tenant_id = $1 AND id = $2`,
      [clubId, c.id, winnerPair, swap, s.bonus],
    );
    return { changed: true, events: [{ type: "challengeSettled", challengeId: Number(c.id), actorId: 0 } as LadderEvent] };
  }
}

/**
 * The club's housekeeping, safe to run any time and as often as wanted:
 * - a challenge nobody answered in 7 days lapses: a forfeit win for the
 *   challenger (the pairs swap, no bonus) unless that pair already climbed
 *   without playing (a forfeit, or a place a decline gave it) in the last 30
 *   days, then nobody moves;
 * - an accepted challenge not played in 14 days expires (its game is cancelled,
 *   nobody moves);
 * - a pair with a player who is no longer an active member of the club leaves
 *   the ladder (the pairs below move up);
 * - a challenge with `LADDER_RULES.remindDays` days or fewer left (to answer, or
 *   once accepted to play) is marked reminded and reported once, in the same
 *   UPDATE that checks it is still open and unreminded, so a retried or
 *   parallel run cannot report it twice (`reminded_at`, `play_reminded_at`).
 */
export async function sweepLadder(pool: Pool, clubId: number, now = new Date()): Promise<Change> {
  return inTx(pool, async (tx) => {
    await lock(tx, clubId);
    const events: LadderEvent[] = [];

    // Pauses that ran out: the pair is back (the pause is judged by the clock anyway; this tidies the row, closes the record and tells the pair).
    const ran = (await tx.query(`SELECT id, paused_until FROM ladder_pairs WHERE tenant_id = $1 AND paused_until IS NOT NULL AND paused_until <= $2 ORDER BY id FOR UPDATE`, [clubId, now.toISOString()])).rows;
    for (const r of ran) {
      await tx.query(`UPDATE ladder_pairs SET paused_until = NULL, updated_at = now() WHERE tenant_id = $1 AND id = $2`, [clubId, r.id]);
      await tx.query(`UPDATE ladder_pauses SET ended_at = until_at WHERE tenant_id = $1 AND pair_id = $2 AND ended_at IS NULL`, [clubId, r.id]);
      events.push({ type: "pauseEnded", pairId: Number(r.id), actorId: 0, early: false });
    }

    // Pairs with a player who left the club or whose account is gone.
    const gone = (
      await tx.query(
        `SELECT lp.id FROM ladder_pairs lp WHERE lp.tenant_id = $1 AND lp.status IN ('pending', 'active') AND NOT (${OK_MEMBER("lp.player_a")} AND ${OK_MEMBER("lp.player_b")}) ORDER BY lp.id`,
        [clubId],
      )
    ).rows;
    for (const g of gone) events.push(...(await retireTx(tx, clubId, Number(g.id), 0, "left_club")));

    // An accepted challenge whose game has a validated result that nothing settled (the refresh after the result failed): settle it now.
    const stuck = (
      await tx.query(
        `SELECT m.id FROM ladder_challenges c JOIN match_results m ON m.tenant_id = c.tenant_id AND m.open_match_id = c.open_match_id AND m.status = 'validated'
          WHERE c.tenant_id = $1 AND c.status = 'accepted' ORDER BY m.id`,
        [clubId],
      )
    ).rows;
    for (const m of stuck) events.push(...(await settleTx(tx, clubId, Number(m.id))).events);

    const pending = (await tx.query(`SELECT c.id, c.challenger_pair_id, c.defender_pair_id, c.respond_by FROM ladder_challenges c WHERE c.tenant_id = $1 AND c.status = 'pending' AND c.respond_by <= $2 AND ${NOT_PAUSED("c", "$2")} ORDER BY c.respond_by, c.id FOR UPDATE`, [clubId, now.toISOString()])).rows;
    for (const c of pending) {
      if (!pendingOverdue(iso(c.respond_by)!, now)) continue;
      const last = await lastFreeClimb(tx, clubId, Number(c.challenger_pair_id));
      const pos = (await tx.query(`SELECT id, position FROM ladder_pairs WHERE tenant_id = $1 AND id IN ($2, $3) AND status = 'active'`, [clubId, c.challenger_pair_id, c.defender_pair_id])).rows;
      const cp = pos.find((p) => Number(p.id) === Number(c.challenger_pair_id))?.position;
      const dp = pos.find((p) => Number(p.id) === Number(c.defender_pair_id))?.position;
      const forfeit = lapseOutcome(last, now) === "forfeit" && cp !== undefined && dp !== undefined && Number(cp) > Number(dp);
      if (forfeit) await swapTx(tx, clubId, Number(c.challenger_pair_id), Number(c.defender_pair_id));
      await tx.query(
        `UPDATE ladder_challenges SET status = 'lapsed', settled_at = $3, forfeit = $4, swapped = $4, winner_pair_id = CASE WHEN $4 THEN challenger_pair_id END, updated_at = now() WHERE tenant_id = $1 AND id = $2`,
        [clubId, c.id, now.toISOString(), forfeit],
      );
      events.push({ type: "challengeLapsed", challengeId: Number(c.id), actorId: 0 });
    }

    const accepted = (await tx.query(`SELECT c.id, c.play_by, c.open_match_id FROM ladder_challenges c WHERE c.tenant_id = $1 AND c.status = 'accepted' AND c.play_by <= $2 AND ${NOT_PAUSED("c", "$2")} ORDER BY c.play_by, c.id FOR UPDATE`, [clubId, now.toISOString()])).rows;
    for (const c of accepted) {
      if (!acceptedOverdue(iso(c.play_by)!, now)) continue;
      await tx.query(`UPDATE ladder_challenges SET status = 'expired', settled_at = $3, updated_at = now() WHERE tenant_id = $1 AND id = $2`, [clubId, c.id, now.toISOString()]);
      await tx.query(`UPDATE open_matches SET cancelled_at = now(), updated_at = now() WHERE tenant_id = $1 AND id = $2 AND cancelled_at IS NULL`, [clubId, c.open_match_id]);
      events.push({ type: "challengeExpired", challengeId: Number(c.id), actorId: 0 });
    }

    // One reminder per deadline, claimed before it is sent (at most once; if the send then fails nobody is told twice). After the
    // lapses and expiries above, so a challenge that just ended is never reminded; `reminderDue` in the rules is the same test.
    const window = LADDER_RULES.remindDays;
    const answer = (
      await tx.query(
        `UPDATE ladder_challenges SET reminded_at = $2::timestamptz
          WHERE tenant_id = $1 AND status = 'pending' AND reminded_at IS NULL AND ${NOT_PAUSED("ladder_challenges", "$2::timestamptz")}
            AND respond_by > $2::timestamptz AND respond_by <= $2::timestamptz + make_interval(days => $3) AND respond_by - issued_at > make_interval(days => $3)
        RETURNING id`,
        [clubId, now.toISOString(), window],
      )
    ).rows;
    for (const r of answer.sort((x, y) => Number(x.id) - Number(y.id))) events.push({ type: "challengeReminder", challengeId: Number(r.id), actorId: 0 });
    const play = (
      await tx.query(
        `UPDATE ladder_challenges SET play_reminded_at = $2::timestamptz
          WHERE tenant_id = $1 AND status = 'accepted' AND play_reminded_at IS NULL AND ${NOT_PAUSED("ladder_challenges", "$2::timestamptz")}
            AND play_by > $2::timestamptz AND play_by <= $2::timestamptz + make_interval(days => $3) AND play_by - responded_at > make_interval(days => $3)
        RETURNING id`,
        [clubId, now.toISOString(), window],
      )
    ).rows;
    for (const r of play.sort((x, y) => Number(x.id) - Number(y.id))) events.push({ type: "playReminder", challengeId: Number(r.id), actorId: 0 });
    return { changed: events.length > 0, events };
  });
}

/** Whether a sweep would change anything: a cheap read, so a read of the ladder only takes the lock when it has to. */
export async function sweepDue(db: Db, clubId: number, now = new Date()): Promise<boolean> {
  const r = (
    await db.query(
      `SELECT EXISTS (SELECT 1 FROM ladder_challenges c WHERE c.tenant_id = $1 AND ((c.status = 'pending' AND c.respond_by <= $2) OR (c.status = 'accepted' AND c.play_by <= $2))) AS due,
              EXISTS (SELECT 1 FROM ladder_pairs lp WHERE lp.tenant_id = $1 AND lp.status IN ('pending', 'active') AND NOT (${OK_MEMBER("lp.player_a")} AND ${OK_MEMBER("lp.player_b")})) AS gone,
              EXISTS (SELECT 1 FROM ladder_challenges c JOIN match_results m ON m.tenant_id = c.tenant_id AND m.open_match_id = c.open_match_id AND m.status = 'validated' WHERE c.tenant_id = $1 AND c.status = 'accepted') AS stuck,
              EXISTS (SELECT 1 FROM ladder_pairs lp WHERE lp.tenant_id = $1 AND lp.paused_until IS NOT NULL AND lp.paused_until <= $2) AS ran`,
      [clubId, now.toISOString()],
    )
  ).rows[0];
  return r?.due === true || r?.gone === true || r?.stuck === true || r?.ran === true;
}

// ── Seasons ─────────────────────────────────────────────────────────────────

export type SeasonError = "stale" | "empty";

/**
 * The club admin ends the season: the final table (each active pair's place and ladder points, as they stand) is saved, and
 * from then on points count only what is won afterwards (nothing is deleted or rewritten; see `PAIR_SQL`). Places are kept.
 * `lastSeenSeasonId` is the latest season the admin saw when the page was made (null if none): if another season was ended
 * since (a double tap, a second admin) the answer is `stale` and nothing changes, so a season is never ended twice by accident.
 * `empty`: no pair is on the ladder, so there is nothing to record.
 */
export async function endSeason(pool: Pool, clubId: number, actorId: number, lastSeenSeasonId: number | null): Promise<Result<{ seasonId: number; changed: true; events: LadderEvent[] }, SeasonError>> {
  return inTx(pool, async (tx) => {
    await lock(tx, clubId);
    const latest = (await tx.query(`SELECT max(id)::int AS id FROM ladder_seasons WHERE tenant_id = $1`, [clubId])).rows[0]?.id;
    if ((latest === null || latest === undefined ? null : Number(latest)) !== lastSeenSeasonId) return err("stale");
    const pairs = (await tx.query(`SELECT ${PAIR_SQL} FROM ladder_pairs lp WHERE lp.tenant_id = $1 AND lp.status = 'active' ORDER BY lp.position`, [clubId])).rows.map(pairRow);
    const lines = finalStandings(pairs);
    if (lines.length === 0) return err("empty");
    // clock_timestamp(), taken under the club's lock: a result that settles afterwards is stamped later, so it counts in the next season.
    const season = (await tx.query(`INSERT INTO ladder_seasons (tenant_id, ended_by, ended_at) VALUES ($1, $2, clock_timestamp()) RETURNING id`, [clubId, actorId])).rows[0];
    const seasonId = Number(season.id);
    await tx.query(
      `INSERT INTO ladder_season_results (tenant_id, season_id, pair_id, position, points) SELECT $1, $2, x.pair_id, x.position, x.points FROM unnest($3::int[], $4::int[], $5::int[]) AS x(pair_id, position, points)`,
      [clubId, seasonId, lines.map((l) => l.pairId), lines.map((l) => l.position), lines.map((l) => l.points)],
    );
    return ok({ seasonId, changed: true as const, events: [{ type: "seasonEnded", seasonId, actorId: 0 } as LadderEvent] });
  });
}

/** The month and day the club's season is suggested to end on ("12-01" when never set). Nothing runs at that date: the admin ends the season. */
export async function seasonEndSetting(db: Db, clubId: number): Promise<{ month: number; day: number }> {
  const r = (await db.query(`SELECT value FROM club_settings WHERE tenant_id = $1 AND key = 'ladder_season_end'`, [clubId])).rows[0];
  return parseSeasonEnd(r?.value) ?? LADDER_RULES.seasonEnd;
}

/** Saves the suggested season end date ("MM-DD"). False when it is not a real day. */
export async function saveSeasonEndSetting(db: Db, clubId: number, actorId: number, month: number, day: number): Promise<boolean> {
  const e = parseSeasonEnd(formatSeasonEnd({ month, day }));
  if (!e || e.month !== month || e.day !== day) return false;
  await db.query(
    `INSERT INTO club_settings (tenant_id, key, value, updated_by) VALUES ($1, 'ladder_season_end', to_jsonb($2::text), $3)
     ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = EXCLUDED.updated_by`,
    [clubId, formatSeasonEnd(e), actorId],
  );
  return true;
}
