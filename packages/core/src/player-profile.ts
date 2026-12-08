// A player's playing profile (3-week build sheet item 1.1: profile
// onboarding): how they play, per sport. Four answers, every one optional
// (skipping never blocks anyone), kept in player_sport_profiles (migration
// 0045), one row per person and sport.
//
//   level       how strong they think they are, on a five-step scale of
//               plain words (not numbers: nobody should have to rate
//               themselves). It also seeds the start of their rating.
//   side        the side of the court they like (left, right, either).
//   style       attacking, defensive, all_round, net_player. Badminton first
//               and sport-neutral: each means something in every racket sport.
//   discipline  singles, doubles or mixed.
//
// Private to the person: no club view, leaderboard or other player reads it.
//
// Pure: the API (apps/web/lib/player-profile) asks these and never decides on its own.
import { DEFAULT_RATING, DEFAULT_RD, DEFAULT_VOLATILITY } from "./rating/glicko2.ts";
import { SCORED_SPORTS } from "./scoring/rules.ts";

export const PROFILE_LEVELS = ["beginner", "improver", "intermediate", "advanced", "competitive"] as const;
export type ProfileLevel = (typeof PROFILE_LEVELS)[number];
export const PROFILE_SIDES = ["left", "right", "front", "back", "either"] as const;
export type ProfileSide = (typeof PROFILE_SIDES)[number];
/** What apps released before Front and Back can read: those two read as "either" (the real answer travels beside it). */
export const sideForOldApps = (side: ProfileSide | null): "left" | "right" | "either" | null => (side === "front" || side === "back" ? "either" : side);
export const PROFILE_STYLES = ["attacking", "defensive", "all_round", "net_player"] as const;
export type ProfileStyle = (typeof PROFILE_STYLES)[number];
export const PROFILE_DISCIPLINES = ["singles", "doubles", "mixed"] as const;
export type ProfileDiscipline = (typeof PROFILE_DISCIPLINES)[number];

/** The sports a profile can be for: the ones with a scoring pack (the club's own sports are free text). */
export const PROFILE_SPORTS: readonly string[] = SCORED_SPORTS;
/** The sport a profile is for when the club names none we know. The app is badminton first. */
export const DEFAULT_PROFILE_SPORT = "badminton";

/**
 * Where a rating starts for each level (Glicko-2's own scale, `DEFAULT_RATING`
 * 1500 in the middle). Steps are a little under one class apart, so a wrong
 * guess is put right within a handful of verified matches. The rating's
 * deviation is `SEED_RD_WITH_LEVEL` (250, still provisional) with a level and
 * the default 350 without one: `seedFromLevel` (item 2.1).
 */
export const LEVEL_START_RATING: Readonly<Record<ProfileLevel, number>> = {
  beginner: 1200,
  improver: 1350,
  intermediate: DEFAULT_RATING,
  advanced: 1700,
  competitive: 1900,
};

const isIn = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === "string" && (list as readonly string[]).includes(v);
export const isProfileLevel = (v: unknown): v is ProfileLevel => isIn(PROFILE_LEVELS, v);
export const isProfileSide = (v: unknown): v is ProfileSide => isIn(PROFILE_SIDES, v);
export const isProfileStyle = (v: unknown): v is ProfileStyle => isIn(PROFILE_STYLES, v);
export const isProfileDiscipline = (v: unknown): v is ProfileDiscipline => isIn(PROFILE_DISCIPLINES, v);
export const isProfileSport = (v: unknown): v is string => typeof v === "string" && PROFILE_SPORTS.includes(v);

/**
 * The rating a player starts at, from the level they stated. No level (they
 * skipped, or a value we don't know) is the default start, 1500, exactly what
 * every player gets today. Stored as the seed of a rating (item 2.1, `seedFromLevel`).
 */
export function startingRating(level: unknown): number {
  return isProfileLevel(level) ? LEVEL_START_RATING[level] : DEFAULT_RATING;
}

/**
 * RD of a rating seeded from a stated level (2.1 design §3). ±2·RD = ±500, so a
 * wrong self-report corrects itself within weeks, and it is still well above
 * BOARD_MAX_RD (110): a seeded rating is provisional until it is played in.
 */
export const SEED_RD_WITH_LEVEL = 250;

export type RatingSeed = {
  rating: number;
  rd: number;
  volatility: number;
  /** The level it came from; null when the person gave none. */
  level: ProfileLevel | null;
  source: "level" | "default";
};

/**
 * Where a person's rating starts in a sport, from the level they stated
 * (`startingRating`). No level (skipped, unknown) is Glicko-2's own new
 * rating, 1500 / 350. The seed is frozen when their first game counts (the
 * caller stores it), so changing the level later never reseeds.
 */
export function seedFromLevel(level: unknown): RatingSeed {
  if (!isProfileLevel(level)) return { rating: DEFAULT_RATING, rd: DEFAULT_RD, volatility: DEFAULT_VOLATILITY, level: null, source: "default" };
  return { rating: startingRating(level), rd: SEED_RD_WITH_LEVEL, volatility: DEFAULT_VOLATILITY, level, source: "level" };
}

/** One sport's profile: every answer may be missing. */
export type PlayingProfile = {
  sport: string;
  level: ProfileLevel | null;
  side: ProfileSide | null;
  style: ProfileStyle | null;
  discipline: ProfileDiscipline | null;
};

export type ProfileProblem = "sport" | "level" | "side" | "style" | "discipline";

/** What a person sent: a missing or null answer is "no answer"; an unknown word is a problem. */
export function checkPlayingProfile(input: unknown): { ok: true; value: PlayingProfile } | { ok: false; field: ProfileProblem } {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return { ok: false, field: "sport" };
  const o = input as Record<string, unknown>;
  if (!isProfileSport(o.sport)) return { ok: false, field: "sport" };
  const pick = <T extends string>(key: ProfileProblem, ok: (v: unknown) => v is T): { value: T | null } | null => {
    const v = o[key];
    if (v === undefined || v === null) return { value: null };
    return ok(v) ? { value: v } : null;
  };
  const level = pick("level", isProfileLevel);
  if (!level) return { ok: false, field: "level" };
  const side = pick("side", isProfileSide);
  if (!side) return { ok: false, field: "side" };
  const style = pick("style", isProfileStyle);
  if (!style) return { ok: false, field: "style" };
  const discipline = pick("discipline", isProfileDiscipline);
  if (!discipline) return { ok: false, field: "discipline" };
  return { ok: true, value: { sport: o.sport, level: level.value, side: side.value, style: style.value, discipline: discipline.value } };
}

/** Whether any of the four answers is given (a row with none is no profile). */
export const hasAnyAnswer = (p: Pick<PlayingProfile, "level" | "side" | "style" | "discipline">): boolean =>
  p.level !== null || p.side !== null || p.style !== null || p.discipline !== null;

/** The sport an onboarding is for: the club's first sport with a profile, else the default. */
export function profileSportFor(clubSports: readonly string[] | null | undefined): string {
  return (clubSports ?? []).find(isProfileSport) ?? DEFAULT_PROFILE_SPORT;
}
