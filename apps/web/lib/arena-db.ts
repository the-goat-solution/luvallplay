import { clubClock } from "./club";
import { CLUB_TIME_ZONE } from "./constants";
import crypto from "crypto";
import { sql, db } from "./database";
import { defaultTenantSlug } from "./tenant-members";
import { clubMarkerKey } from "./tenant-settings";
import { revalidateTag } from "next/cache";
import { getPlayerSetting, setPlayerSetting } from "./player-db";
import { runStatsBackfill, syncRosterAttendance } from "./stats-db";
import { after } from "next/server";
import { hmac } from "./player-auth";
import { readIfTableExists } from "./moderation/optional-table";
import { clubShortName } from "./club-brand";
import { notifyPlayer } from "./notify-player";
import { clubDateKeyForInstant, getClubToday } from "./dates";
import { postConfirmedMatch, postRankUp } from "./social/auto-posts";
import { arenaReach, tellArena } from "./arena-notify";
import { cleanText, screenText } from "@luvallplay/core/social";
import { DISPLAY_NAME_SQL, computeStreaks, initialsOf, periodRange, rankRows, type PeriodRange } from "./stats-periods";
import {
  ACCEPTED_LAPSE_DAYS,
  AUTO_CONFIRM_HOURS,
  CHECKIN_MIN_MINUTES_BEFORE_SCORE,
  CODE_ATTEMPTS_PER_10_MIN,
  CODE_TTL_SECONDS,
  GIANT_KILLER_STEPS,
  PAIR_ASK_TTL_SECONDS,
  PAIR_REQUEST_TTL_SECONDS,
  SCORE_WINDOW_HOURS,
  SINGLES_ANSWER_DAYS,
  SEAT_WINDOW_DAYS,
  UPKEEP_WINDOW_DAYS,
  WP,
  achievementEvents,
  achievementsFrom,
  assignSeats,
  crownStillHeld,
  foursomeKey,
  indexForWp,
  isValidGameScore,
  pairKey,
  repeatMatchupBlocker,
  polish,
  progressToNext,
  replayChallenges,
  wpInWindow,
  pairAskBlocker,
  singlesChallengeBlocker,
  type AchievementKey,
  type ChallengeFormat,
  type CrownEvent,
  type CrownState,
  type HistoryGame,
  type Reach,
  type ReplayChallenge,
  type ReplayPlayerResult,
  type Seat,
  type WpEvent,
  type WpSource,
} from "./ranks";

// The challenge feature ("The Arena"): pairs, 5-digit codes, challenges, and
// Wolf Points worked out from play days, round robin results and challenges.
// Plan: docs/plans/challenges.md.
//
// Preview deployments share the production database, so on a preview every
// table this feature owns gets a "pv_" prefix: test pairs and games never
// mix with real ones. Real attendance and round robin history are only read.

const PREFIX = process.env.ARENA_TABLE_PREFIX ?? (process.env.VERCEL_ENV === "preview" ? "pv_" : "");
// The ranks table's key is per club; the old preview copies ("pv_") have no club column.
const RANKS_KEY = PREFIX ? "(player_id)" : "(tenant_id, player_id)";
export const T = {
  pairs: `${PREFIX}arena_pairs`,
  members: `${PREFIX}arena_pair_members`,
  codes: `${PREFIX}arena_codes`,
  attempts: `${PREFIX}arena_code_attempts`,
  challenges: `${PREFIX}arena_challenges`,
  after: `${PREFIX}arena_after_game`,
  ranks: `${PREFIX}arena_player_ranks`,
  matchStats: `${PREFIX}arena_match_stats`,
};
export const ARENA_SANDBOX = PREFIX !== "";

/** Minutes between check-in and entering a score (shorter on previews so testing doesn't stall). */
export const MIN_GAME_MINUTES = Number(process.env.ARENA_MIN_GAME_MINUTES ?? (process.env.VERCEL_ENV === "preview" ? 1 : CHECKIN_MIN_MINUTES_BEFORE_SCORE));

export class ArenaError extends Error {
  code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

function refresh(): void {
  try {
    revalidateTag("leaderboard", { expire: 0 });
  } catch {
    // outside a request
  }
}

/**
 * Social's automatic posts (lib/social/auto-posts.ts), after the response so
 * nobody waits for them. They do nothing for a person without a social
 * profile and never throw. Not on a preview's test tables.
 */
function socialLater(work: () => Promise<void>): void {
  if (ARENA_SANDBOX || !process.env.POSTGRES_URL) return;
  try {
    after(work);
  } catch {
    // outside a request
    void work();
  }
}

/** Tells these players (Inbox and push, by their own choices; Arena has no email) after the answer is sent. Never throws. */
function tellLater(playerIds: readonly number[], kind: "challenge" | "result", title: string, body: string): void {
  socialLater(async () => {
    for (const id of playerIds) await notifyPlayer(id, { kind, clubName: clubShortName(), title, body, path: "/arena" });
  });
}

// ---------------------------------------------------------------------------
// NZ time helpers
// ---------------------------------------------------------------------------

function nzOffsetMinutes(at: Date): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: CLUB_TIME_ZONE,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return Math.round((asUtc - at.getTime()) / 60000);
}

/** 23:59:59 NZ time on the given club date. */
export function nzEndOfDay(dateKey: string): Date {
  const [y, m, d] = dateKey.split("-").map(Number);
  const guess = Date.UTC(y, m - 1, d, 23, 59, 59);
  return new Date(guess - nzOffsetMinutes(new Date(guess)) * 60000);
}

// ---------------------------------------------------------------------------
// Loading the world: players, points, pairs, challenges
// ---------------------------------------------------------------------------

export type ChallengeStatus = "open" | "accepted" | "live" | "awaiting" | "completed" | "disputed" | "void" | "expired" | "cancelled" | "lapsed";

export type ChallengeRow = {
  id: number;
  /** Doubles (pair against pair, from the board) or singles (one against one, sent to one person). */
  format: ChallengeFormat;
  /** The posting pair; null in singles (a side of one player is no pair). */
  postingPair: number | null;
  /** A side's players: two in doubles, one in singles (the row keeps p2 = p1 and a2 = a1). */
  postingPlayers: number[];
  acceptingPair: number | null;
  acceptingPlayers: number[] | null;
  /** The person a singles challenge was sent to (only they can accept or decline it); null in doubles. */
  invitedPlayer: number | null;
  note: string | null;
  status: ChallengeStatus;
  availableUntil: string;
  postedAt: string;
  acceptedAt: string | null;
  checkedInAt: string | null;
  playedOn: string | null;
  scorePosting: number | null;
  scoreAccepting: number | null;
  retiredBy: "posting" | "accepting" | null;
  enteredBy: number | null;
  enteredAt: string | null;
  confirmedBy: number | null;
  autoConfirmed: boolean;
  disputedBy: number | null;
  disputeNote: string | null;
  completedAt: string | null;
  calledOffBy: number | null;
  voidReason: string | null;
};

function mapChallenge(r: Record<string, unknown>): ChallengeRow {
  const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
  const singles = r.format === "singles";
  return {
    id: r.id as number,
    format: singles ? "singles" : "doubles",
    postingPair: (r.posting_pair as number) ?? null,
    postingPlayers: singles ? [r.p1 as number] : [r.p1 as number, r.p2 as number],
    acceptingPair: (r.accepting_pair as number) ?? null,
    acceptingPlayers: r.a1 ? (singles ? [r.a1 as number] : [r.a1 as number, r.a2 as number]) : null,
    invitedPlayer: (r.invited_player as number) ?? null,
    note: (r.note as string) ?? null,
    status: r.status as ChallengeStatus,
    availableUntil: iso(r.available_until)!,
    postedAt: iso(r.posted_at)!,
    acceptedAt: iso(r.accepted_at),
    checkedInAt: iso(r.checked_in_at),
    playedOn: r.played_on ? String(r.played_on).slice(0, 10) : null,
    scorePosting: (r.score_posting as number) ?? null,
    scoreAccepting: (r.score_accepting as number) ?? null,
    retiredBy: (r.retired_by as "posting" | "accepting") ?? null,
    enteredBy: (r.entered_by as number) ?? null,
    enteredAt: iso(r.entered_at),
    confirmedBy: (r.confirmed_by as number) ?? null,
    autoConfirmed: Boolean(r.auto_confirmed),
    disputedBy: (r.disputed_by as number) ?? null,
    disputeNote: (r.dispute_note as string) ?? null,
    completedAt: iso(r.completed_at),
    calledOffBy: (r.called_off_by as number) ?? null,
    voidReason: (r.void_reason as string) ?? null,
  };
}

export type ArenaPlayer = { id: number; name: string; firstName: string; initials: string; visible: boolean; email: string; avatarUrl?: string | null };
export type PairRow = { id: number; players: [number, number]; name: string | null; formedAt: string; endedAt: string | null };

export type PlayerRank = {
  wpTotal: number;
  wpPlayDays: number;
  wpRoundRobin: number;
  wpChallenges: number;
  /** Challenge bonuses plus achievement bonuses. */
  wpBonuses: number;
  /** The part of wpBonuses that came from achievements (each paid once). */
  wpAchievements: number;
  wp90: number;
  wp60: number;
  earned: number;
  shown: number;
  tarnishing: boolean;
  daysToSlip: number | null;
  progress: number;
  seat: Seat | null;
};

