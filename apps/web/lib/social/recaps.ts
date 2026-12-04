// The weekly recap post (build sheet item 2.5; modules `social` and `ratings`;
// migration 0058, table social_club_recaps).
//
// What it is: once a week, on Sunday evening club time, a club that opted in
// gets one recap in its Community space (its club page): the week's validated
// games, the top three movers, the biggest climb on the club's board and the
// link to its open availability poll. The maths of what goes in it is
// packages/core/src/recap (pure, tested as a table); this file reads the data,
// writes the row and reads it back for a person.
//
// A system post by the club, not by a person. The club's own posts are
// social_posts, which needs an author account, so the recap has its own small
// table instead of a fake author or a change to postVisibleSql. It is shown to
// the people who see the club's posts: someone with Community in that club,
// who is not banned from its space (the same two checks, socialAccess and
// social_club_bans). It never leaves the club: no "everyone" audience.
//
// Once per club per ISO week, by a key, not a time check: the table's
// UNIQUE (club_id, week_key) and `INSERT ... ON CONFLICT DO NOTHING`. A second
// run, a retry and two runs at once post it once.
//
// Who is named. The recap is written once for the whole club, so it only
// names people who are fine to name for everyone: an active member who shows
// on the club's leaderboard (not opted out of ranking), a live account with a
// Community profile and Community in this club, not banned from it and not
// suspended. Juniors have no account, so they can't be in a game or a list.
// What depends on who is reading is applied when it is read: each name goes
// through the profile gate for that person (a block either way, a suspension
// or a deleted account removes it from what they see).
//
// Gates, all checked by the job for each club: Community on (the club's module
// switch and this deployment's pilot list), Skill ratings on, and the club's
// own switch (club_settings "weekly_recap", Admin -> Settings), which is OFF
// until an owner or admin turns it on.
//
// Nobody is notified: no push and no inbox item (docs/NOTIFICATIONS.md,
// "Weekly recap"). It is information, and it is on the club page.
//
// Takes a small `Db`, like lib/social/posts.ts, so tests and scripts share it.
import { scoredSportOf } from "@luvallplay/core/match-results";
import { RATING_ALGO_VERSION, periodOf, type RatingDiscipline } from "@luvallplay/core/rating";
import { buildRecap, recapDue, type Recap, type RecapLine, type RecapMatch, type RecapPlayer, type RecapPollRef, type RecapWeek } from "@luvallplay/core/recap";
import { getClubNow } from "../dates.ts";
import type { Env } from "../juniors/switch-rule.ts";
import { notSuspendedSql } from "../moderation/suspensions.ts";
import { ON_BOARD } from "../ratings/store.ts";
import { refreshClubRatings } from "../ratings/refresh.ts";
import type { TxDb } from "../ratings/job.ts";
import { socialAccess } from "./access.ts";
import { visibleNames } from "./feed.ts";
import { bannedInClub, type Db } from "./posts.ts";

type Row = Record<string, unknown>;

/** The club's own switch for the weekly recap (club_settings key). Off until set to true. */
export const RECAP_SETTING = "weekly_recap";

/** Whether the club switched the weekly recap on. Absent, null or anything but true: off. */
export async function recapSwitchOn(db: Db, clubId: number): Promise<boolean> {
  const { rows } = await db.query(`SELECT value FROM club_settings WHERE tenant_id = $1 AND key = $2`, [clubId, RECAP_SETTING]);
  return rows[0]?.value === true;
}

// The switch is saved by Admin -> Settings (app/admin/(console)/settings/page.tsx, saveClubSetting("weekly_recap")).

// ── Reading the week ────────────────────────────────────────────────────────

/** May be named: has a Community profile, has Community in this club, is not banned from its space, is not suspended. */
const NAMEABLE = (club: string, who: string) =>
  `(EXISTS (SELECT 1 FROM social_profiles np WHERE np.player_id = ${who})
    AND EXISTS (SELECT 1 FROM social_clubs_of(${who}) AS nc(c) WHERE nc.c = ${club})
    AND NOT EXISTS (SELECT 1 FROM social_club_bans nb WHERE nb.club_id = ${club} AND nb.player_id = ${who})
    AND ${notSuspendedSql(who, "social")})`;

type WeekGame = { matchId?: unknown; expected?: unknown };
type StoredWeek = { period?: unknown; before?: { rating?: unknown; rd?: unknown }; after?: { rating?: unknown; rd?: unknown }; games?: unknown };

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * Everyone on the club's board in one sport and discipline, with what the
 * week did to their rating, and one line per game they played (the chance the
 * ratings gave them). The week is the rating period: this week's games are in
 * `ratings.pending` until the week freezes (Wednesday), then in rating_history.
 */
