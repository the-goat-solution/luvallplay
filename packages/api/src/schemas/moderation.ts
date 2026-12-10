// Reporting and blocking (Social plan, Task 5), shared by Social and the
// Marketplace. They answer 404 module_off to someone who has neither.
// Nothing here says whether something the person can't see exists: a hidden
// target answers exactly as an id nobody has (404 not_found).
import { z } from "zod";
import { socialPublicId } from "./social.ts";
import { clubParams } from "./clubs.ts";

/**
 * What can be reported. A profile by its public id; a post or comment by its number. A tag (C7) by the post or the
 * comment it is in, as "post:<id>" or "comment:<id>": only the person tagged can report their tag. A club's cover
 * (C7) by the club's slug.
 */
export const reportTargetType = z.enum(["profile", "post", "comment", "listing", "question", "answer", "tag", "club_cover", "trade_rating"]);
/**
 * A report. Refusals: 400 invalid_reason, details_too_long; 404 not_found.
 * A repeat of the person's own open report is accepted the same way.
 */
export const reportRequest = z.object({
  targetType: reportTargetType,
  targetId: z.union([z.string().max(64), z.number().int()]),
  /** spam, harassment, hate, sexual, violence, self_harm, child_safety, scam, prohibited_item, other. */
  reason: z.string().max(40),
  /** At most 1,000 characters; kept sealed, for moderators only. */
  details: z.string().max(5000).nullable().optional(),
});

/**
 * A club's admin or a Luvallplay moderator takes down someone else's post or comment from the app (C7). It is a
 * report of theirs, acted on at once in the review queue (hidden, undone there). Refusals: 400 invalid_reason,
 * details_too_long; 403 forbidden (not theirs to moderate); 404 not_found; 409 invalid (already out of sight).
 */
export const moderationRemoveRequest = z.object({
  targetType: z.enum(["post", "comment"]),
  targetId: z.number().int().positive(),
  /** As a report's: spam, harassment, hate, sexual, violence, self_harm, child_safety, scam, other. */
  reason: z.string().max(40),
  /** At most 1,000 characters; kept sealed, for moderators only. */
  details: z.string().max(5000).nullable().optional(),
});

export const blockedPerson = z.object({ publicId: z.string(), displayName: z.string(), blockedAt: z.string() });
export const blocksResponse = z.object({ blocked: z.array(blockedPerson) });
export const blockParams = z.object({ id: socialPublicId });

// ── A club's own content, outside Social (store launch U7, Apple 1.2) ────────
// Every member of the club can report and block here, with or without
// Social. Nothing says whether something the person can't see exists: 404
// not_found, as for an id nobody has.

/** An Arena challenge's note, an Arena pair's name, a player's photo, a Gallery photo: core's CLUB_TARGET_TYPES. */
export const clubReportTargetType = z.enum(["arena_note", "pair_name", "avatar", "gallery_photo"]);
/**
 * A report about a club's own content, each by its number: the challenge's,
 * the pair's, the player's (their photo), the Gallery photo's. Refusals as
 * moderation.report's: 400 invalid_reason, details_too_long; 404 not_found.
 */
export const clubReportRequest = z.object({
  targetType: clubReportTargetType,
  targetId: z.number().int().positive().max(2147483647),
  /** spam, harassment, hate, sexual, violence, self_harm, child_safety, scam, other. */
  reason: z.string().max(40),
  /** At most 1,000 characters; kept sealed, for moderators only. */
  details: z.string().max(5000).nullable().optional(),
});
/** Someone this person blocked in the club: their notes, pair name and photo are hidden from them there. */
/** `name` is null for someone the person no longer sees in the club (hidden from the board, or gone): the app says "a player". */
export const clubBlockedPlayer = z.object({ playerId: z.number().int(), name: z.string().nullable(), blockedAt: z.string() });
export const clubBlocksResponse = z.object({ blocked: z.array(clubBlockedPlayer) });
export const clubBlockParams = clubParams.extend({ id: z.coerce.number<number>().int().positive().max(2147483647) });
