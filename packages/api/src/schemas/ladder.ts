// The pairs ladder and challenge matches (build sheet item 2.8, module `polls`).
// The rules are packages/core/src/ladder; these are only the shapes on the wire.
//
// pair -> ladder position (1 is the top) -> challenge -> a game -> a validated result.
// The ladder only moves when the challenge's game has a validated result
// (the existing results flow, which also moves ratings), when an unanswered
// challenge lapses as a forfeit, or when a pair leaves.
import { z } from "zod";
import { clubParams } from "./clubs.ts";

export const LADDER_PAIR_STATUS_VALUES = ["pending", "active", "retired"] as const;
export const LADDER_CHALLENGE_STATUS_VALUES = ["pending", "accepted", "declined", "lapsed", "played", "expired", "cancelled"] as const;
export const LADDER_SIDE_VALUES = ["challenger", "defender"] as const;

const id = z.coerce.number<number>().int().positive().max(2147483647);

export const ladderPairParams = clubParams.extend({ id });
export const ladderChallengeParams = clubParams.extend({ id });
export const ladderPartnersQuery = z.object({ q: z.string().max(40).optional() });

export const ladderPersonSchema = z.object({
  /** Null when the person asking may not see the name (the polls rule), the account is deleted, or either has blocked the other. */
  name: z.string().nullable(),
  /** The person asking. */
  you: z.boolean(),
});

export const ladderPairSchema = z.object({
  id: z.number().int(),
  /** The pair's own name, if they gave one. */
  name: z.string().nullable(),
  /** 1 is the top; null for a pair that is not on the ladder. */
  position: z.number().int().nullable(),
  status: z.enum(LADDER_PAIR_STATUS_VALUES),
  players: z.array(ladderPersonSchema),
  /** Ladder points: the bonuses the pair has won in challenge matches. Not Wolf Points. */
  points: z.number().int(),
  wins: z.number().int(),
  losses: z.number().int(),
  /** The person asking is one of the two. */
  mine: z.boolean(),
  /** The person asking may challenge this pair now. */
  canChallenge: z.boolean(),
  /** On a holiday pause until this instant (everyone in the club sees it); null when not. Optional for older servers: absent means null. */
  pausedUntil: z.string().nullable().optional(),
  /** Nobody may challenge the pair before this instant (the grace days after a pause); null when not. Optional for older servers. */
  protectedUntil: z.string().nullable().optional(),
});

export const ladderChallengeSchema = z.object({
  id: z.number().int(),
  status: z.enum(LADDER_CHALLENGE_STATUS_VALUES),
  challenger: ladderPairSchema,
  defender: ladderPairSchema,
  issuedAt: z.string(),
  /** The challenged pair answers by now, or the challenge lapses. */
  respondBy: z.string(),
  /** Once accepted: the game must be played and its result validated by now, or the challenge expires. */
  playBy: z.string().nullable(),
  settledAt: z.string().nullable(),
  /** The open game to enter the result in (/open-matches/{id}); only for its four players and the club's admins. */
  openMatchId: z.number().int().nullable(),
  winner: z.enum(LADDER_SIDE_VALUES).nullable(),
  /** The challenge lapsed and counted as a forfeit win for the challenger. */
  forfeit: z.boolean(),
  /** The two pairs swapped places (a challenger's win, a forfeit, or a decline past the defender's free ones). */
  swapped: z.boolean(),
  /** Ladder points the winner earned. */
  bonus: z.number().int(),
  /** Which side the person asking is on, if either. */
  side: z.enum(LADDER_SIDE_VALUES).nullable(),
  /** They are on the challenged side and the challenge waits for their answer. */
  canAnswer: z.boolean(),
  /** They are on the challenging side and it is still unanswered (they can take it back). */
  canCancel: z.boolean(),
  /** They may answer, and declining now would give the challenger their place (they are past their free declines). Optional for older servers: absent means false. */
  declineCostsPlace: z.boolean().optional(),
});