async function weekPlayers(db: Db, clubId: number, sport: string, discipline: RatingDiscipline, period: number): Promise<{ players: RecapPlayer[]; lines: RecapLine[] }> {
  const { rows } = await db.query(
    `SELECT r.player_id, r.rating, r.rd, r.games, r.last_played::text AS last_played, r.pending,
            h.before_rating, h.before_rd, h.after_rating, h.after_rd, h.games AS hist_games,
            ${NAMEABLE("$1", "r.player_id")} AS nameable
       FROM ratings r
       LEFT JOIN rating_history h ON h.player_id = r.player_id AND h.sport = r.sport AND h.discipline = r.discipline AND h.algo_version = $4 AND h.period = $5
      WHERE r.sport = $2 AND r.discipline = $3 AND r.games > 0 AND ${ON_BOARD("$1", "r.player_id")}`,
    [clubId, sport, discipline, RATING_ALGO_VERSION, period],
  );
  const players: RecapPlayer[] = [];
  const lines: RecapLine[] = [];
  for (const r of rows) {
    const playerId = Number(r.player_id);
    const current = { rating: Number(r.rating), rd: Number(r.rd), games: Number(r.games) };
    const lastPlayed = r.last_played ? String(r.last_played) : "";
    // The week's own line: frozen history, or the open week in `pending`.
    let before: { rating: number; rd: number } | null = null;
    let after: { rating: number; rd: number } | null = null;
    let games: WeekGame[] = [];
    if (r.before_rating !== null && r.before_rating !== undefined) {
      before = { rating: Number(r.before_rating), rd: Number(r.before_rd) };
      after = { rating: Number(r.after_rating), rd: Number(r.after_rd) };
      games = Array.isArray(r.hist_games) ? (r.hist_games as WeekGame[]) : [];
    } else if (Array.isArray(r.pending)) {
      const w = (r.pending as StoredWeek[]).find((x) => x.period === period);
      const [br, bd, ar, ad] = [num(w?.before?.rating), num(w?.before?.rd), num(w?.after?.rating), num(w?.after?.rd)];
      if (w && br !== null && bd !== null && ar !== null && ad !== null) {
        before = { rating: br, rd: bd };
        after = { rating: ar, rd: ad };
        games = Array.isArray(w.games) ? (w.games as WeekGame[]) : [];
      }
    }
    for (const g of games) {
      const expected = num(g.expected);
      if (typeof g.matchId === "string" && expected !== null) lines.push({ playerId, matchId: g.matchId, expected });
    }
    const weekGames = games.length;
    players.push({
      playerId,
      onBoard: true,
      eligible: r.nameable === true,
      before: before ? { ...before, games: Math.max(0, current.games - weekGames), lastPlayed: null } : { ...current, lastPlayed: lastPlayed || null },
      after: after ? { ...after, games: current.games, lastPlayed } : { ...current, lastPlayed },
      weekGames,
    });
  }
  return { players, lines };
}

/** The club's open availability poll that still has a time ahead: the newest one. Null without one. */
async function openPoll(db: Db, clubId: number): Promise<RecapPollRef | null> {
  const r = (
    await db.query(
      `SELECT p.id, p.title FROM polls p
        WHERE p.tenant_id = $1 AND p.closed_at IS NULL AND (p.closes_at IS NULL OR p.closes_at > now())
          AND EXISTS (SELECT 1 FROM poll_options o WHERE o.tenant_id = p.tenant_id AND o.poll_id = p.id AND o.starts_at > now())
        ORDER BY p.created_at DESC, p.id DESC LIMIT 1`,
      [clubId],
    )
  ).rows[0];
  return r ? { id: Number(r.id), title: String(r.title) } : null;
}