export type ResultWithRank = ReplayPlayerResult & { rankBefore: number; rankAfter: number };

export type World = {
  today: string;
  /** The club's time zone: the day an instant falls on is the club's day. */
  timezone: string;
  players: Map<number, ArenaPlayer>;
  ranks: Map<number, PlayerRank>;
  events: Map<number, WpEvent[]>;
  pairs: Map<number, PairRow>;
  activePairOf: Map<number, PairRow>;
  challenges: ChallengeRow[];
  results: ResultWithRank[];
  crown: CrownState;
  crownEvents: Map<number, CrownEvent>;
  streakOf: Map<number, number>;
  facedBy: Map<number, Set<number>>;
  attendedDates: Map<number, string[]>;
  clubDays: string[];
  peaks: Map<number, { seen: number; peak: number; wasTarnished: boolean; polishedAt: string | null }>;
  /** Challenges with Match Analyzer stats saved. */
  statsFor: Set<number>;
  /** Challenges a phone is tracking right now (Wolf Vision heartbeat in the last 90 s). */
  trackingFor: Map<number, { rallies: number; hits: number; quality: number }>;
};

const ACTIVE: ChallengeStatus[] = ["accepted", "live", "awaiting", "disputed"];

// The per-process memos below are kept per club (the club a request runs as:
// several clubs per process with MULTI_CLUB, step 11), so one club's board is
// never served to another and one club's housekeeping never stands in for
// another's.
const perClub = <T>(memo: Map<string, T>, value: T): T => {
  if (memo.size >= 1000) memo.clear();
  memo.set(defaultTenantSlug(), value);
  return value;
};

/** Expire, lapse and auto-confirm on the way in (no cron needed). */
const lastTick = new Map<string, number>();
export async function tick(force = false): Promise<void> {
  if (!force && Date.now() - (lastTick.get(defaultTenantSlug()) ?? 0) < 15_000) return;
  perClub(lastTick, Date.now());
  // Independent housekeeping updates: one round trip together.
  const [, , , confirmed] = await Promise.all([
    sql.query(`UPDATE ${T.challenges} SET status = 'expired' WHERE status = 'open' AND available_until < NOW();`),
    sql.query(`UPDATE ${T.challenges} SET status = 'lapsed' WHERE status = 'accepted' AND accepted_at < NOW() - ($1 * INTERVAL '1 day');`, [ACCEPTED_LAPSE_DAYS]),
    sql.query(`UPDATE ${T.challenges} SET status = 'lapsed' WHERE status = 'live' AND checked_in_at < NOW() - ($1 * INTERVAL '1 hour');`, [SCORE_WINDOW_HOURS]),
    sql.query(
      `UPDATE ${T.challenges} SET status = 'completed', auto_confirmed = TRUE, completed_at = NOW()
       WHERE status = 'awaiting' AND entered_at < NOW() - ($1 * INTERVAL '1 hour');`,
      [AUTO_CONFIRM_HOURS],
    ),
    sql.query(`UPDATE ${T.codes} SET status = 'expired' WHERE status IN ('live', 'requested') AND expires_at < NOW();`),
  ]);
  const rowCount = confirmed.rowCount;
  if (rowCount) refresh();
}

const cachedWorld = new Map<string, { at: number; world: Promise<World> }>();

/** Drops the cached snapshot (after any change). */
export function invalidateWorld(): void {
  cachedWorld.clear();
}

/**
 * The read-only board can reuse a snapshot for a few seconds (many players
 * polling every 5 s); every action loads fresh.
 */
export function loadWorldCached(maxAgeMs: number): Promise<World> {
  const slug = defaultTenantSlug();
  const hit = cachedWorld.get(slug);
  if (hit && Date.now() - hit.at < maxAgeMs) return hit.world;
  const world = loadWorld();
  perClub(cachedWorld, { at: Date.now(), world });
  world.catch(() => {
    if (cachedWorld.get(slug)?.world === world) cachedWorld.delete(slug);
  });
  return world;
}

// ---------------------------------------------------------------------------
// Keeping points current
// ---------------------------------------------------------------------------

// Bump to recalculate everyone once more (each environment's ranks are kept
// separately, so production and previews each run it once).
const RECALC_KEY = `points_recalc_2026_12_achievement_wp${PREFIX ? `:${PREFIX}` : ""}`;
const pointsSyncedAt = new Map<string, number>();

/**
 * Play days from the sign-up list, hourly per server instance; the first
 * time (per RECALC_KEY) a full recalculation instead. Runs after the
 * response, so nobody waits for it.
 */
export async function syncPoints(): Promise<void> {
  if (!process.env.POSTGRES_URL || Date.now() - (pointsSyncedAt.get(defaultTenantSlug()) ?? 0) < 60 * 60 * 1000) return;
  perClub(pointsSyncedAt, Date.now());
  try {
    // Per club (MULTI_CLUB): each club is recalculated once, not only the deployment's.
    const marker = clubMarkerKey(RECALC_KEY);
    if (!(await getPlayerSetting(marker))) {
      await recalculateAllPoints();
      await setPlayerSetting(marker, new Date().toISOString());
    } else {
      await syncRosterAttendance(true);
    }
    invalidateWorld();
  } catch (err) {
    pointsSyncedAt.delete(defaultTenantSlug());
    console.error("[arena] points sync failed:", err);
  }
}

function syncPointsLater(): void {
  if (Date.now() - (pointsSyncedAt.get(defaultTenantSlug()) ?? 0) < 60 * 60 * 1000) return;
  try {
    after(() => syncPoints());
  } catch {
    void syncPoints();
  }
}

/**
 * Recalculates everyone from the records: play days rebuilt from the sign-up
 * lists, round robin results re-read from every draw, then each player's
 * stored peak rank set back to what their points earn now (a peak reached
 * on points that were wrong no longer holds them up). The new rank counts as
 * seen, so nobody gets a rank-up screen for the recalculation (or a ladder
 * change) itself.
 */
export async function recalculateAllPoints(): Promise<{ attendance: number; roundRobin: number; players: number }> {
  const backfill = await runStatsBackfill();
  invalidateWorld();
  const world = await loadWorld({ skipSync: true });
  let players = 0;
  for (const [id, r] of world.ranks) {
    const earned = indexForWp(r.wpTotal);
    const { rowCount } = await sql.query(
      `UPDATE ${T.ranks} SET peak_index = $2, seen_index = $2, updated_at = NOW()
       WHERE player_id = $1 AND (peak_index <> $2 OR seen_index <> $2);`,
      [id, earned],
    );
    players += rowCount ?? 0;
  }
  invalidateWorld();
  refresh();
  return { ...backfill, players };
}

