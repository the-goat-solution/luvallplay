// The wider skill-rating boards (build sheet item N1, migration 0068): City, Country and World, beside the club's own.
// Design and risks: docs/plans/build-sheet/n1-security-notes.md.
//
// OPT-IN, per person: off until they turn it on in their own settings, and turning it off takes them off every wider
// board at once (the row is deleted). To turn it on a person confirms they are 18 or over (the same confirmation
// Social and the Marketplace hold). Wider boards are two-way: you see them by being on them (the database function
// returns nothing for a viewer who has not opted in), and nobody under 18 can be on them: a junior has no account,
// and an account without the confirmation has no row.
//
// WHO IS SHOWN, and how: by a name (the one the club's own board already shows) and a handle of their own, a random
// 12-letter id that is NOT their account id (so `playerId` is 0 on a wider board). Never an email, an account id, a
// club or anything private to a club. Who is on a board, and from which club, is decided in the database function
// rating_global_rows (migration 0068): opted in, live, not suspended from Social, visible on leaderboards, no block
// either way with the viewer, a placed club that has ratings on and is not private. Nothing here widens that.
//
// WHERE: the viewer's place is the club in the request path: its city (tenants.theme.directory.city, only for a club
// listed in the directory) and its country (tenants.country). A person's place is the club they play for, so on a
// City board they are there when any club of theirs is in that city. The rules are pure (@luvallplay/core/rating
// scopes.ts).
//
// NOTIFICATIONS: none. Turning this on or off only changes the person's own visibility: nobody is mentioned, replied
// to, invited or asked anything (docs/NOTIFICATIONS.md, "Skill ratings").
//
// CACHING: nothing here is cached, in memory or shared; the answer is per viewer (their blocks, their own row) and the
// response is `Cache-Control: no-store` (lib/app-api.ts). Opting out is a DELETE the next request sees.
import {
  reliability,
  wideBoard,
  wideScopes,
  type BoardScope,
  type RatingDiscipline,
  type Reliability,
  type ViewerPlace,
  type WideEntry,
  type WideRow,
  type WideScope,
} from "@luvallplay/core/rating";
import type { Db } from "../polls/store.ts";
import { newPublicId } from "../social/public-id.ts";
import { ownRating, type RatingView } from "./store.ts";

type Row = Record<string, unknown>;

export type WideBoardEntry = {
  rank: number;
  /** Always 0: a wider board never carries an account id. */
  playerId: 0;
  handle: string;
  name: string;
  rating: number;
  rd: number;
  games: number;
  reliability: Reliability;
  you: boolean;
};

export type GlobalState = {
  optedIn: boolean;
  /** The viewer's place: the club in the request's city (when listed) and country. */
  place: ViewerPlace;
  /** The wider scopes with data (empty when the viewer has not opted in). */
  scopes: { scope: WideScope; count: number }[];
};

export type WideBoardAnswer = {
  sport: string;
  discipline: RatingDiscipline;
  scope: WideScope;
  ranked: WideBoardEntry[];
  provisional: WideBoardEntry[];
  you: RatingView | null;
  global: GlobalState;
};

/** A date as YYYY-MM-DD in a time zone: "today" for a club is its own day, not UTC's. */
export function todayIn(timezone: string, now = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

/** The club in the request: where the viewer is looking from, and its day. A club with no city listed has no City board. */
export async function clubPlace(db: Db, clubId: number): Promise<{ place: ViewerPlace; today: string } | null> {
  const r = (await db.query(`SELECT country, timezone, theme FROM tenants WHERE id = $1`, [clubId])).rows[0];
  if (!r) return null;
  const dir = (r.theme as { directory?: { listed?: unknown; city?: unknown } } | null)?.directory;
  const city = dir?.listed === true && typeof dir.city === "string" ? dir.city.trim().slice(0, 100) : "";
  return { place: { city: city || null, country: typeof r.country === "string" ? r.country : null }, today: todayIn(String(r.timezone ?? "UTC")) };
}

export async function isOptedIn(db: Db, playerId: number): Promise<boolean> {
  return (await db.query(`SELECT 1 FROM rating_global_profiles WHERE player_id = $1`, [playerId])).rows.length > 0;
}

export type JoinResult = { ok: true; changed: boolean } | { ok: false; code: "adult_required" | "not_found" };

/**
 * Turns wider boards on for the person: they confirmed they are 18 or over (`adultConfirmed === true`, nothing else
 * counts). Idempotent: already on is a no-op, and keeps their handle.
 */
export async function joinGlobalBoards(db: Db, playerId: number, adultConfirmed: unknown, newId: () => string = newPublicId): Promise<JoinResult> {
  if (!Number.isInteger(playerId)) return { ok: false, code: "not_found" };
  const live = (await db.query(`SELECT 1 FROM players WHERE id = $1 AND deleted_at IS NULL`, [playerId])).rows.length > 0;
  if (!live) return { ok: false, code: "not_found" };
  if (await isOptedIn(db, playerId)) return { ok: true, changed: false };
  if (adultConfirmed !== true) return { ok: false, code: "adult_required" };
  // A handle is random; if it is somebody's already, draw again.
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await db.query(
        `INSERT INTO rating_global_profiles (player_id, handle, adult_confirmed_at) VALUES ($1, $2, now()) ON CONFLICT (player_id) DO NOTHING RETURNING player_id`,
        [playerId, newId()],
      );
      return { ok: true, changed: r.rows.length > 0 };
    } catch (e) {
      const clash = (e as { code?: string; constraint?: string }).code === "23505" && (e as { constraint?: string }).constraint === "rating_global_profiles_handle_key";
      if (!clash || attempt >= 4) throw e;
    }
  }
}