/** The club's recap for a week, from the database. Null when there is nothing to say (no validated game counted). */
export async function recapFor(db: Db, clubId: number, week: RecapWeek, { polls }: { polls: boolean }): Promise<Recap | null> {
  const club = (await db.query(`SELECT sports FROM tenants WHERE id = $1`, [clubId])).rows[0];
  const sport = club ? scoredSportOf(Array.isArray(club.sports) ? club.sports.map(String) : []) : null;
  if (!sport) return null;
  const period = periodOf(week.start);
  // The games that counted in this rating week, in the club's ledger.
  const ledger = (
    await db.query(
      `SELECT match_id, discipline, side_a, side_b, winner FROM rating_matches
        WHERE club_id = $1 AND sport = $2 AND rated_period = $3 AND excluded_at IS NULL ORDER BY match_id`,
      [clubId, sport, period],
    )
  ).rows;
  if (ledger.length === 0) return null;
  const matches: RecapMatch[] = ledger.map((m: Row) => ({
    id: String(m.match_id),
    sideA: (Array.isArray(m.side_a) ? m.side_a : []).map(Number),
    sideB: (Array.isArray(m.side_b) ? m.side_b : []).map(Number),
    winner: m.winner === "a" || m.winner === "b" ? m.winner : "draw",
  }));
  // The board and the movers are for the discipline played most this week (doubles when level); the lines of both
  // disciplines feed the notable games.
  const count = (d: string) => ledger.filter((m: Row) => m.discipline === d).length;
  const main: RatingDiscipline = count("singles") > count("doubles") ? "singles" : "doubles";
  const other: RatingDiscipline = main === "doubles" ? "singles" : "doubles";
  const [primary, secondary] = await Promise.all([weekPlayers(db, clubId, sport, main, period), weekPlayers(db, clubId, sport, other, period)]);
  // Someone on the board in the other discipline only can be named in a notable game, but holds no place on this board.
  const here = new Set(primary.players.map((p) => p.playerId));
  const alsoNamed = secondary.players.filter((p) => p.eligible && !here.has(p.playerId)).map((p) => p.playerId);
  return buildRecap({
    week,
    matches,
    players: primary.players,
    lines: [...primary.lines, ...secondary.lines],
    alsoNamed,
    poll: polls ? await openPoll(db, clubId) : null,
  });
}

// ── Writing it ──────────────────────────────────────────────────────────────

/** What is stored: ids, never names. Read back by `latestRecap`. */
export type RecapPayload = {
  v: 1;
  weekEnd: string;
  matches: number;
  notable: { winners: number[]; losers: number[]; chance: number }[];
  movers: { id: number; before: number; after: number; change: number }[];
  climb: { id: number; from: number; to: number; places: number } | null;
  poll: { id: number; title: string } | null;
};

export function payloadOf(r: Recap): RecapPayload {
  return {
    v: 1,
    weekEnd: r.week.end,
    matches: r.matches,
    notable: r.notable.map((n) => ({ winners: n.winners, losers: n.losers, chance: n.chance })),
    movers: r.movers.map((m) => ({ id: m.playerId, before: m.before, after: m.after, change: m.change })),
    climb: r.climb ? { id: r.climb.playerId, from: r.climb.from, to: r.climb.to, places: r.climb.places } : null,
    poll: r.poll,
  };
}

/** Posts a recap, once per club and week. True when this call made it; false when it was there already. */
export async function postRecap(db: Db, clubId: number, recap: Recap): Promise<boolean> {
  const { rows } = await db.query(
    `INSERT INTO social_club_recaps (club_id, week_key, week_start, payload) VALUES ($1, $2, $3::date, $4::jsonb)
     ON CONFLICT (club_id, week_key) DO NOTHING RETURNING id`,
    [clubId, recap.week.key, recap.week.start, JSON.stringify(payloadOf(recap))],
  );
  return rows.length === 1;
}

// ── The job, for one club ───────────────────────────────────────────────────

export type RecapRun = { posted: boolean; week?: string; skipped?: string };

export type RecapJobOptions = {
  /** The moment it is (tests pass their own). */
  now?: Date;
  /** The modules that are on for the club right now (lib/club-modules.ts), pilot lists included. */
  modules: ReadonlySet<string>;
  /** The Arena's challenges table for this deployment, or null (lib/app-ratings.ts arenaTable). */
  arenaTable: string | null;
};

/**
 * One club's turn. Does nothing unless it is Sunday evening to Monday early
 * morning in the club's time zone, Community and Skill ratings are on, the
 * club switched the recap on, and this week has no recap yet. Brings the
 * ratings up to date first (idempotent, best effort), then posts. Safe to run
 * any number of times, also at once.
 */
