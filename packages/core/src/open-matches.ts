// Open matches (3-week build sheet item 1.6, module `polls`): a game that needs
// more players. A member posts a time, how many players the game takes in all
// (themselves included) and, if they like, a place, a level and a note; the
// game is open to the club's members until it is full, cancelled or has begun.
// Anyone in the club can join in one tap and fills a slot; when the last slot
// goes the game is full and closed to joiners; someone who leaves frees their
// slot and the game is open again. A member can have a few open games at once
// (so the club's list can't be flooded).
//
// Pure: the API (apps/web/lib/open-matches) asks these and never decides on
// its own. The limits are the database's checks (migration 0046).
import { PROFILE_DISCIPLINES, PROFILE_LEVELS, type ProfileDiscipline, type ProfileLevel } from "./player-profile.ts";
import { cleanText } from "./social/rules.ts";
import { screenText } from "./social/screen.ts";

export const OPEN_MATCH_LIMITS = {
  /** Players the game takes in all, the poster included. */
  minSlots: 2,
  maxSlots: 8,
  place: 80,
  note: 200,
  /** Games a member can have open (not cancelled, not begun) at once. */
  perPlayer: 3,
  /** The furthest ahead a game can be posted, in days. */
  daysAhead: 60,
} as const;

export type Result<T, C extends string> = { ok: true; value: T } | { ok: false; code: C };
const fail = <C extends string>(code: C): { ok: false; code: C } => ({ ok: false, code });

export type NewOpenMatchInput = {
  startsAt: string;
  slots: number;
  place?: string | null;
  note?: string | null;
  level?: string | null;
  discipline?: string | null;
};

export type NewOpenMatch = {
  startsAt: string;
  slots: number;
  place: string | null;
  note: string | null;
  level: ProfileLevel | null;
  discipline: ProfileDiscipline | null;
};

export type NewOpenMatchError =
  | "starts_invalid"
  | "starts_in_past"
  | "starts_too_far"
  | "slots_invalid"
  | "place_too_long"
  | "note_too_long"
  | "not_allowed"
  | "level_invalid"
  | "discipline_invalid";

/** A new open match as it is saved, or the first thing wrong with it. The time must be ahead of `now`, within `daysAhead`. */
export function checkNewOpenMatch(input: NewOpenMatchInput, now: Date): Result<NewOpenMatch, NewOpenMatchError> {
  const ms = typeof input.startsAt === "string" && input.startsAt.trim() ? Date.parse(input.startsAt) : NaN;
  if (!Number.isFinite(ms)) return fail("starts_invalid");
  if (ms <= now.getTime()) return fail("starts_in_past");
  if (ms > now.getTime() + OPEN_MATCH_LIMITS.daysAhead * 86_400_000) return fail("starts_too_far");
  const slots = input.slots;
  if (!Number.isInteger(slots) || slots < OPEN_MATCH_LIMITS.minSlots || slots > OPEN_MATCH_LIMITS.maxSlots) return fail("slots_invalid");

  const optional = (raw: string | null | undefined, max: number, tooLong: "place_too_long" | "note_too_long") => {
    if (raw === undefined || raw === null || !String(raw).trim()) return { ok: true as const, text: null };
    const t = cleanText(String(raw), max);
    return t.ok ? { ok: true as const, text: t.text } : { ok: false as const, code: tooLong };
  };
  const place = optional(input.place, OPEN_MATCH_LIMITS.place, "place_too_long");
  if (!place.ok) return fail(place.code);
  const note = optional(input.note, OPEN_MATCH_LIMITS.note, "note_too_long");
  if (!note.ok) return fail(note.code);
  // Every member of the club reads these, so they pass the word filter (as an Arena note does). A held word is
  // refused too: nobody reviews a game before it is shown.
  if ([place.text, note.text].some((text) => text !== null && screenText(text) !== "ok")) return fail("not_allowed");

  let level: ProfileLevel | null = null;
  if (input.level !== undefined && input.level !== null) {
    if (!(PROFILE_LEVELS as readonly string[]).includes(input.level)) return fail("level_invalid");
    level = input.level as ProfileLevel;
  }
  let discipline: ProfileDiscipline | null = null;
  if (input.discipline !== undefined && input.discipline !== null) {
    if (!(PROFILE_DISCIPLINES as readonly string[]).includes(input.discipline)) return fail("discipline_invalid");
    discipline = input.discipline as ProfileDiscipline;
  }
  return { ok: true, value: { startsAt: new Date(ms).toISOString(), slots, place: place.text, note: note.text, level, discipline } };
}

/** Where a game stands: cancelled by its poster, begun (nobody can join or leave any more), full, or open. */
export type OpenMatchState = "open" | "full" | "started" | "cancelled";

export function openMatchState(m: { cancelledAt: string | null; startsAt: string; filled: number; slots: number }, now: Date): OpenMatchState {
  if (m.cancelledAt) return "cancelled";
  if (Date.parse(m.startsAt) <= now.getTime()) return "started";
  return m.filled >= m.slots ? "full" : "open";
}

/** Free slots; never below zero. */
export const freeSlots = (m: { filled: number; slots: number }): number => Math.max(0, m.slots - m.filled);