export async function loadWorld(opts: { skipSync?: boolean } = {}): Promise<World> {
  if (!opts.skipSync) syncPointsLater();
  await tick();
  const clock = await clubClock();
  const today = getClubToday(new Date(), clock).dateKey;
  const [pl, att, rr, pairs, members, ch, peaks, club, stats] = await Promise.all([
    // Every list is ordered so the world (and any tie-break in it) is the same
    // on every load; without ORDER BY, Postgres returns rows in storage order,
    // which vacuum can change.
    sql.query(
      `SELECT p.id, p.email, p.first_name, ${DISPLAY_NAME_SQL} AS name, p.leaderboard_visible, p.avatar_url
       FROM players p WHERE p.deleted_at IS NULL
         -- Accounts are global; the Arena's world is the people in this club (audit C1).
         AND EXISTS (SELECT 1 FROM club_members cm JOIN tenants t ON t.id = cm.tenant_id WHERE cm.user_id = p.id AND t.slug = $1)
       ORDER BY p.id;`,
      [defaultTenantSlug()],
    ),
    sql.query(
      `SELECT p.id, a.session_date::text AS d FROM attendance a JOIN players p ON p.email = a.email
       WHERE a.verified AND NOT a.removed AND p.deleted_at IS NULL ORDER BY p.id, a.session_date;`,
    ),
    sql.query(
      `SELECT p.id, r.session_date::text AS d, r.rr_points FROM rr_results r
       JOIN players p ON lower(p.minigame_name) = lower(r.mg_name) WHERE p.deleted_at IS NULL ORDER BY p.id, r.session_date, r.draw_id;`,
    ),
    sql.query(`SELECT * FROM ${T.pairs} ORDER BY id;`),
    sql.query(`SELECT pair_id, player_id FROM ${T.members} WHERE active ORDER BY pair_id, player_id;`),
    sql.query(`SELECT * FROM ${T.challenges} ORDER BY id;`),
    sql.query(`SELECT * FROM ${T.ranks} ORDER BY player_id;`),
    sql.query(`SELECT date::text AS d FROM sessions WHERE date <= $1 ORDER BY date;`, [today]),
    // Which games have Match Analyzer stats or a live score: optional, so a database without the table
    // (preview databases before migration 0054) still loads the Arena, without stats. Other errors throw.
    readIfTableExists(T.matchStats, () =>
      sql.query(`SELECT challenge_id, status, live, (live_at > NOW() - INTERVAL '90 seconds') AS fresh FROM ${T.matchStats} ORDER BY challenge_id;`),
    ),
  ]);

  const players = new Map<number, ArenaPlayer>();
  for (const r of pl.rows) {
    players.set(r.id, {
      id: r.id,
      name: r.name,
      firstName: (r.first_name as string) || (r.name as string),
      initials: initialsOf(r.name),
      visible: r.leaderboard_visible,
      email: r.email,
      avatarUrl: (r.avatar_url as string | null) ?? null,
    });
  }

  const baseEvents = new Map<number, WpEvent[]>();
  const attendedDates = new Map<number, string[]>();
  const push = (m: Map<number, WpEvent[]>, id: number, e: WpEvent) => m.set(id, [...(m.get(id) ?? []), e]);
  for (const r of att.rows) {
    push(baseEvents, r.id, { date: r.d, points: WP.playDay, source: "play" });
    attendedDates.set(r.id, [...(attendedDates.get(r.id) ?? []), r.d]);
  }
  const rrTotals = new Map<number, number>();
  for (const r of rr.rows) {
    push(baseEvents, r.id, { date: r.d, points: r.rr_points, source: "rr" });
    rrTotals.set(r.id, (rrTotals.get(r.id) ?? 0) + (r.rr_points as number));
  }

  const pairMap = new Map<number, PairRow>();
  for (const r of pairs.rows) {
    pairMap.set(r.id, {
      id: r.id,
      players: [r.player_low, r.player_high],
      name: r.name ?? null,
      formedAt: new Date(r.formed_at).toISOString(),
      endedAt: r.ended_at ? new Date(r.ended_at).toISOString() : null,
    });
  }
  const activePairOf = new Map<number, PairRow>();
  for (const r of members.rows) {
    const p = pairMap.get(r.pair_id);
    if (p) activePairOf.set(r.player_id, p);
  }

  const challenges = ch.rows.map(mapChallenge);
  const completed = challenges.filter((c) => c.status === "completed" && c.acceptingPlayers && (c.format === "singles" || c.acceptingPair));
  const replayInput: ReplayChallenge[] = completed.map((c) => ({
    id: c.id,
    at: c.completedAt ?? c.enteredAt ?? c.postedAt,
    date: c.playedOn ?? today,
    format: c.format,
    // A singles side is no pair: pair id 0, which no pair has (pair ids start at 1), so it never counts for one.
    posting: { pairId: c.postingPair ?? 0, players: c.postingPlayers },
    accepting: { pairId: c.acceptingPair ?? 0, players: c.acceptingPlayers! },
    postingScore: c.scorePosting,
    acceptingScore: c.scoreAccepting,
    retiredBy: c.retiredBy,
  }));
  const baseBefore = (id: number, date: string) => (baseEvents.get(id) ?? []).reduce((s, e) => (e.date <= date ? s + e.points : s), 0);
  const ended = new Map<number, string>();
  for (const p of pairMap.values()) if (p.endedAt) ended.set(p.id, clubDateKeyForInstant(new Date(p.endedAt), (await clubClock()).timezone));
  const replay = replayChallenges(replayInput, baseBefore, ended);

  const peakMap = new Map<number, { seen: number; peak: number; wasTarnished: boolean; polishedAt: string | null }>();
  for (const r of peaks.rows) {
    peakMap.set(r.player_id, {
      seen: r.seen_index,
      peak: r.peak_index,
      wasTarnished: r.was_tarnished,
      polishedAt: r.polished_at ? new Date(r.polished_at).toISOString() : null,
    });
  }

  // Achievements and their one-off WP bonus, worked out from the same records
  // as the badges (achievementsOf), so each is paid exactly once and the
  // totals, the ladder, the leaderboard and the badges always agree.
  const clubDays = club.rows.map((r) => r.d as string);
  const achievementWpEvents = new Map<number, WpEvent[]>();
  const achievementSource = { results: replay.results, challenges, attendedDates, clubDays, today };
  for (const id of players.keys()) {
    const got = achievementsOf(achievementSource, id, peakMap.get(id)?.polishedAt ?? null);
    const ev = achievementEvents(got);
    if (ev.length) achievementWpEvents.set(id, ev);
  }
  const achievementBefore = (id: number, date: string) => (achievementWpEvents.get(id) ?? []).reduce((s, e) => (e.date < date ? s + e.points : s), 0);

  // Rank before/after each result, for the feed.
  const runningChallengeWp = new Map<number, number>();
  const orderedIds = [...replayInput].sort((a, b) => a.at.localeCompare(b.at) || a.id - b.id).map((c) => c.id);
  const results: ResultWithRank[] = [];
  for (const id of orderedIds) {
    for (const r of replay.results.filter((x) => x.challengeId === id)) {
      const before = baseBefore(r.playerId, r.date) + achievementBefore(r.playerId, r.date) + (runningChallengeWp.get(r.playerId) ?? 0);
      results.push({ ...r, rankBefore: indexForWp(before), rankAfter: indexForWp(before + r.total) });
    }
    for (const r of replay.results.filter((x) => x.challengeId === id)) {
      runningChallengeWp.set(r.playerId, (runningChallengeWp.get(r.playerId) ?? 0) + r.total);
    }
  }

  const events = new Map<number, WpEvent[]>();
  for (const [id, ev] of baseEvents) events.set(id, [...ev]);
  for (const r of replay.results) push(events, r.playerId, { date: r.date, points: r.total, source: "challenge" });
  for (const [id, ev] of achievementWpEvents) for (const e of ev) push(events, id, e);

  const ranks = new Map<number, PlayerRank>();
  const seatInput: { id: number; earned: number; wp90: number; wpTotal: number }[] = [];
  for (const id of players.keys()) {
    const ev = events.get(id) ?? [];
    const wpTotal = ev.reduce((s, e) => s + e.points, 0);
    const res = replay.results.filter((r) => r.playerId === id);
    const earned = Math.max(indexForWp(wpTotal), peakMap.get(id)?.peak ?? 0);
    const p = polish(earned, ev, today);
    const rank: PlayerRank = {
      wpTotal,
      wpPlayDays: (attendedDates.get(id) ?? []).length * WP.playDay,
      wpRoundRobin: rrTotals.get(id) ?? 0,
      wpChallenges: res.reduce((s, r) => s + r.base, 0),
      // Challenge bonuses (giant-killer, new rival, …) and achievement bonuses.
      wpBonuses: res.reduce((s, r) => s + r.total - r.base, 0) + (achievementWpEvents.get(id) ?? []).reduce((s, e) => s + e.points, 0),
      wpAchievements: (achievementWpEvents.get(id) ?? []).reduce((s, e) => s + e.points, 0),
      wp90: wpInWindow(ev, today, SEAT_WINDOW_DAYS),
      wp60: wpInWindow(ev, today, UPKEEP_WINDOW_DAYS),
      earned,
      shown: p.shown,
      tarnishing: p.tarnishing,
      daysToSlip: p.daysToSlip,
      progress: progressToNext(wpTotal, Math.min(earned, indexForWp(wpTotal))),
      seat: null,
    };
    ranks.set(id, rank);
    seatInput.push({ id, earned, wp90: rank.wp90, wpTotal });
  }
  for (const [id, seat] of assignSeats(seatInput)) ranks.get(id)!.seat = seat;

  const streakOf = new Map<number, number>();
  const facedBy = new Map<number, Set<number>>();
  for (const id of orderedIds) {
    const rs = replay.results.filter((r) => r.challengeId === id);
    const c = completed.find((x) => x.id === id)!;
    if (c.retiredBy) continue;
    for (const r of rs) streakOf.set(r.playerId, r.won ? (streakOf.get(r.playerId) ?? 0) + 1 : 0);
    for (const a of c.postingPlayers)
      for (const b of c.acceptingPlayers!) {
        facedBy.set(a, (facedBy.get(a) ?? new Set()).add(b));
        facedBy.set(b, (facedBy.get(b) ?? new Set()).add(a));
      }
  }

  return {
    today,
    timezone: clock.timezone,
    players,
    ranks,
    events,
    pairs: pairMap,
    activePairOf,
    challenges,
    results,
    crown: crownStillHeld(replay.crown, today, ended),
    crownEvents: new Map(replay.crownHistory.map((h) => [h.challengeId, h.kind])),
    streakOf,
    facedBy,
    attendedDates,
    clubDays,
    peaks: peakMap,
    statsFor: new Set(stats.rows.filter((r) => r.status === "final").map((r) => r.challenge_id as number)),
    trackingFor: new Map(
      stats.rows
        .filter((r) => r.fresh && r.live && !(r.live as { ended?: boolean }).ended)
        .map((r) => {
          const l = r.live as { rallies?: number; hits?: number; quality?: number };
          return [r.challenge_id as number, { rallies: l.rallies ?? 0, hits: l.hits ?? 0, quality: l.quality ?? 0 }];
        }),
    ),
  };
}

// ---------------------------------------------------------------------------
// Codes and attempts
// ---------------------------------------------------------------------------

const codeHash = (purpose: string, code: string) => hmac(`arena:${purpose}:${code}`);

async function checkAttempts(playerId: number): Promise<void> {
  const { rows } = await sql.query(
    `SELECT count(*)::int AS n FROM ${T.attempts} WHERE player_id = $1 AND at > NOW() - INTERVAL '10 minutes';`,
    [playerId],
  );
  if ((rows[0]?.n ?? 0) >= CODE_ATTEMPTS_PER_10_MIN) throw new ArenaError("too_many_tries");
}

