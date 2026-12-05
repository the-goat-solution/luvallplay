// Rotating-partner social nights (build sheet item 2.3, module `round-robin`).
// The rules are packages/core/src/rotation; these are only the shapes on the
// wire. Read-only for players: an admin runs the night from the admin console.
//
// event -> rounds -> matches -> side scores -> standings, with a `format`
// (americano; mexicano from item 2.6, whose rounds are made one at a time from
// the standings; king_of_court from item 2.7, whose rounds are made one at a time
// from the wins and losses: winners up a court, losers down) so the same shapes
// serve all three. `kind` is the format; `format` is its older, two-valued form.
import { z } from "zod";
import { clubParams } from "./clubs.ts";

/** The two formats apps released before King of the Court know. `format` stays within them (see `kind`). */
export const ROTATION_FORMAT_VALUES = ["americano", "mexicano"] as const;
/** Every format a night can have; read from `kind`. */
export const ROTATION_KIND_VALUES = ["americano", "mexicano", "king_of_court"] as const;
export const ROTATION_STATUS_VALUES = ["live", "finished"] as const;
export const ROTATION_ROUND_STATUS_VALUES = ["live", "done"] as const;

export const rotationParams = clubParams.extend({ id: z.coerce.number<number>().int().positive().max(2147483647) });

/** A person on the night, as the person asking may see them. */
export const rotationPersonSchema = z.object({
  /** Null when the person asking may not see the name (the polls rule), the account is deleted, or either has blocked the other. */
  name: z.string().nullable(),
  /** The person asking. */
  you: z.boolean(),
});

export const rotationEventSummarySchema = z.object({
  id: z.number().int(),
  /**
   * Kept for apps built before King of the Court: a response may not give them a value they do not know,
   * so a King of the Court night reports "americano" here (an older app then shows its courts, partners
   * and server-ranked table as a plain night, which is correct). Newer apps read `kind`.
   */
  format: z.enum(ROTATION_FORMAT_VALUES),
  /** The night's real format: americano, mexicano, or king_of_court (winners up a court, losers down). */
  kind: z.enum(ROTATION_KIND_VALUES),
  title: z.string(),
  /** The club's local date of the night, YYYY-MM-DD. */
  playedOn: z.string(),
  /** live: a round has started; finished: the night is over. */
  status: z.enum(ROTATION_STATUS_VALUES),
  courts: z.number().int(),
  pointsPerMatch: z.number().int(),
  roundsPlanned: z.number().int(),
  /** Rounds that have started (live or done). */
  roundsStarted: z.number().int(),
  players: z.number().int(),
  /** The person asking is playing. */
  mine: z.boolean(),
});

export const rotationStandingSchema = z.object({
  /** 1 for the leader; players level on points, wins and point difference share a rank (King of the Court: level on court reached too). */
  rank: z.number().int(),
  person: rotationPersonSchema,
  /** King of the Court only: the court the player reached (where they play next; 1 is the King court), null before their first scored game. Always null for the other formats. */
  court: z.number().int().nullable(),
  played: z.number().int(),
  wins: z.number().int(),
  draws: z.number().int(),
  losses: z.number().int(),
  pointsFor: z.number().int(),
  pointsAgainst: z.number().int(),
  diff: z.number().int(),
});

export const rotationMatchSchema = z.object({
  court: z.number().int(),
  /** The two on side a, then the two on side b. */
  a: z.array(rotationPersonSchema),
  b: z.array(rotationPersonSchema),
  /** Null until the match has a score. */
  scoreA: z.number().int().nullable(),
  scoreB: z.number().int().nullable(),
  /** The person asking is in this match. */
  mine: z.boolean(),
});

export const rotationRoundSchema = z.object({
  round: z.number().int(),
  /** live: being played; done: every match has a score. */
  status: z.enum(ROTATION_ROUND_STATUS_VALUES),
  startedAt: z.string(),
  matches: z.array(rotationMatchSchema),
  byes: z.array(rotationPersonSchema),
});

/** The person asking, on this night: what they play next. */
export const rotationMineSchema = z.object({
  /** Their place on the table; null if they are not playing or nothing is scored yet. */
  rank: z.number().int().nullable(),
  /** Their match in the round being played, not yet scored; null when they have none right now. */
  next: z
    .object({
      round: z.number().int(),
      court: z.number().int(),
      partner: rotationPersonSchema,
      opponents: z.array(rotationPersonSchema),
      /** King of the Court only: how the player got to this court from their last game: up a court, down a court, or staying (the top court's winners, the bottom court's losers). Null for the other formats, in round 1, and when coming back from sitting out. */
      move: z.enum(["up", "down", "stay"]).nullable(),
    })
    .nullable(),
  /** The round being played has them sitting out. */
  sittingOut: z.boolean(),
});

export const rotationEventSchema = rotationEventSummarySchema.extend({
  /** Best first. */
  standings: z.array(rotationStandingSchema),
  /** Rounds that have started, soonest first; planned rounds not started yet are never listed. */
  rounds: z.array(rotationRoundSchema),
  /** Null for a club member who is not playing. */
  me: rotationMineSchema.nullable(),
});

export const rotationListResponse = z.object({
  /** The club's nights that have started, newest first. */
  events: z.array(rotationEventSummarySchema),
});

export const rotationGetResponse = z.object({ event: rotationEventSchema });