/** Turns wider boards off: the person is on none of them from this moment. Their handle goes with the row. */
export async function leaveGlobalBoards(db: Db, playerId: number): Promise<{ changed: boolean }> {
  if (!Number.isInteger(playerId)) return { changed: false };
  const r = await db.query(`DELETE FROM rating_global_profiles WHERE player_id = $1 RETURNING player_id`, [playerId]);
  return { changed: r.rows.length > 0 };
}

/** The people on the wider boards for this viewer, sport and discipline, one row per (person, club). No rows unless the viewer opted in. */
export async function wideRows(db: Db, viewerId: number, sport: string, discipline: RatingDiscipline, country: string | null): Promise<WideRow[]> {
  const r = await db.query(`SELECT handle, name, rating, rd, games, last_played::text AS last_played, city, country, is_viewer FROM rating_global_rows($1::int, $2::text, $3::text, $4::text)`, [viewerId, sport, discipline, country]);
  return r.rows.map((x: Row) => ({
    handle: String(x.handle),
    name: String(x.name ?? "").trim(),
    rating: Number(x.rating),
    rd: Number(x.rd),
    games: Number(x.games),
    lastPlayed: String(x.last_played).slice(0, 10),
    city: x.city === null || x.city === undefined ? null : String(x.city),
    country: x.country === null || x.country === undefined ? null : String(x.country),
    isViewer: x.is_viewer === true,
  }));
}

/** What the club board tells about the wider ones: whether the viewer is on, where they look from, and the scopes with data. */
export async function globalState(db: Db, clubId: number, viewerId: number, sport: string, discipline: RatingDiscipline): Promise<GlobalState> {
  const here = await clubPlace(db, clubId);
  const place = here?.place ?? { city: null, country: null };
  if (!here || !(await isOptedIn(db, viewerId))) return { optedIn: false, place, scopes: [] };
  const rows = await wideRows(db, viewerId, sport, discipline, null);
  return { optedIn: true, place, scopes: wideScopes(rows, place, { today: here.today }) };
}

const entryOf = (e: WideEntry): WideBoardEntry => ({
  rank: e.rank,
  playerId: 0,
  handle: e.handle,
  name: e.name,
  rating: e.rating,
  rd: e.rd,
  games: e.games,
  reliability: reliability({ rd: e.rd, games: e.games }),
  you: e.you,
});

/**
 * One wider board, or null when the viewer has not opted in (the caller answers 403). The rows come already limited to
 * who may be shown to this viewer; the scope narrows them by place.
 */
export async function wideBoardFor(db: Db, clubId: number, viewerId: number, sport: string, discipline: RatingDiscipline, scope: WideScope): Promise<WideBoardAnswer | null> {
  const here = await clubPlace(db, clubId);
  if (!here || !(await isOptedIn(db, viewerId))) return null;
  const [rows, mine] = await Promise.all([wideRows(db, viewerId, sport, discipline, null), ownRating(db, viewerId, sport, discipline)]);
  const board = wideBoard(rows, scope, here.place, { today: here.today });
  return {
    sport,
    discipline,
    scope,
    ranked: board.ranked.map(entryOf),
    provisional: board.provisional.map(entryOf),
    you: mine,
    global: { optedIn: true, place: here.place, scopes: wideScopes(rows, here.place, { today: here.today }) },
  };
}

export type { BoardScope };
