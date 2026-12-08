// Availability polls (build sheet item 1.3, module `polls`). The rules are
// packages/core/src/polls; these are only the shapes on the wire.
import { z } from "zod";
import { clubParams } from "./clubs.ts";

export const POLL_ANSWER_VALUES = ["yes", "maybe", "no"] as const;
export const pollAnswerSchema = z.enum(POLL_ANSWER_VALUES);

const id = z.coerce.number<number>().int().positive().max(2147483647);
export const pollParams = clubParams.extend({ id });

/** Someone who answered, as the person asking may see them. */
export const pollVoterSchema = z.object({ id: z.number().int(), name: z.string() });

export const pollOptionSchema = z.object({
  id: z.number().int(),
  /** 1 is the earliest time. */
  position: z.number().int(),
  startsAt: z.string(),
  endsAt: z.string().nullable(),
  /** How many can play at that time; null: no limit given. */
  capacity: z.number().int().nullable(),
  yes: z.number().int(),
  maybe: z.number().int(),
  no: z.number().int(),
  /** Places left once everyone who said yes comes (negative: more than fit); null without a capacity. */
  spotsLeft: z.number().int().nullable(),
  /** Its place in the overlap summary (1: suits most people); level times share it. */
  rank: z.number().int(),
  /** Ranked first with at least one yes. */
  best: z.boolean(),
  /** The person's own answer, or null. */
  myAnswer: pollAnswerSchema.nullable(),
  /**
   * Who gave each answer, by name, as the person may see them: a club admin
   * sees every member; a member sees themselves and members shown on the
   * leaderboard. Everyone else is in the counts only.
   */
  voters: z.object({ yes: z.array(pollVoterSchema), maybe: z.array(pollVoterSchema), no: z.array(pollVoterSchema) }),
});

export const pollSummarySchema = z.object({
  id: z.number().int(),
  title: z.string(),
  /** Taking answers now (not closed by an admin, and its closing time not passed). */
  open: z.boolean(),
  closesAt: z.string().nullable(),
  closedAt: z.string().nullable(),
  createdAt: z.string(),
  /** How many members have answered at least one time. */
  responders: z.number().int(),
  /** The person has answered at least one time. */
  answered: z.boolean(),
  /** When the times start: the earliest and the latest. */
  firstStartsAt: z.string(),
  lastStartsAt: z.string(),
});

export const pollsResponse = z.object({
  /** Open polls first, then closed ones; newest first in each. */
  polls: z.array(pollSummarySchema),
  /** The person may make and close polls (a club owner or admin). */
  canManage: z.boolean(),
});

export const pollDetailSchema = pollSummarySchema.extend({
  /** In time order. */
  options: z.array(pollOptionSchema),
  /** The option ids in the overlap summary's order: most yes first. */
  ranking: z.array(z.number().int()),
});

export const pollResponse = z.object({ poll: pollDetailSchema, canManage: z.boolean() });

const when = z.string().trim().min(1).max(40);
export const pollCreateRequest = z.object({
  title: z.string().max(400),
  options: z
    .array(
      z.object({
        startsAt: when,
        endsAt: when.nullable().optional(),
        capacity: z.number().int().nullable().optional(),
      }),
    )
    .max(10),
  closesAt: when.nullable().optional(),
});

/** The person's answers for one or more times; each replaces what they answered for that time before. */
export const pollVoteRequest = z.object({
  votes: z.array(z.object({ optionId: z.number().int().positive().max(2147483647), answer: pollAnswerSchema })).min(1).max(10),
});

// ── Lineups with a waiting list (build sheet item 1.4) ──────────────────────
// Built by a club admin from a closed poll's answers for one time; the rules
// are packages/core/src/polls/lineup.ts.

export const LINEUP_STATUS_VALUES = ["playing", "waiting", "withdrawn"] as const;
export const LINEUP_SOURCE_VALUES = ["yes", "maybe", "late"] as const;

/** One person on the lineup, as the person asking may see them. */
export const pollLineupEntrySchema = z.object({
  id: z.number().int(),
  /** Null when the person asking may not see the name (the polls rule), or the account is deleted. */
  name: z.string().nullable(),
  /** The person asking. */
  me: z.boolean(),
  status: z.enum(LINEUP_STATUS_VALUES),
  /** While playing: their court, 1 the first. */
  court: z.number().int().nullable(),
  /** While waiting: their place, 1 next in. */
  waitPosition: z.number().int().nullable(),
  /** How they got on: their poll answer, or joining late. */
  source: z.enum(LINEUP_SOURCE_VALUES),
  /** First come, first served: when they answered (or asked to join). */
  joinedAt: z.string(),
  /** When they moved from the waiting list onto a court; null if they never did. */
  promotedAt: z.string().nullable(),
});

export const pollLineupSchema = z.object({
  id: z.number().int(),
  pollId: z.number().int(),
  /** The poll's time this lineup is for. */
  optionId: z.number().int(),
  startsAt: z.string(),
  endsAt: z.string().nullable(),
  courts: z.number().int(),
  perCourt: z.number().int(),
  /** courts × perCourt. */
  capacity: z.number().int(),
  /** Places on the courts nobody has (only when nobody waits). */
  openSpots: z.number().int(),
  /** Members see it; before that, a draft only club admins see. */
  published: z.boolean(),
  publishedAt: z.string().nullable(),
  /** Its time has begun: nobody joins or leaves any more. */
  started: z.boolean(),
  /** Every court, 1 first, with who plays on it. */
  courtList: z.array(z.object({ court: z.number().int(), players: z.array(pollLineupEntrySchema) })),
  /** The waiting list in order: the first is next in. */
  waiting: z.array(pollLineupEntrySchema),
  /** Who left (club admins only; empty for members). */
  withdrawn: z.array(pollLineupEntrySchema),
  /** The person asking's own place, or null. */
  mine: z.object({ status: z.enum(LINEUP_STATUS_VALUES), court: z.number().int().nullable(), waitPosition: z.number().int().nullable() }).nullable(),
  /** The person asking may join (published, not begun, not on it). */
  canJoin: z.boolean(),
  /** The person asking may leave (published, not begun, on it). */
  canLeave: z.boolean(),
});

export const pollLineupResponse = z.object({
  /** Null: no lineup yet, or (for a member) still a draft. */
  lineup: pollLineupSchema.nullable(),
  /** The person may build, publish and change it (a club owner or admin). */
  canManage: z.boolean(),
  /** After someone left: who took their place from the waiting list (null otherwise). */
  promoted: z.number().int().nullable(),
});

/** Build (or build again, while a draft) the lineup for one of the poll's times. */
export const pollLineupBuildRequest = z.object({
  optionId: z.number().int().positive().max(2147483647),
  courts: z.number().int(),
  perCourt: z.number().int(),
});

/** Take someone off the lineup (a member: only themselves). */
export const pollLineupWithdrawRequest = z.object({
  playerId: z.number().int().positive().max(2147483647),
});
