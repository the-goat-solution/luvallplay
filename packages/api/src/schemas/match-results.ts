// Recorded game results (build sheet item 1.5, module `polls`). The rules are
// packages/core/src/match-results.ts; these are only the shapes on the wire.
import { z } from "zod";
import { clubParams } from "./clubs.ts";

export const RESULT_STATUS_VALUES = ["entered", "validated", "disputed", "void"] as const;
export const RESULT_VALIDATED_BY_VALUES = ["rules", "confirmed", "admin"] as const;
export const RESULT_OUTCOME_VALUES = ["validate", "void"] as const;

/** A result of a game (the open match's page), by its own id. */
export const resultParams = clubParams.extend({ id: z.coerce.number<number>().int().positive().max(2147483647) });

export const resultRulesSchema = z.object({
  /** Points a game is played to. */
  target: z.number().int(),
  /** How many clear points win it after the target. */
  winBy: z.number().int(),
  /** The score that wins outright however close, or null when play goes on until someone leads by `winBy`. */
  cap: z.number().int().nullable(),
  /** Games in the match: 1, 3 or 5. */
  bestOf: z.number().int(),
});

export const resultPersonSchema = z.object({
  /** Null when the person asking may not see the name, or the account is deleted. */
  name: z.string().nullable(),
  you: z.boolean(),
});

/** One game's score as typed: side a first (the side of whoever entered the result). */
export const gameScoreSchema = z.tuple([z.number().int(), z.number().int()]);

export const matchResultSchema = z.object({
  id: z.number().int(),
  openMatchId: z.number().int(),
  /** entered: waiting for the other side. validated: counts. disputed: an admin settles it. void: withdrawn or voided. */
  status: z.enum(RESULT_STATUS_VALUES),
  /** Whether the club asked for the other side's word when this was entered. */
  confirmationRequired: z.boolean(),
  /** How it became validated (the rules alone, the other side, an admin); null while it isn't. */
  validatedBy: z.enum(RESULT_VALIDATED_BY_VALUES).nullable(),
  sport: z.string(),
  discipline: z.enum(["singles", "doubles"]),
  rules: resultRulesSchema,
  games: z.array(gameScoreSchema),
  gamesA: z.number().int(),
  gamesB: z.number().int(),
  winner: z.enum(["a", "b"]),
  /** The club's local date of the game (YYYY-MM-DD). */
  playedOn: z.string(),
  enteredAt: z.string(),
  /** The side of whoever entered it. */
  sideA: z.array(resultPersonSchema),
  sideB: z.array(resultPersonSchema),
  /** The side the person asking played on; null for an admin who didn't play. */
  yourSide: z.enum(["a", "b"]).nullable(),
  /** The other side has said it is right. */
  confirmed: z.boolean(),
  /** The note the person who disputed it left, for the players and admins. */
  disputeNote: z.string().nullable(),
  canConfirm: z.boolean(),
  canDispute: z.boolean(),
  canWithdraw: z.boolean(),
  /** An admin could settle it now (validate as typed, or void it). */
  canResolve: z.boolean(),
});

/** What a person who played may type: who they could partner and which rules the club allows. */
export const resultEntrySchema = z.object({
  sport: z.string(),
  discipline: z.enum(["singles", "doubles"]),
  /** Whether a result needs the other side's word before it counts. */
  confirmationRequired: z.boolean(),
  /** The other players in the game: pick the partner in doubles. */
  players: z.array(z.object({ id: z.number().int(), name: z.string().nullable() })),
  /** The club's own rules, which a person gets when they pick nothing. */
  defaults: resultRulesSchema,
  choices: z.object({
    targets: z.array(z.object({ target: z.number().int(), winBy: z.number().int(), cap: z.number().int().nullable() })),
    bestOf: z.array(z.number().int()),
  }),
});

export const resultForMatchResponse = z.object({
  /** The game's result, if one has been recorded (and the person asking may see it). */
  result: matchResultSchema.nullable(),
  /** Present when the person asking can enter one now. */
  entry: resultEntrySchema.nullable(),
  /** Why they can't, when they can't and there is no result: not_started, not_in_game, players_invalid, no_rules, cancelled. */
  blocked: z.string().nullable(),
});

export const matchResultResponse = z.object({ result: matchResultSchema });

export const resultCreateRequest = z
  .object({
    /** Doubles only: who the person played with (an id from `entry.players`). */
    partnerId: z.number().int().positive().nullable().optional(),
    /** One [yours, theirs] pair per game, in the order played; the server checks every score again. */
    games: z.array(z.tuple([z.number(), z.number()])).min(1).max(5),
    /** Points a game is played to, if not the club's own (one of `entry.choices.targets`). */
    target: z.number().int().nullable().optional(),
    /** Games in the match, if not the club's own (one of `entry.choices.bestOf`). */
    bestOf: z.number().int().nullable().optional(),
  })
  .strict();

export const resultDisputeRequest = z.object({ note: z.string().max(1000).nullable().optional() }).strict();

export const resultResolveRequest = z.object({ outcome: z.enum(RESULT_OUTCOME_VALUES) }).strict();