async function recordFailedAttempt(playerId: number): Promise<void> {
  await sql.query(`INSERT INTO ${T.attempts} (player_id) VALUES ($1);`, [playerId]);
  await sql.query(`DELETE FROM ${T.attempts} WHERE at < NOW() - INTERVAL '1 day';`);
}

async function issueCode(
  purpose: "pair" | "checkin",
  ownerId: number,
  challengeId: number | null,
  opts: { digits?: number; ttlSeconds?: number } = {},
): Promise<{ code: string; expiresAt: string }> {
  const digits = opts.digits ?? 5;
  const ttl = opts.ttlSeconds ?? CODE_TTL_SECONDS;
  await sql.query(
    `UPDATE ${T.codes} SET status = 'replaced' WHERE owner_id = $1 AND purpose = $2 AND status = 'live' AND coalesce(challenge_id, 0) = $3;`,
    [ownerId, purpose, challengeId ?? 0],
  );
  for (let i = 0; i < 8; i++) {
    const code = String(crypto.randomInt(10 ** (digits - 1), 10 ** digits));
    const hash = codeHash(purpose, code);
    const clash = await sql.query(
      `SELECT 1 FROM ${T.codes} WHERE purpose = $1 AND code_hash = $2 AND status IN ('live', 'requested') AND expires_at > NOW();`,
      [purpose, hash],
    );
    if (clash.rowCount) continue;
    const { rows } = await sql.query(
      `INSERT INTO ${T.codes} (purpose, code_hash, owner_id, challenge_id, expires_at)
       VALUES ($1, $2, $3, $4, NOW() + ($5 * INTERVAL '1 second')) RETURNING expires_at;`,
      [purpose, hash, ownerId, challengeId, ttl],
    );
    return { code, expiresAt: new Date(rows[0].expires_at).toISOString() };
  }
  throw new ArenaError("try_again");
}

const cleanCode = (raw: string) => raw.replace(/\D/g, "");

// ---------------------------------------------------------------------------
// Pairs
// ---------------------------------------------------------------------------

function busyChallengeFor(world: World, pairId: number): ChallengeRow | undefined {
  return world.challenges.find(
    (c) => ACTIVE.includes(c.status) && (c.postingPair === pairId || c.acceptingPair === pairId),
  );
}

export async function createPairCode(playerId: number): Promise<{ code: string; expiresAt: string }> {
  return issueCode("pair", playerId, null);
}

export async function enterPairCode(playerId: number, raw: string): Promise<{ ownerId: number }> {
  await checkAttempts(playerId);
  const code = cleanCode(raw);
  if (code.length !== 5) throw new ArenaError("bad_code");
  const { rows } = await sql.query(
    `UPDATE ${T.codes} SET status = 'requested', consumed_by = $3, consumed_at = NOW(),
       expires_at = NOW() + ($4 * INTERVAL '1 second')
     WHERE id = (SELECT id FROM ${T.codes} WHERE purpose = 'pair' AND code_hash = $1 AND status = 'live'
                   AND expires_at > NOW() AND owner_id <> $2 ORDER BY id DESC LIMIT 1)
     RETURNING owner_id;`,
    [codeHash("pair", code), playerId, playerId, PAIR_REQUEST_TTL_SECONDS],
  );
  if (!rows.length) {
    const own = await sql.query(
      `SELECT 1 FROM ${T.codes} WHERE purpose = 'pair' AND code_hash = $1 AND status = 'live' AND owner_id = $2;`,
      [codeHash("pair", code), playerId],
    );
    if (own.rowCount) throw new ArenaError("own_code");
    await recordFailedAttempt(playerId);
    throw new ArenaError("bad_code");
  }
  return { ownerId: rows[0].owner_id };
}

export async function cancelPairRequest(playerId: number): Promise<void> {
  await sql.query(
    `UPDATE ${T.codes} SET status = 'cancelled' WHERE purpose = 'pair' AND status IN ('requested', 'live') AND (consumed_by = $1 OR owner_id = $1);`,
    [playerId],
  );
}

async function endPair(client: { query: typeof sql.query }, pairId: number, reason: string): Promise<void> {
  await client.query(`UPDATE ${T.pairs} SET ended_at = NOW(), ended_reason = $2 WHERE id = $1 AND ended_at IS NULL;`, [pairId, reason]);
  await client.query(`UPDATE ${T.members} SET active = FALSE WHERE pair_id = $1;`, [pairId]);
  await client.query(`UPDATE ${T.challenges} SET status = 'cancelled' WHERE posting_pair = $1 AND status = 'open';`, [pairId]);
}

export async function respondPairRequest(ownerId: number, accept: boolean, fromId?: number): Promise<void> {
  // `fromId`: the answer is to that person's request (given on their profile); otherwise to the newest.
  const { rows } = await sql.query(
    `SELECT id, consumed_by, code_hash FROM ${T.codes} WHERE purpose = 'pair' AND owner_id = $1 AND status = 'requested' AND expires_at > NOW()
       AND ($2::int IS NULL OR consumed_by = $2)
     ORDER BY id DESC LIMIT 1;`,
    [ownerId, fromId ?? null],
  );
  if (!rows.length) throw new ArenaError("request_gone");
  const requesterId = rows[0].consumed_by as number;
  // A request sent from a profile (not a code read out side by side): the person who asked isn't there to see the answer.
  const remote = String(rows[0].code_hash).startsWith(ASK_PREFIX);
  if (!accept) {
    await sql.query(`UPDATE ${T.codes} SET status = 'declined' WHERE id = $1 AND status = 'requested';`, [rows[0].id]);
    if (remote) tellArena({ type: "pair_answered", actorId: ownerId, to: requesterId, accepted: false });
    return;
  }
  await makePair(ownerId, requesterId, rows[0].id);
  if (remote) tellArena({ type: "pair_answered", actorId: ownerId, to: requesterId, accepted: true });
}

/** How a team-up request sent from someone's profile is told apart from one made by typing a code (it has no code). */
const ASK_PREFIX = "ask:";

/**
 * The person a profile action is about: by their account id (a rank card) or their Social public id (a
 * Social profile). Null when there's no such person; who they are to the actor is arenaReach's question.
 */
export async function resolveTarget(target: { playerId?: number; publicId?: string }): Promise<number | null> {
  if (target.playerId && Number.isInteger(target.playerId) && target.playerId > 0) return target.playerId;
  if (target.publicId && /^[0-9A-Za-z]{12}$/.test(target.publicId)) {
    const { rows } = await sql.query(`SELECT player_id FROM social_profiles WHERE public_id = $1;`, [target.publicId]);
    return (rows[0]?.player_id as number | undefined) ?? null;
  }
  return null;
}

/** The pair-up requests a player has asked for (from a profile or with a code) in the last day. */
async function asksToday(playerId: number): Promise<number> {
  const { rows } = await sql.query(
    `SELECT count(*)::int AS n FROM ${T.codes} WHERE purpose = 'pair' AND consumed_by = $1 AND consumed_at > NOW() - INTERVAL '1 day';`,
    [playerId],
  );
  return rows[0]?.n ?? 0;
}

/**
 * "Team up" from someone's profile or rank card: a request they accept or decline (in the Arena, or from
 * the notice that tells them). It is the same request a code typed in makes (lib: respondPairRequest,
 * cancelPairRequest), only it waits a day (PAIR_ASK_TTL_SECONDS) instead of five minutes, and the answer
 * is sent back to the asker. One request from a person at a time: asking someone else replaces it.
 */
export async function askToPair(playerId: number, target: { playerId?: number; publicId?: string }): Promise<number> {
  const to = await resolveTarget(target);
  if (!to) throw new ArenaError("not_found");
  const reach = await arenaReach(sql, playerId, to);
  const world = await loadWorld();
  const mine = world.activePairOf.get(playerId);
  const theirs = world.activePairOf.get(to);
  const { rows: waiting } = await sql.query(
    `SELECT 1 FROM ${T.codes} WHERE purpose = 'pair' AND status = 'requested' AND expires_at > NOW() AND consumed_by = $1 AND owner_id = $2 LIMIT 1;`,
    [playerId, to],
  );
  const blocker = pairAskBlocker({
    reach,
    partners: Boolean(mine && mine.id === theirs?.id),
    busy: [mine, theirs].some((p) => p && busyChallengeFor(world, p.id)),
    asksToday: await asksToday(playerId),
    alreadyAsked: waiting.length > 0,
  });
  if (blocker) throw new ArenaError(blocker);
  // One request at a time from a person: an earlier one (to anyone) is withdrawn.
  await sql.query(`UPDATE ${T.codes} SET status = 'cancelled' WHERE purpose = 'pair' AND status = 'requested' AND consumed_by = $1;`, [playerId]);
  await sql.query(
    `INSERT INTO ${T.codes} (purpose, code_hash, owner_id, status, expires_at, consumed_by, consumed_at)
     VALUES ('pair', $1, $2, 'requested', NOW() + ($3 * INTERVAL '1 second'), $4, NOW());`,
    [`${ASK_PREFIX}${crypto.randomUUID()}`, to, PAIR_ASK_TTL_SECONDS, playerId],
  );
  tellArena({ type: "pair_asked", actorId: playerId, to });
  return to;
}

