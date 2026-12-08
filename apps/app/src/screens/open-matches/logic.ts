// Open matches' small rules (build sheet item 1.6): the sentence for each of
// the server's refusals, the words for a game's state, and the post form's
// answers turned into the request. Pure, so tests/open-matches.test.ts can
// read it. Who may join, and whether a slot is free, are the server's.
import type { OpenMatchesKey } from "@luvallplay/i18n/open-matches";
import { zonedInstant } from "../../lib/format.ts";

/** The server's refusal codes (apps/web/lib/app-open-matches.ts, the endpoints' notes) and their sentences. */
export const OPEN_MATCH_ERRORS: Record<string, OpenMatchesKey> = {
  starts_invalid: "err_starts_invalid",
  starts_in_past: "err_starts_in_past",
  starts_too_far: "err_starts_too_far",
  slots_invalid: "err_slots_invalid",
  place_too_long: "err_place_too_long",
  note_too_long: "err_note_too_long",
  not_allowed: "err_not_allowed",
  level_invalid: "err_level_invalid",
  discipline_invalid: "err_discipline_invalid",
  too_many: "err_too_many",
  suspended: "err_suspended",
  not_member: "err_not_member",
  forbidden: "err_forbidden",
  not_found: "err_not_found",
  already_in: "err_already_in",
  full: "err_full",
  started: "err_started",
  cancelled: "err_cancelled",
  not_in: "err_not_in",
  poster: "err_poster",
};

/** The sentence for a refusal (the server's code), or the general one. */
export function openMatchErrorKey(err: unknown): OpenMatchesKey {
  const code = (err as { code?: string } | null)?.code ?? "";
  return OPEN_MATCH_ERRORS[code] ?? "err_failed";
}

export const LEVELS = ["beginner", "improver", "intermediate", "advanced", "competitive"] as const;
export type Level = (typeof LEVELS)[number];
export const DISCIPLINES = ["singles", "doubles", "mixed"] as const;
export type Discipline = (typeof DISCIPLINES)[number];
export const LEVEL_KEY: Record<(typeof LEVELS)[number], OpenMatchesKey> = {
  beginner: "level_beginner",
  improver: "level_improver",
  intermediate: "level_intermediate",
  advanced: "level_advanced",
  competitive: "level_competitive",
};
export const DISCIPLINE_KEY: Record<(typeof DISCIPLINES)[number], OpenMatchesKey> = {
  singles: "discipline_singles",
  doubles: "discipline_doubles",
  mixed: "discipline_mixed",
};

/** A doubles game: the form starts here. */
export const DEFAULT_SLOTS = 4;
export const SLOT_CHOICES = [2, 3, 4, 5, 6, 7, 8] as const;

export type PostForm = { date: string; start: string; slots: string; place: string; level: string; discipline: string; note: string };
export const blankPost = (): PostForm => ({ date: "", start: "", slots: String(DEFAULT_SLOTS), place: "", level: "", discipline: "", note: "" });

/**
 * The request for a filled-in form, with the club's own clock for the date and time (whatever the device's), or the
 * sentence to show when the date or time can't be read. The server checks everything else again.
 */
export function postBody(f: PostForm, timeZone: string): { body: { startsAt: string; slots: number; place: string | null; note: string | null; level: Level | null; discipline: Discipline | null } } | { error: OpenMatchesKey } {
  const startsAt = zonedInstant(f.date, f.start, timeZone);
  if (!startsAt) return { error: "err_starts_invalid" };
  return {
    body: {
      startsAt,
      slots: Number(f.slots),
      place: f.place.trim() || null,
      note: f.note.trim() || null,
      level: (f.level || null) as Level | null,
      discipline: (f.discipline || null) as Discipline | null,
    },
  };
}

/** Luvallplay's published safety contact (the same address the safety page and the store listings give). */
export const SAFETY_EMAIL = "safety@luvallplay.com";

/** An email to the safety contact about one game, its subject naming it. */
export function reportGameHref(subject: string): string {
  return `mailto:${SAFETY_EMAIL}?subject=${encodeURIComponent(subject)}`;
}

/** The words for how many slots a game has free. */
export function freeKey(free: number): { key: OpenMatchesKey; n: number } {
  return free === 1 ? { key: "slots_free_one", n: 1 } : { key: "slots_free", n: free };
}