/** The numbers the ladder runs on, so the app can say them without repeating them. */
export const ladderRulesSchema = z.object({
  maxReach: z.number().int(),
  respondDays: z.number().int(),
  playDays: z.number().int(),
  winBonus: z.number().int(),
  /** A pair climbs without playing (a forfeit, or a place a decline gave up) at most once in this many days. */
  forfeitCooldownDays: z.number().int(),
  declineCooldownDays: z.number().int(),
  /** Declines a pair may make in `declineWindowDays` at no cost; a further one gives the challenger its place. Optional for older servers. */
  freeDeclines: z.number().int().optional(),
  declineWindowDays: z.number().int().optional(),
  /** Days two pairs that played a challenge wait before challenging each other again. Optional for older servers. */
  rematchCooldownDays: z.number().int().optional(),
  /** A pause lasts at most this many days; at most `pausesPerYear` in a rolling 12 months; then `pauseGraceDays` nobody may challenge the pair. Optional for older servers. */
  pauseMaxDays: z.number().int().optional(),
  pausesPerYear: z.number().int().optional(),
  pauseGraceDays: z.number().int().optional(),
});

/** What the person's own active pair may do about a holiday pause. */
export const ladderPauseInfoSchema = z.object({
  maxDays: z.number().int(),
  /** Pauses the two players may still start in the rolling 12 months. */
  left: z.number().int(),
  /** When the next one may start if none is left; null otherwise. */
  nextAt: z.string().nullable(),
  /** Pending challenges that starting a pause would cancel (the person confirms first). */
  pending: z.number().int(),
  /** Null when a pause may start now; otherwise why not. */
  blocked: z.enum(["already_paused", "has_accepted", "limit"]).nullable(),
});

/** One line of a season's final table: where a pair finished and its ladder points. */
export const ladderSeasonLineSchema = z.object({
  position: z.number().int(),
  points: z.number().int(),
  name: z.string().nullable(),
  players: z.array(ladderPersonSchema),
  /** The person asking was in this pair. */
  mine: z.boolean(),
});

/** The final table of the season that ended last: read-only. */
export const ladderSeasonSchema = z.object({
  endedAt: z.string(),
  lines: z.array(ladderSeasonLineSchema),
});

export const ladderGetResponse = z.object({
  rules: ladderRulesSchema,
  /** The active pairs, position 1 first. */
  pairs: z.array(ladderPairSchema),
  /** The person's own pending or active pair. `proposedByMe`: they asked and wait for the partner. */
  me: z.object({ pair: ladderPairSchema, proposedByMe: z.boolean(), /** For an active pair: what it may do about a holiday pause. Optional for older servers. */ pause: ladderPauseInfoSchema.nullable().optional() }).nullable(),
  /** Challenges still going. */
  open: z.array(ladderChallengeSchema),
  /** The last challenges that ended, newest first. */
  recent: z.array(ladderChallengeSchema),
  /** The final table of the season that ended last (points went back to zero then; places are kept). Optional for older servers. */
  lastSeason: ladderSeasonSchema.nullable().optional(),
});

export const ladderPartnersResponse = z.object({
  partners: z.array(z.object({ id: z.number().int(), name: z.string() })),
});

export const ladderPairCreateRequest = z.object({
  partnerId: z.number().int().positive().max(2147483647),
  /** An optional name for the pair, 1 to 40 characters. */
  name: z.string().max(200).nullable().optional(),
});
/** Start a holiday pause: 1 to 21 days. `confirmCancel`: the person agreed that pending challenges their pair is in are cancelled (without it, and with one pending, the answer is 409 confirm_cancel). */
/** `days` 1 to 21 starts a pause; 0 ends the one that is going (back on the ladder at once). */
export const ladderPauseRequest = z.object({ days: z.number().int().min(0).max(21), confirmCancel: z.boolean().optional() });
export const ladderAnswerRequest = z.object({ accept: z.boolean() });
export const ladderChallengeCreateRequest = z.object({ defenderPairId: z.number().int().positive().max(2147483647) });

/** What a change answers with: the ladder as it stands now. */
export const ladderChangeResponse = ladderGetResponse;