/** Creates the pair (ending any current pair of either player) and marks the code used. */
async function makePair(ownerId: number, requesterId: number, codeId: number): Promise<void> {
  const world = await loadWorld();
  for (const p of [ownerId, requesterId]) {
    const pair = world.activePairOf.get(p);
    if (pair && busyChallengeFor(world, pair.id)) throw new ArenaError("pair_busy");
  }
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    for (const p of [ownerId, requesterId]) {
      const pair = world.activePairOf.get(p);
      if (pair) await endPair(client, pair.id, "repaired");
    }
    const [lo, hi] = ownerId < requesterId ? [ownerId, requesterId] : [requesterId, ownerId];
    const { rows: made } = await client.query(
      `INSERT INTO ${T.pairs} (player_low, player_high) VALUES ($1, $2) RETURNING id;`,
      [lo, hi],
    );
    await client.query(`INSERT INTO ${T.members} (pair_id, player_id) VALUES ($1, $2), ($1, $3);`, [made[0].id, lo, hi]);
    await client.query(`UPDATE ${T.codes} SET status = 'accepted' WHERE id = $1;`, [codeId]);
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    if ((err as { code?: string }).code === "23505") throw new ArenaError("try_again");
    throw err;
  } finally {
    client.release();
  }
}

const INVITE_DIGITS = 12;
const INVITE_TTL_SECONDS = 24 * 3600;

/** A shareable link code: whoever opens it while signed in is paired with the sender straight away. */
export async function createPairInvite(playerId: number): Promise<{ code: string; expiresAt: string }> {
  return issueCode("pair", playerId, null, { digits: INVITE_DIGITS, ttlSeconds: INVITE_TTL_SECONDS });
}

export async function joinPairInvite(playerId: number, raw: string): Promise<void> {
  await checkAttempts(playerId);
  const code = cleanCode(raw);
  if (code.length !== INVITE_DIGITS) throw new ArenaError("bad_code");
  const { rows } = await sql.query(
    `SELECT id, owner_id FROM ${T.codes} WHERE purpose = 'pair' AND code_hash = $1 AND status = 'live' AND expires_at > NOW() ORDER BY id DESC LIMIT 1;`,
    [codeHash("pair", code)],
  );
  if (!rows.length) {
    await recordFailedAttempt(playerId);
    throw new ArenaError("bad_code");
  }
  if (rows[0].owner_id === playerId) throw new ArenaError("own_code");
  const world = await loadWorld();
  const mine = world.activePairOf.get(playerId);
  if (mine && mine.players.includes(rows[0].owner_id as number)) return; // already partners
  await makePair(rows[0].owner_id as number, playerId, rows[0].id as number);
}

export async function checkInNow(playerId: number, id: number): Promise<void> {
  const c = await getChallenge(id);
  if (!participantSide(c, playerId)) throw new ArenaError("not_yours");
  if (c.status !== "accepted") throw new ArenaError("not_accepted");
  await sql.query(
    `UPDATE ${T.challenges} SET status = 'live', checked_in_at = NOW(), played_on = $2 WHERE id = $1 AND status = 'accepted';`,
    [id, getClubToday(new Date(), await clubClock()).dateKey],
  );
}

export async function leavePair(playerId: number): Promise<void> {
  const world = await loadWorld();
  const pair = world.activePairOf.get(playerId);
  if (!pair) return;
  // Splitting is allowed any time: games not yet scored (accepted / live) are cancelled;
  // ones already awaiting confirmation or disputed are left to resolve normally.
  await sql.query(
    `UPDATE ${T.challenges} SET status = 'cancelled', called_off_by = $2
       WHERE (posting_pair = $1 OR accepting_pair = $1) AND status IN ('accepted', 'live');`,
    [pair.id, playerId],
  );
  await endPair(sql, pair.id, "unpaired");
}

const BLOCKED_WORDS = ["fuck", "shit", "cunt", "bitch", "dick", "nigg", "đụ", "địt", "lồn", "cặc"];

/**
 * What a person typed for everyone in the club to read (a pair's name, a
 * challenge's note), as it is stored: cleaned and cut to `max` characters,
 * or null when nothing is left. It goes through the same word filter as
 * Social's posts and names (screenText, @luvallplay/core/social): every
 * club has the Arena, also the ones without Social. The Arena has no "held
 * for a moderator" state, so text the filter would reject or hold is
 * refused with `code` and the person writes something else.
 */
export function arenaText(raw: string, max: number, code: "bad_name" | "bad_note"): string | null {
  const cleaned = cleanText(raw, Number.MAX_SAFE_INTEGER);
  if (!cleaned.ok) return null;
  const text = [...cleaned.text].slice(0, max).join("").trim();
  if (!text) return null;
  if (screenText(text) !== "ok") throw new ArenaError(code);
  return text;
}

export async function renamePair(playerId: number, raw: string): Promise<void> {
  const world = await loadWorld();
  const pair = world.activePairOf.get(playerId);
  if (!pair) throw new ArenaError("no_pair");
  const name = arenaText(raw, 24, "bad_name");
  // The Arena's own short list as well: it also catches these inside a longer word, which the filter (whole words) doesn't.
  if (name && BLOCKED_WORDS.some((w) => name.toLowerCase().includes(w))) throw new ArenaError("bad_name");
  await sql.query(`UPDATE ${T.pairs} SET name = $2 WHERE id = $1;`, [pair.id, name]);
}

// ---------------------------------------------------------------------------
// Challenges
// ---------------------------------------------------------------------------

function participantSide(c: ChallengeRow, playerId: number): "posting" | "accepting" | null {
  if (c.postingPlayers.includes(playerId)) return "posting";
  if (c.acceptingPlayers?.includes(playerId)) return "accepting";
  return null;
}

/** The players on the other side from this one. */
function otherSide(c: ChallengeRow, playerId: number): number[] {
  return participantSide(c, playerId) === "posting" ? (c.acceptingPlayers ?? []) : c.postingPlayers;
}

async function getChallenge(id: number): Promise<ChallengeRow> {
  const { rows } = await sql.query(`SELECT * FROM ${T.challenges} WHERE id = $1;`, [id]);
  if (!rows.length) throw new ArenaError("not_found");
  return mapChallenge(rows[0]);
}

export async function postChallenge(playerId: number, days: number, rawNote: string): Promise<void> {
  const world = await loadWorld();
  const pair = world.activePairOf.get(playerId);
  if (!pair) throw new ArenaError("no_pair");
  if (busyChallengeFor(world, pair.id)) throw new ArenaError("pair_busy");
  if (world.challenges.some((c) => c.status === "open" && c.postingPair === pair.id)) throw new ArenaError("already_up");
  const until = nzEndOfDay(addDaysKey(world.today, Math.max(0, Math.min(7, Math.round(days)))));
  const note = arenaText(rawNote, 120, "bad_note");
  try {
    await sql.query(
      `INSERT INTO ${T.challenges} (posting_pair, p1, p2, note, available_until, posted_by) VALUES ($1, $2, $3, $4, $5, $6);`,
      [pair.id, pair.players[0], pair.players[1], note, until.toISOString(), playerId],
    );
  } catch (err) {
    if ((err as { code?: string }).code === "23505") throw new ArenaError("already_up");
    throw err;
  }
}

