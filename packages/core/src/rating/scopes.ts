// The scopes of a skill-rating board (build sheet N1): Club, City, Country, World.
//
// Pure, like boards.ts, which it builds on: callers (apps/web/lib/ratings/global.ts) load the rows of the people who
// opted in to wider boards, this decides who is on which board and which scopes are worth offering.
//
// The rules, in one place:
// - Club is the club's own board (clubBoard in lib/ratings/store.ts). Everything below is a WIDER board and is
//   opt-in, per person: the rows given here are only of people who opted in (the database function says so; see
//   migration 0068). `leaderboard()` keeps its own checks as well (opted in, never a junior, settled or provisional,
//   recent).
// - A person's place is the club they play for: one row per (person, club) comes in, each with that club's city
//   (only a club listed in the directory has one) and country (every club has one). A person in two clubs is on a
//   City board if ANY of their clubs is in that city, and counts once.
// - City and Country are those of the club the viewer is looking from (the club in the path of the request). World is
//   every club of the deployment's region (build plan 6.9).
// - Only scopes that have data are offered: at least MIN_BOARD_ENTRIES people on the board, and a wider scope only
//   when it adds someone over the narrower one (a Country board of the same people as the City board is not a new
//   board).
// - A person is named by what they opted in with: a name and a handle (random, theirs alone; never an account id).
import { leaderboard, placeKey, type BoardPlayer, type BoardOptions } from "./boards.ts";

export const BOARD_SCOPES = ["club", "city", "country", "world"] as const;
export type BoardScope = (typeof BOARD_SCOPES)[number];
/** The scopes wider than the club. */
export type WideScope = Exclude<BoardScope, "club">;
export const WIDE_SCOPES: readonly WideScope[] = ["city", "country", "world"];

/** At least this many people on a wider board before it is offered (one person alone is not a board). */
export const MIN_BOARD_ENTRIES = 2;
/** A wider board lists this many people at most (ranked); the viewer's own row is always added. */
export const WIDE_BOARD_MAX_RANKED = 200;
export const WIDE_BOARD_MAX_PROVISIONAL = 100;

/** One person at one of their clubs, as the database function gives them. Never an account id. */
export type WideRow = {
  handle: string;
  name: string;
  rating: number;
  rd: number;
  games: number;
  /** YYYY-MM-DD of the latest verified game. */
  lastPlayed: string;
  /** The club's city when the club is listed in the directory with one, else null. */
  city: string | null;
  /** ISO 3166-1 alpha-2 of the club. */
  country: string | null;
  isViewer: boolean;
};

/** Where the viewer is looking from: the place of the club in the request. */
export type ViewerPlace = { city: string | null; country: string | null };

export type WideEntry = { rank: number; handle: string; name: string; rating: number; rd: number; games: number; you: boolean };
export type WideBoard = { ranked: WideEntry[]; provisional: WideEntry[] };

/** Whether this club-row is in the scope for a viewer looking from `place`. A scope without the place it needs has nobody. */
export function inScope(row: Pick<WideRow, "city" | "country">, scope: WideScope, place: ViewerPlace): boolean {
  if (scope === "world") return true;
  const country = place.country?.toUpperCase();
  if (!country || row.country?.toUpperCase() !== country) return false;
  if (scope === "country") return true;
  const city = placeKey(place.city);
  return !!city && placeKey(row.city) === city;
}

/** One person once: of the rows that fall in the scope, the first (rows are sorted by the caller, so it is stable). */
function peopleIn(rows: readonly WideRow[], scope: WideScope, place: ViewerPlace): WideRow[] {
  const seen = new Set<string>();
  const out: WideRow[] = [];
  for (const r of rows) {
    if (seen.has(r.handle) || !inScope(r, scope, place)) continue;
    seen.add(r.handle);
    out.push(r);
  }
  return out;
}

/**
 * One wider board. `rows` are only people who opted in; the same checks as every board apply (a settled rating is
 * ranked, a new one is listed apart, a rating untested for half a year is off). The viewer's own entry is always
 * returned when they are on the board, even past the cap, so "your row" is never missing.
 */
export function wideBoard(rows: readonly WideRow[], scope: WideScope, place: ViewerPlace, options: BoardOptions): WideBoard {
  const people = peopleIn(
    [...rows].sort((a, b) => (a.handle < b.handle ? -1 : a.handle > b.handle ? 1 : 0)),
    scope,
    place,
  );
  const players: BoardPlayer[] = people.map((p, i) => ({
    playerId: i,
    rating: p.rating,
    rd: p.rd,
    games: p.games,
    lastPlayed: p.lastPlayed,
    optedIn: true,
    junior: false,
    city: null,
    country: null,
    birthYear: null,
    gender: null,
  }));
  const board = leaderboard(players, { scope: "world" }, options);
  const entry = (b: { rank: number; playerId: number; rating: number; rd: number; games: number }): WideEntry => {
    const p = people[b.playerId];
    return { rank: b.rank, handle: p.handle, name: p.name, rating: b.rating, rd: b.rd, games: b.games, you: p.isViewer };
  };
  const capped = <T extends WideEntry>(list: T[], max: number): T[] => {
    const head = list.slice(0, max);
    const mine = list.find((e) => e.you);
    return mine && !head.includes(mine) ? [...head, mine] : head;
  };
  return {
    ranked: capped(board.ranked.map(entry), WIDE_BOARD_MAX_RANKED),
    provisional: capped(board.provisional.map(entry), WIDE_BOARD_MAX_PROVISIONAL),
  };
}

/**
 * The scopes worth offering, with how many people each lists (ranked and provisional). Club always comes first and
 * is the caller's (its count is not known here). A wider scope is offered when it lists at least MIN_BOARD_ENTRIES
 * people and more than the narrower wider scope offered before it.
 */
export function wideScopes(rows: readonly WideRow[], place: ViewerPlace, options: BoardOptions): { scope: WideScope; count: number }[] {
  const out: { scope: WideScope; count: number }[] = [];
  let before = 0;
  for (const scope of WIDE_SCOPES) {
    const b = wideBoard(rows, scope, place, options);
    const count = b.ranked.length + b.provisional.length;
    // The cap may have added the viewer after the head: a count is what is on the board, so count it again plainly.
    if (count >= MIN_BOARD_ENTRIES && count > before) {
      out.push({ scope, count });
      before = count;
    }
  }
  return out;
}


/** Whether a scope name is one of the four. */
export function isBoardScope(v: unknown): v is BoardScope {
  return typeof v === "string" && (BOARD_SCOPES as readonly string[]).includes(v);
}
