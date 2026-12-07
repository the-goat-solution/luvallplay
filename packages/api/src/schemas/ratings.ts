// Skill ratings (build sheet item 2.1, module `ratings`). The maths is
// packages/core/src/rating; the job and the reads are apps/web/lib/ratings;
// these are only the shapes on the wire. Every rating is rounded to whole
// points here (the database keeps the exact values).
import { z } from "zod";
import { clubParams } from "./clubs.ts";

export const RATING_DISCIPLINE_VALUES = ["singles", "doubles"] as const;
export const RATING_RELIABILITY_VALUES = ["low", "medium", "high"] as const;
/** The board's scopes (N1): the club's own, and the wider ones people opt in to. */
export const RATING_SCOPE_VALUES = ["club", "city", "country", "world"] as const;

const sport = z.string().regex(/^[a-z][a-z-]{1,39}$/);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** The club's board: the sport is the club's when left out; doubles when the discipline is. */
export const ratingsBoardQuery = z.object({
  sport: sport.optional(),
  discipline: z.enum(RATING_DISCIPLINE_VALUES).optional(),
  /** Club (the default), or a wider board: City and Country are the request's club's, World is every club's. Wider boards are for people who opted in (403 not_opted_in otherwise). */
  scope: z.enum(RATING_SCOPE_VALUES).optional(),
});

export const ratingsSportQuery = z.object({ sport: sport.optional() });

/** Own history: one discipline, a page of frozen weeks older than `before` (a week's start date). */
export const ratingsHistoryQuery = z.object({
  sport: sport.optional(),
  discipline: z.enum(RATING_DISCIPLINE_VALUES).optional(),
  before: day.optional(),
});

export const ratingSchema = z.object({
  discipline: z.enum(RATING_DISCIPLINE_VALUES),
  rating: z.number().int(),
  /** Rating deviation: how unsure the rating still is. */
  rd: z.number().int(),
  /** The 95% range, rating ± 2·RD. */
  low: z.number().int(),
  high: z.number().int(),
  reliability: z.enum(RATING_RELIABILITY_VALUES),
  /** Verified games that counted. */
  games: z.number().int(),
  wins: z.number().int(),
  losses: z.number().int(),
  draws: z.number().int(),
  lastPlayed: day.nullable(),
});

export const ratingsBoardEntrySchema = z.object({
  /** 0 on the provisional list. Players level on the shown rating share a rank. */
  rank: z.number().int(),
  playerId: z.number().int(),
  name: z.string(),
  rating: z.number().int(),
  rd: z.number().int(),
  games: z.number().int(),
  reliability: z.enum(RATING_RELIABILITY_VALUES),
  you: z.boolean(),
  /** A wider board's name for the person (random, theirs alone; `playerId` is 0 there). Not sent on the club board. */
  handle: z.string().optional(),
});

/** Wider boards: whether the viewer is on them, where they look from, and the wider scopes that have data. */
export const ratingsGlobalSchema = z.object({
  optedIn: z.boolean(),
  /** The request's club's place: its city (only a club listed in the directory has one) and its country (ISO 3166-1 alpha-2). */
  place: z.object({ city: z.string().nullable(), country: z.string().nullable() }),
  scopes: z.array(z.object({ scope: z.enum(["city", "country", "world"]), count: z.number().int() })),
});

export const ratingsBoardResponse = z.object({
  /** Null when the club has no sport that is scored. */
  sport: z.string().nullable(),
  discipline: z.enum(RATING_DISCIPLINE_VALUES),
  /** Settled ratings, best first. */
  ranked: z.array(ratingsBoardEntrySchema),
  /** Fewer than 5 games or still too unsure to rank. */
  provisional: z.array(ratingsBoardEntrySchema),
  /** The viewer's own rating (shown even when they hide from boards); null before their first counted game. */
  you: ratingSchema.nullable(),
  /** The scope this is the board of (the club's when none was asked). */
  scope: z.enum(RATING_SCOPE_VALUES).optional(),
  /** About the wider boards (N1); left out when the club has no sport that is scored. */
  global: ratingsGlobalSchema.optional(),
});

export const ratingsMeResponse = z.object({
  sport: z.string().nullable(),
  ratings: z.array(
    ratingSchema.extend({
      /** The rating at the end of each of the last frozen weeks played, oldest first. */
      trend: z.array(z.object({ periodStart: day, rating: z.number().int() })),
      /** Games this week (still open: they can move until the week freezes). */
      thisWeek: z.number().int(),
    }),
  ),
});

/** A person in one of the viewer's games; the name is null for a deleted account ("a former player"). */
export const ratingsHistoryPersonSchema = z.object({ name: z.string().nullable() });

export const ratingsHistoryWeekSchema = z.object({
  /** The Monday the week began. */
  periodStart: day,
  /** Whole weeks sat out before it (each made the rating less sure). */
  idleWeeks: z.number().int(),
  before: z.number().int(),
  after: z.number().int(),
  /** The change, to one decimal. */
  change: z.number(),
  games: z.array(
    z.object({
      date: day,
      partners: z.array(ratingsHistoryPersonSchema),
      opponents: z.array(ratingsHistoryPersonSchema),
      /** The chance the viewer's side was given before the game, 0 to 1. */
      expected: z.number(),
      result: z.enum(["win", "loss", "draw"]),
      /** This game's share of the week's change, to one decimal. */
      points: z.number(),
    }),
  ),
});

export const ratingsHistoryResponse = z.object({
  sport: z.string().nullable(),
  discipline: z.enum(RATING_DISCIPLINE_VALUES),
  /** Frozen weeks, newest first. */
  weeks: z.array(ratingsHistoryWeekSchema),
  /** This week's games, still open. */
  pending: z.array(ratingsHistoryWeekSchema),
  /** Pass as `before` for older weeks; null at the end. */
  nextBefore: day.nullable(),
});

export const ratingsPlayerParams = clubParams.extend({ id: z.coerce.number<number>().int().positive().max(2147483647) });

export const ratingsPlayerResponse = z.object({
  sport: z.string().nullable(),
  playerId: z.number().int(),
  name: z.string(),
  ratings: z.array(ratingSchema),
});