function addDaysKey(dateKey: string, days: number): string {
  const d = new Date(`${dateKey}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export async function cancelChallenge(playerId: number, id: number): Promise<void> {
  const c = await getChallenge(id);
  if (participantSide(c, playerId) !== "posting") throw new ArenaError("not_yours");
  await sql.query(`UPDATE ${T.challenges} SET status = 'cancelled' WHERE id = $1 AND status = 'open';`, [id]);
}

// ---------------------------------------------------------------------------
// Singles: one against one, sent to one person
// ---------------------------------------------------------------------------

const UNDER_WAY: ChallengeStatus[] = ["open", ...ACTIVE];

/** The singles challenge waiting or under way between two players, from either side. */
function singlesBetween(world: World, a: number, b: number): ChallengeRow | undefined {
  return world.challenges.find(
    (c) =>
      c.format === "singles" &&
      UNDER_WAY.includes(c.status) &&
      ((c.postingPlayers[0] === a && (c.invitedPlayer === b || c.acceptingPlayers?.[0] === b)) ||
        (c.postingPlayers[0] === b && (c.invitedPlayer === a || c.acceptingPlayers?.[0] === a))),
  );
}

/** Club dates on which singles between these two were accepted (the same-players cap, lib/ranks CAPS). */
function sameTwoDates(world: World, a: number, b: number): string[] {
  const key = foursomeKey([a, b]);
  return world.challenges
    .filter((x) => x.format === "singles" && x.acceptedAt && x.acceptingPlayers && [...ACTIVE, "completed"].includes(x.status))
    .filter((x) => foursomeKey([...x.postingPlayers, ...x.acceptingPlayers!]) === key)
    .map((x) => clubDateKeyForInstant(new Date(x.acceptedAt!), world.timezone));
}

/** Why `from` can't send `to` a singles challenge (lib/ranks singlesChallengeBlocker), with what the world knows. */
export function singlesBlocker(world: World, from: number, to: number, reach: Reach): string | null {
  const between = singlesBetween(world, from, to);
  return singlesChallengeBlocker({
    reach,
    from,
    between: between ? { id: between.id, status: between.status as "open", postedBy: between.postingPlayers[0] } : null,
    pending: world.challenges.filter((c) => c.format === "singles" && c.status === "open" && c.postingPlayers[0] === from).length,
    sameTwoDates: sameTwoDates(world, from, to),
    today: world.today,
  });
}

/**
 * "Challenge to a singles game (1v1)" from someone's profile or rank card: a challenge to that one person,
 * open for SINGLES_ANSWER_DAYS. Only they can accept (it isn't on the board) or decline it; the sender can
 * take it back. Once accepted it is played, scored and confirmed like any challenge.
 */
export async function challengePlayer(playerId: number, target: { playerId?: number; publicId?: string }, rawNote: string): Promise<number> {
  const to = await resolveTarget(target);
  if (!to) throw new ArenaError("not_found");
  const reach = await arenaReach(sql, playerId, to);
  const world = await loadWorld();
  const blocker = singlesBlocker(world, playerId, to, reach);
  if (blocker) throw new ArenaError(blocker);
  const note = arenaText(rawNote, 120, "bad_note");
  const until = nzEndOfDay(addDaysKey(world.today, SINGLES_ANSWER_DAYS));
  const { rows } = await sql.query(
    `INSERT INTO ${T.challenges} (format, posting_pair, p1, p2, invited_player, note, available_until, posted_by)
     VALUES ('singles', NULL, $1, $1, $2, $3, $4, $1) RETURNING id;`,
    [playerId, to, note, until.toISOString()],
  );
  const id = rows[0].id as number;
  tellArena({ type: "singles_sent", actorId: playerId, to, challengeId: id });
  return id;
}

/** The person a singles challenge was sent to says no. Nothing is lost; the sender is told. */
export async function declineChallenge(playerId: number, id: number): Promise<void> {
  const c = await getChallenge(id);
  if (c.format !== "singles" || c.invitedPlayer !== playerId) throw new ArenaError("not_yours");
  const { rowCount } = await sql.query(
    `UPDATE ${T.challenges} SET status = 'cancelled', called_off_by = $2 WHERE id = $1 AND status = 'open';`,
    [id, playerId],
  );
  if (!rowCount) throw new ArenaError("not_open");
  tellArena({ type: "singles_answered", actorId: playerId, to: c.postingPlayers[0], challengeId: id, accepted: false });
}

/** Why a pair can't take a challenge on (or, in singles, the invited player can't accept), or null if it can. */
export function acceptBlocker(world: World, c: ChallengeRow, playerId: number): string | null {
  if (c.format === "singles") {
    if (c.status !== "open") return "not_open";
    if (c.postingPlayers.includes(playerId)) return "own";
    if (c.invitedPlayer !== playerId) return "not_invited";
    // One singles game under way at a time for each of the two (doubles games don't count).
    const inSingles = (id: number) => world.challenges.some((x) => x.format === "singles" && ACTIVE.includes(x.status) && [...x.postingPlayers, ...(x.acceptingPlayers ?? [])].includes(id));
    if (inSingles(playerId) || inSingles(c.postingPlayers[0])) return "singles_busy";
    return repeatMatchupBlocker(sameTwoDates(world, c.postingPlayers[0], playerId), world.today);
  }
  const pair = world.activePairOf.get(playerId);
  if (!pair) return "no_pair";
  if (c.status !== "open") return "not_open";
  if (pair.id === c.postingPair) return "own";
  if (pair.players.some((p) => c.postingPlayers.includes(p))) return "own";
  if (busyChallengeFor(world, pair.id)) return "pair_busy";
  const four = foursomeKey([...pair.players, ...c.postingPlayers]);
  const counted = world.challenges.filter((x) => x.acceptedAt && [...ACTIVE, "completed"].includes(x.status));
  const sameFour = counted.filter((x) => x.acceptingPlayers && foursomeKey([...x.postingPlayers, ...x.acceptingPlayers]) === four);
  // Revenge rematches are welcome; only the same four trading wins over and
  // over is capped (lib/ranks.ts CAPS). A player's own daily total isn't.
  return repeatMatchupBlocker(
    sameFour.map((x) => clubDateKeyForInstant(new Date(x.acceptedAt!), world.timezone)),
    world.today,
  );
}

export async function acceptChallenge(playerId: number, id: number): Promise<void> {
  const world = await loadWorld();
  const c = world.challenges.find((x) => x.id === id);
  if (!c) throw new ArenaError("not_found");
  const blocker = acceptBlocker(world, c, playerId);
  if (blocker) throw new ArenaError(blocker);
  if (c.format === "singles") {
    // Still allowed to deal with each other (a block or a suspension since it was sent ends it here).
    if ((await arenaReach(sql, playerId, c.postingPlayers[0])) !== "ok") throw new ArenaError("cant_reach");
    const { rowCount } = await sql.query(
      `UPDATE ${T.challenges} SET status = 'accepted', a1 = $2, a2 = $2, accepted_by = $2, accepted_at = NOW()
       WHERE id = $1 AND status = 'open' AND format = 'singles' AND invited_player = $2 AND available_until > NOW();`,
      [id, playerId],
    );
    if (!rowCount) throw new ArenaError("not_open");
    tellArena({ type: "singles_answered", actorId: playerId, to: c.postingPlayers[0], challengeId: id, accepted: true });
    return;
  }
  const pair = world.activePairOf.get(playerId)!;
  const { rowCount } = await sql.query(
    `UPDATE ${T.challenges} SET status = 'accepted', accepting_pair = $2, a1 = $3, a2 = $4, accepted_by = $5, accepted_at = NOW()
     WHERE id = $1 AND status = 'open' AND available_until > NOW();`,
    [id, pair.id, pair.players[0], pair.players[1], playerId],
  );
  if (!rowCount) throw new ArenaError("not_open");
  // A pair that takes a challenge on is no longer up for one of its own.
  await sql.query(`UPDATE ${T.challenges} SET status = 'cancelled' WHERE posting_pair = $1 AND status = 'open';`, [pair.id]);
  tellLater(c.postingPlayers.filter((p) => p !== playerId), "challenge", "Your challenge was accepted", "Another pair took it on. Open the Arena to set up the game.");
}

export async function callOffChallenge(playerId: number, id: number): Promise<void> {
  const c = await getChallenge(id);
  if (!participantSide(c, playerId)) throw new ArenaError("not_yours");
  await sql.query(`UPDATE ${T.challenges} SET status = 'cancelled', called_off_by = $2 WHERE id = $1 AND status IN ('accepted', 'live');`, [id, playerId]);
}

export async function enterScore(
  playerId: number,
  id: number,
  input: { posting: number; accepting: number } | { retiredBy: "posting" | "accepting" },
): Promise<void> {
  const c = await getChallenge(id);
  if (!participantSide(c, playerId)) throw new ArenaError("not_yours");
  if (c.status !== "live") throw new ArenaError("not_live");
  if ("retiredBy" in input) {
    await sql.query(
      `UPDATE ${T.challenges} SET status = 'awaiting', retired_by = $2, score_posting = NULL, score_accepting = NULL,
         entered_by = $3, entered_at = NOW() WHERE id = $1 AND status = 'live';`,
      [id, input.retiredBy, playerId],
    );
    tellLater(otherSide(c, playerId), "result", "Confirm the game result", "A game was retired. Open the Arena to confirm or dispute it.");
    return;
  }
  if (!isValidGameScore(input.posting, input.accepting)) throw new ArenaError("bad_score");
  await sql.query(
    `UPDATE ${T.challenges} SET status = 'awaiting', score_posting = $2, score_accepting = $3, retired_by = NULL,
       entered_by = $4, entered_at = NOW() WHERE id = $1 AND status = 'live';`,
    [id, input.posting, input.accepting, playerId],
  );
  tellLater(otherSide(c, playerId), "result", "Confirm the game score", `${input.posting}-${input.accepting} was entered. Open the Arena to confirm or dispute it.`);
}

export async function confirmScore(playerId: number, id: number): Promise<void> {
  const c = await getChallenge(id);
  const side = participantSide(c, playerId);
  if (!side) throw new ArenaError("not_yours");
  if (c.status !== "awaiting") throw new ArenaError("not_awaiting");
  if (c.enteredBy && participantSide(c, c.enteredBy) === side) throw new ArenaError("other_pair_confirms");
  await sql.query(
    `UPDATE ${T.challenges} SET status = 'completed', confirmed_by = $2, completed_at = NOW() WHERE id = $1 AND status = 'awaiting';`,
    [id, playerId],
  );
  refresh();
  // The post re-reads the challenge: a dispute that got in first makes none.
  socialLater(() => postConfirmedMatch(sql, id));
}

export async function disputeScore(playerId: number, id: number, note: string): Promise<void> {
  const c = await getChallenge(id);
  const side = participantSide(c, playerId);
  if (!side) throw new ArenaError("not_yours");
  if (c.status !== "awaiting") throw new ArenaError("not_awaiting");
  if (c.enteredBy && participantSide(c, c.enteredBy) === side) throw new ArenaError("other_pair_confirms");
  await sql.query(
    `UPDATE ${T.challenges} SET status = 'disputed', disputed_by = $2, disputed_at = NOW(), dispute_note = $3 WHERE id = $1 AND status = 'awaiting';`,
    [id, playerId, note.trim().slice(0, 300) || null],
  );
}

export async function answerAfterGame(playerId: number, id: number, keep: boolean, again: boolean): Promise<void> {
  const c = await getChallenge(id);
  const side = participantSide(c, playerId);
  if (!side || c.status !== "completed") throw new ArenaError("not_yours");
  await sql.query(
    `INSERT INTO ${T.after} (challenge_id, player_id, keep_pair, again) VALUES ($1, $2, $3, $4)
     ON CONFLICT (challenge_id, player_id) DO UPDATE SET keep_pair = EXCLUDED.keep_pair, again = EXCLUDED.again, answered_at = NOW();`,
    [id, playerId, keep, again],
  );
  // Singles has no pair to keep or put back up: the answer is only recorded (the after-game card is done).
  if (c.format === "singles") return;
  const pairId = side === "posting" ? c.postingPair! : c.acceptingPair!;
  const world = await loadWorld();
  const current = world.activePairOf.get(playerId);
  if (!keep) {
    if (current?.id === pairId && !busyChallengeFor(world, pairId)) await endPair(sql, pairId, "declined_after_match");
    return;
  }
  if (again && current?.id === pairId && !busyChallengeFor(world, pairId) && !world.challenges.some((x) => x.status === "open" && x.postingPair === pairId)) {
    await postChallenge(playerId, 3, "");
  }
}

export async function markRankSeen(playerId: number): Promise<void> {
  const world = await loadWorld();
  const r = world.ranks.get(playerId);
  if (!r) return;
  await sql.query(
    `INSERT INTO ${T.ranks} (player_id, seen_index, peak_index) VALUES ($1, $2, $2)
     ON CONFLICT ${RANKS_KEY} DO UPDATE SET seen_index = GREATEST(${T.ranks}.seen_index, $2), updated_at = NOW();`,
    [playerId, r.earned],
  );
}

/**
 * Keeps a player's stored peak, first-seen rank and tarnish history up to
 * date. A brand-new row starts "seen" at the current rank, so nobody gets a
 * flood of rank-up screens on launch day.
 */
export async function syncPlayerRank(world: World, playerId: number): Promise<{ seen: number; polishedAt: string | null }> {
  const r = world.ranks.get(playerId);
  if (!r) return { seen: 0, polishedAt: null };
  // Read fresh: the world may be a cached snapshot.
  const { rows: own } = await sql.query(`SELECT * FROM ${T.ranks} WHERE player_id = $1;`, [playerId]);
  const stored = own[0]
    ? {
        seen: own[0].seen_index as number,
        peak: own[0].peak_index as number,
        wasTarnished: own[0].was_tarnished as boolean,
        polishedAt: own[0].polished_at ? new Date(own[0].polished_at).toISOString() : null,
      }
    : undefined;
  if (!stored) {
    await sql.query(
      `INSERT INTO ${T.ranks} (player_id, seen_index, peak_index, was_tarnished) VALUES ($1, $2, $2, $3) ON CONFLICT DO NOTHING;`,
      [playerId, r.earned, r.tarnishing],
    );
    return { seen: r.earned, polishedAt: null };
  }
  let polishedAt = stored.polishedAt;
  const polished = stored.wasTarnished && !r.tarnishing;
  if (polished) polishedAt = new Date().toISOString();
  if (r.earned > stored.peak || r.tarnishing !== stored.wasTarnished) {
    await sql.query(
      `UPDATE ${T.ranks} SET peak_index = GREATEST(peak_index, $2), was_tarnished = $3,
         polished_at = CASE WHEN $4 THEN NOW() ELSE polished_at END, updated_at = NOW() WHERE player_id = $1;`,
      [playerId, r.earned, r.tarnishing, polished],
    );
    // A new best rank: it posts itself, once per rank.
    if (r.earned > stored.peak) socialLater(() => postRankUp(sql, playerId, String(r.earned)));
  }
  return { seen: stored.seen, polishedAt };
}

// ---------------------------------------------------------------------------
// Achievements, records and the board
// ---------------------------------------------------------------------------

/** What historyFor reads: the results (in replay order) and the challenges. */
type HistorySource = { results: ReplayPlayerResult[]; challenges: ChallengeRow[] };

export function historyFor(world: HistorySource, playerId: number): HistoryGame[] {
  const out: HistoryGame[] = [];
  for (const r of world.results.filter((x) => x.playerId === playerId)) {
    const c = world.challenges.find((x) => x.id === r.challengeId)!;
    const side = participantSide(c, playerId)!;
    const mine = side === "posting" ? c.postingPlayers : c.acceptingPlayers!;
    const theirs = side === "posting" ? c.acceptingPlayers! : c.postingPlayers;
    out.push({
      challengeId: c.id,
      date: r.date,
      won: r.won,
      retired: Boolean(c.retiredBy),
      own: r.pointsFor,
      other: r.pointsAgainst,
      partnerId: c.format === "singles" ? null : (mine.find((p) => p !== playerId) ?? playerId),
      opponentPairKey: pairKey(theirs[0], theirs[1] ?? theirs[0]),
      giantKiller: r.giantKiller > 0,
      crownBounty: r.crownBounty > 0,
    });
  }
  return out;
}

export function achievementsOf(
  world: HistorySource & Pick<World, "attendedDates" | "clubDays" | "today">,
  playerId: number,
  polishedAt: string | null,
  history = historyFor(world, playerId),
): Partial<Record<AchievementKey, string>> {
  const attended = [...(world.attendedDates.get(playerId) ?? [])].sort();
  const clubDays = [...new Set([...world.clubDays, ...attended])].sort();
  const iron = attended.length >= 10 && computeStreaks(attended, clubDays, [], world.today).best >= 10 ? attended[attended.length - 1] : null;
  return achievementsFrom(history, { ironWolf: iron, polished: polishedAt ? polishedAt.slice(0, 10) : null });
}

export function pairRecord(world: World, pairId: number): { won: number; lost: number; streak: number } {
  const games = world.results
    .filter((r) => r.pairId === pairId)
    .filter((r, i, all) => all.findIndex((x) => x.challengeId === r.challengeId) === i);
  let streak = 0;
  for (const g of games) streak = g.won ? streak + 1 : 0;
  return { won: games.filter((g) => g.won).length, lost: games.filter((g) => !g.won).length, streak };
}

/** Head-to-head between two pairs (by the players in them, any time they met as these pairs). */
export function headToHead(world: World, mine: readonly number[], theirs: readonly number[]): { won: number; lost: number } {
  const k1 = foursomeKey([...mine]);
  const k2 = foursomeKey([...theirs]);
  let won = 0;
  let lost = 0;
  for (const c of world.challenges) {
    if (c.status !== "completed" || !c.acceptingPlayers) continue;
    const ka = foursomeKey(c.postingPlayers);
    const kb = foursomeKey(c.acceptingPlayers);
    if (!((ka === k1 && kb === k2) || (ka === k2 && kb === k1))) continue;
    const r = world.results.find((x) => x.challengeId === c.id && x.playerId === mine[0]);
    if (r?.won) won++;
    else lost++;
  }
  return { won, lost };
}

export function avgRank(world: World, players: readonly number[]): number {
  return players.reduce((s, p) => s + (world.ranks.get(p)?.earned ?? 0), 0) / Math.max(1, players.length);
}

export function bonusesOnOffer(world: World, mine: readonly number[], theirs: readonly number[]): { giantKiller: boolean; newRival: boolean } {
  return {
    giantKiller: avgRank(world, theirs) - avgRank(world, mine) >= GIANT_KILLER_STEPS,
    newRival: !mine.some((m) => theirs.some((t) => world.facedBy.get(m)?.has(t))),
  };
}

export function packLeader(world: World): { playerId: number; games: number } | null {
  const since = addDaysKey(world.today, -(SEAT_WINDOW_DAYS - 1));
  const count = new Map<number, number>();
  for (const r of world.results) if (r.date >= since) count.set(r.playerId, (count.get(r.playerId) ?? 0) + 1);
  const best = [...count.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
  return best ? { playerId: best[0], games: best[1] } : null;
}

export function seasonChampion(world: World): { playerId: number; wp: number; key: string } | null {
  const last = periodRange("quarter", world.today, -1);
  let best: { playerId: number; wp: number } | null = null;
  for (const [id, ev] of world.events) {
    if (!world.players.get(id)?.visible) continue;
    const wp = ev.reduce((s, e) => (e.date >= last.start! && e.date <= last.end! ? s + e.points : s), 0);
    if (wp > 0 && (!best || wp > best.wp)) best = { playerId: id, wp };
  }
  return best ? { ...best, key: last.key } : null;
}

// ---------------------------------------------------------------------------
// Leaderboards (Wolf Points and Challenges tabs)
// ---------------------------------------------------------------------------

export type PointsSource = "all" | "challenges" | "play" | "rr";
const SOURCE_OF: Record<Exclude<PointsSource, "all">, WpSource> = { challenges: "challenge", play: "play", rr: "rr" };

export type PointsBoardRow = {
  rank: number;
  playerId: number;
  name: string;
  initials: string;
  avatarUrl: string | null;
  /** Points from the chosen source(s) in the period. */
  value: number;
  /** The same period split by source (for the row's small print). */
  play: number;
  rr: number;
  challenges: number;
  /** Ladder position (from all-time WP) and Wolf title. */
  index: number;
  seat: Seat | null;
  tarnishing: boolean;
};

/**
 * The leaderboard: one list of Wolf Points from every source (play days,
 * round robin, challenges with bonuses) in the period, or from one source.
 * Only players who show themselves on the leaderboard (plus, for their own
 * eyes, `includePlayerId`).
 */
export async function getPointsBoard(source: PointsSource, range: PeriodRange, includePlayerId?: number, { skipSync = false }: { skipSync?: boolean } = {}): Promise<PointsBoardRow[]> {
  if (!process.env.POSTGRES_URL) return [];
  // `skipSync`: the cached board (lib/leaderboard-data.ts), which the public home page renders. A page render
  // never starts the points sync: it is written work, and the roster-attendance job records play days daily.
  const world = await loadWorld({ skipSync });
  const inRange = (d: string) => (!range.start || d >= range.start) && (!range.end || d <= range.end);
  const rows: (PointsBoardRow & { tie: string })[] = [];
  for (const p of world.players.values()) {
    if (!p.visible && p.id !== includePlayerId) continue;
    const by: Record<WpSource, number> = { play: 0, rr: 0, challenge: 0, achievement: 0 };
    for (const e of world.events.get(p.id) ?? []) if (inRange(e.date) && e.source) by[e.source] += e.points;
    // "All" is every point the player has, achievement bonuses included (as their total and rank are).
    const value = source === "all" ? by.play + by.rr + by.challenge + by.achievement : by[SOURCE_OF[source]];
    if (value <= 0) continue;
    const r = world.ranks.get(p.id);
    rows.push({
      rank: 0,
      playerId: p.id,
      name: p.name,
      initials: p.initials,
      avatarUrl: p.avatarUrl ?? null,
      value,
      play: by.play,
      rr: by.rr,
      challenges: by.challenge,
      index: r?.shown ?? 0,
      seat: r?.seat ?? null,
      tarnishing: r?.tarnishing ?? false,
      tie: "",
    });
  }
  rows.sort((a, b) => b.value - a.value || b.index - a.index || a.name.localeCompare(b.name));
  return rankRows(rows)
    .slice(0, 200)
    .map((r) => {
      const { tie, ...rest } = r;
      void tie; // rankRows needs a tie key; the points board leaves it empty and drops it here
      return rest;
    });
}

/** Rank icon data for every player (leaderboards show it beside names). */
export async function getRankBadges(): Promise<Record<number, { index: number; seat: Seat | null; tarnishing: boolean }>> {
  if (!process.env.POSTGRES_URL) return {};
  const world = await loadWorld();
  const out: Record<number, { index: number; seat: Seat | null; tarnishing: boolean }> = {};
  for (const [id, r] of world.ranks) out[id] = { index: r.shown, seat: r.seat, tarnishing: r.tarnishing };
  return out;
}

/** The player's accepted challenge that hasn't been played yet, if any (one cheap query). */
export async function liveMatchFor(playerId: number): Promise<number | null> {
  const { rows } = await sql.query(
    `SELECT id FROM ${T.challenges} WHERE status = 'accepted' AND $1 IN (p1, p2, a1, a2) ORDER BY accepted_at DESC LIMIT 1;`,
    [playerId],
  );
  return (rows[0]?.id as number | undefined) ?? null;
}

/** Things waiting on the player (badge on the Arena tab): a score to confirm, a team-up request, a singles challenge to answer. Three cheap queries. */
export async function countArenaActions(playerId: number): Promise<number> {
  const [scores, requests, invites] = await Promise.all([
    sql.query(
      `SELECT count(*)::int AS n FROM ${T.challenges}
       WHERE status = 'awaiting' AND entered_at > NOW() - ($2 * INTERVAL '1 hour')
         AND ((($1 = p1 OR $1 = p2) AND entered_by NOT IN (p1, p2)) OR (($1 = a1 OR $1 = a2) AND entered_by NOT IN (a1, a2)));`,
      [playerId, AUTO_CONFIRM_HOURS],
    ),
    sql.query(
      `SELECT count(*)::int AS n FROM ${T.codes} WHERE purpose = 'pair' AND owner_id = $1 AND status = 'requested' AND expires_at > NOW();`,
      [playerId],
    ),
    sql.query(
      `SELECT count(*)::int AS n FROM ${T.challenges} WHERE format = 'singles' AND status = 'open' AND invited_player = $1 AND available_until > NOW();`,
      [playerId],
    ),
  ]);
  return (scores.rows[0]?.n ?? 0) + (requests.rows[0]?.n ?? 0) + (invites.rows[0]?.n ?? 0);
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

export type AdminOutcome = "posting" | "accepting" | "void" | "as_entered" | "swap";

export async function adminResolve(id: number, outcome: AdminOutcome, reason: string): Promise<void> {
  const c = await getChallenge(id);
  if (outcome === "swap") {
    await swapScore(c);
  } else if (outcome === "void") {
    await sql.query(`UPDATE ${T.challenges} SET status = 'void', void_reason = $2 WHERE id = $1;`, [id, reason.trim().slice(0, 300) || "Voided by an admin"]);
  } else if (outcome === "as_entered") {
    await sql.query(`UPDATE ${T.challenges} SET status = 'completed', resolved_by_admin = TRUE, completed_at = coalesce(completed_at, NOW()) WHERE id = $1;`, [id]);
  } else {
    // An admin decides the winner without a score: recorded as the other pair retiring.
    const loser = outcome === "posting" ? "accepting" : "posting";
    if (!c.playedOn) await sql.query(`UPDATE ${T.challenges} SET played_on = $2 WHERE id = $1;`, [id, getClubToday(new Date(), await clubClock()).dateKey]);
    await sql.query(
      `UPDATE ${T.challenges} SET status = 'completed', resolved_by_admin = TRUE, retired_by = $2, score_posting = NULL, score_accepting = NULL,
         completed_at = coalesce(completed_at, NOW()) WHERE id = $1;`,
      [id, loser],
    );
  }
  refresh();
  if (outcome !== "void") socialLater(() => postConfirmedMatch(sql, id));
}

/**
 * Fixes a score entered the wrong way round (e.g. 21–19 saved as 19–21): the
 * two pairs' scores trade places and the other pair becomes the winner.
 * Points are worked out from the records, so they follow on their own; the
 * four players' stored peak rank is set back to what their points earn now,
 * so a rank reached only through the wrong win doesn't stay (as in
 * recalculateAllPoints).
 */
async function swapScore(c: ChallengeRow): Promise<void> {
  if (c.status !== "completed" && c.status !== "disputed") throw new ArenaError("not_swappable");
  if (c.retiredBy || c.scorePosting === null || c.scoreAccepting === null) throw new ArenaError("not_swappable");
  if (!c.acceptingPlayers) throw new ArenaError("not_swappable");
  const { rowCount } = await sql.query(
    `UPDATE ${T.challenges}
     SET score_posting = score_accepting, score_accepting = score_posting,
         status = 'completed', resolved_by_admin = TRUE, completed_at = coalesce(completed_at, NOW())
     WHERE id = $1 AND status IN ('completed', 'disputed') AND retired_by IS NULL
       AND score_posting = $2 AND score_accepting = $3;`,
    [c.id, c.scorePosting, c.scoreAccepting],
  );
  // Someone else changed it first (e.g. a second click): leave it as it is.
  if (!rowCount) return;
  invalidateWorld();
  const world = await loadWorld({ skipSync: true });
  for (const playerId of [...c.postingPlayers, ...c.acceptingPlayers]) {
    const r = world.ranks.get(playerId);
    if (!r) continue;
    const earned = indexForWp(r.wpTotal);
    await sql.query(
      `UPDATE ${T.ranks} SET peak_index = $2, seen_index = LEAST(seen_index, $2), updated_at = NOW()
       WHERE player_id = $1 AND peak_index > $2;`,
      [playerId, earned],
    );
  }
  invalidateWorld();
}

export async function countDisputes(): Promise<number> {
  try {
    const { rows } = await sql.query(`SELECT count(*)::int AS n FROM ${T.challenges} WHERE status = 'disputed';`);
    return rows[0]?.n ?? 0;
  } catch {
    return 0;
  }
}

/** Removes everything a deleted account had in the Arena from play (results stay for the other players). */
export async function endPlayerArena(playerId: number): Promise<void> {
  const { rows } = await sql.query(`SELECT pair_id FROM ${T.members} WHERE player_id = $1 AND active;`, [playerId]);
  for (const r of rows) await endPair(sql, r.pair_id, "account_deleted");
  await sql.query(
    `UPDATE ${T.challenges} SET status = 'cancelled' WHERE status IN ('open', 'accepted') AND (p1 = $1 OR p2 = $1 OR a1 = $1 OR a2 = $1 OR invited_player = $1);`,
    [playerId],
  );
}

export async function arenaExport(playerId: number): Promise<Record<string, unknown>> {
  const [pairs, challenges] = await Promise.all([
    // Named columns, so "Download my data" doesn't change shape when the
    // table gains an internal column (Phase 3: tenant_id).
    sql.query(
      `SELECT id, player_low, player_high, name, formed_at, ended_at, ended_reason
       FROM ${T.pairs} WHERE player_low = $1 OR player_high = $1 ORDER BY id;`,
      [playerId],
    ),
    sql.query(
      `SELECT id, format, status, posted_at, accepted_at, checked_in_at, played_on, score_posting, score_accepting, retired_by, completed_at
       FROM ${T.challenges} WHERE p1 = $1 OR p2 = $1 OR a1 = $1 OR a2 = $1 OR invited_player = $1 ORDER BY id;`,
      [playerId],
    ),
  ]);
  return { pairs: pairs.rows, challenges: challenges.rows };
}