export async function runWeeklyRecap(db: TxDb & Db, clubId: number, { now = new Date(), modules, arenaTable }: RecapJobOptions): Promise<RecapRun> {
  const club = (await db.query(`SELECT timezone, status FROM tenants WHERE id = $1`, [clubId])).rows[0];
  if (!club || club.status !== "active") return { posted: false, skipped: "no active club" };
  const clock = getClubNow(now, String(club.timezone));
  const week = recapDue({ date: clock.dateKey, hour: clock.hour });
  if (!week) return { posted: false, skipped: "not due" };
  if (!modules.has("social") || !modules.has("ratings")) return { posted: false, week: week.key, skipped: "module off" };
  if (!(await recapSwitchOn(db, clubId))) return { posted: false, week: week.key, skipped: "switched off" };
  const there = await db.query(`SELECT 1 FROM social_club_recaps WHERE club_id = $1 AND week_key = $2`, [clubId, week.key]);
  if (there.rows.length > 0) return { posted: false, week: week.key, skipped: "already posted" };

  // The week's games and ratings as they are now: a refresh that is already current changes nothing.
  try {
    await refreshClubRatings(db, clubId, { arenaTable });
  } catch (err) {
    console.error(`[recap] ratings refresh failed for club ${clubId}:`, err);
  }

  const recap = await recapFor(db, clubId, week, { polls: modules.has("polls") });
  if (!recap) return { posted: false, week: week.key, skipped: "no games" };
  return { posted: await postRecap(db, clubId, recap), week: week.key };
}

// ── Reading it, for a person ────────────────────────────────────────────────

export type RecapPerson = { name: string; you: boolean };
export type ReadRecap = {
  weekStart: string;
  weekEnd: string;
  postedAt: string;
  matches: number;
  notable: { winners: RecapPerson[]; losers: RecapPerson[]; chance: number }[];
  movers: (RecapPerson & { before: number; after: number; change: number })[];
  climb: (RecapPerson & { from: number; to: number; places: number }) | null;
  poll: { id: number; title: string } | null;
};

/**
 * The club's latest recap as this person may see it: they need Community in
 * the club and must not be banned from its space, else null, exactly as for a
 * club with no recap. Each name goes through the profile gate for them, so a
 * block, a suspension or a deleted account takes that name (and the game or
 * line it belongs to) out of what they see; ids are never returned.
 */
export async function latestRecap(db: Db, viewerId: number, clubId: number, { env = process.env }: { env?: Env } = {}): Promise<ReadRecap | null> {
  const access = await socialAccess(db, viewerId, env);
  if (!access.ok || !access.clubIds.includes(clubId)) return null;
  if (await bannedInClub(db, viewerId, clubId)) return null;
  const row = (
    await db.query(
      `SELECT week_start::text AS week_start, payload, created_at FROM social_club_recaps WHERE club_id = $1 ORDER BY week_start DESC LIMIT 1`,
      [clubId],
    )
  ).rows[0];
  if (!row || typeof row.payload !== "object" || row.payload === null) return null;
  const p = row.payload as Partial<RecapPayload>;
  if (p.v !== 1) return null;
  const ids = (list: unknown): number[] => (Array.isArray(list) ? list.map(Number).filter((n) => Number.isInteger(n)) : []);
  const notable = Array.isArray(p.notable) ? p.notable : [];
  const movers = Array.isArray(p.movers) ? p.movers : [];
  const everyone = [...new Set([...notable.flatMap((n) => [...ids(n.winners), ...ids(n.losers)]), ...movers.map((m) => Number(m.id)), ...(p.climb ? [Number(p.climb.id)] : [])])];
  const names = await visibleNames(db, viewerId, everyone, env);
  const person = (id: number): RecapPerson | null => {
    const name = names.get(id);
    return name === undefined ? null : { name, you: id === viewerId };
  };
  const all = (list: number[]): RecapPerson[] | null => {
    const out = list.map(person);
    return out.every((x): x is RecapPerson => x !== null) ? (out as RecapPerson[]) : null;
  };
  const climber = p.climb ? person(Number(p.climb.id)) : null;
  return {
    weekStart: String(row.week_start),
    weekEnd: String(p.weekEnd ?? row.week_start),
    postedAt: new Date(row.created_at as string | Date).toISOString(),
    matches: Number(p.matches ?? 0),
    notable: notable.flatMap((n) => {
      const winners = all(ids(n.winners));
      const losers = all(ids(n.losers));
      return winners && losers ? [{ winners, losers, chance: Number(n.chance) }] : [];
    }),
    movers: movers.flatMap((m) => {
      const who = person(Number(m.id));
      return who ? [{ ...who, before: Number(m.before), after: Number(m.after), change: Number(m.change) }] : [];
    }),
    climb: p.climb && climber ? { ...climber, from: Number(p.climb.from), to: Number(p.climb.to), places: Number(p.climb.places) } : null,
    poll: p.poll && Number.isInteger(Number(p.poll.id)) ? { id: Number(p.poll.id), title: String(p.poll.title ?? "") } : null,
  };
}
