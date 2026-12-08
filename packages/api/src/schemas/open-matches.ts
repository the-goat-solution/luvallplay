// Open matches (build sheet item 1.6, module `polls`). The rules are
// packages/core/src/open-matches.ts; these are only the shapes on the wire.
import { z } from "zod";
import { clubParams } from "./clubs.ts";

export const OPEN_MATCH_STATE_VALUES = ["open", "full", "started", "cancelled"] as const;
export const OPEN_MATCH_LEVEL_VALUES = ["beginner", "improver", "intermediate", "advanced", "competitive"] as const;
export const OPEN_MATCH_DISCIPLINE_VALUES = ["singles", "doubles", "mixed"] as const;

export const openMatchParams = clubParams.extend({ id: z.coerce.number<number>().int().positive().max(2147483647) });

/** One person in a game, as the person asking may see them. */
export const openMatchPersonSchema = z.object({
  /** Null when the person asking may not see the name (the polls rule), or the account is deleted. */
  name: z.string().nullable(),
  /** The person asking. */
  you: z.boolean(),
  /** The one who posted the game. */
  poster: z.boolean(),
});

export const openMatchSchema = z.object({
  id: z.number().int(),
  startsAt: z.string(),
  /** How many players the game takes in all, the poster included. */
  slots: z.number().int(),
  /** How many are in it now. */
  filled: z.number().int(),
  freeSlots: z.number().int(),
  /** open: a free slot and not begun; full: no free slot; started: its time has come; cancelled: its poster cancelled it. */
  state: z.enum(OPEN_MATCH_STATE_VALUES),
  place: z.string().nullable(),
  note: z.string().nullable(),
  level: z.enum(OPEN_MATCH_LEVEL_VALUES).nullable(),
  discipline: z.enum(OPEN_MATCH_DISCIPLINE_VALUES).nullable(),
  createdAt: z.string(),
  /** The poster's name, as the person asking may see it. */
  poster: z.string().nullable(),
  /** The poster's account, for blocking them; null on the asker's own game. Absent from a server that predates it. */
  posterId: z.number().int().nullable().optional(),
  /** The poster first, then in the order they joined. */
  people: z.array(openMatchPersonSchema),
  /** The person asking posted it. */
  mine: z.boolean(),
  /** The person asking is in it. */
  joined: z.boolean(),
  canJoin: z.boolean(),
  canLeave: z.boolean(),
  canCancel: z.boolean(),
});

export const openMatchesResponse = z.object({
  /** The club's games still to be played and not cancelled, soonest first. */
  matches: z.array(openMatchSchema),
});

export const openMatchResponse = z.object({ match: openMatchSchema });

const when = z.string().trim().min(1).max(40);
export const openMatchCreateRequest = z
  .object({
    startsAt: when,
    /** How many players the game takes in all, yourself included (2 to 8). */
    slots: z.number().int().min(2).max(8),
    place: z.string().max(400).nullable().optional(),
    note: z.string().max(1000).nullable().optional(),
    level: z.enum(OPEN_MATCH_LEVEL_VALUES).nullable().optional(),
    discipline: z.enum(OPEN_MATCH_DISCIPLINE_VALUES).nullable().optional(),
  })
  .strict();
