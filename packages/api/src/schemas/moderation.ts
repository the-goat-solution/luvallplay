// Reporting and blocking (Social plan, Task 5), shared by Social and the
// Marketplace. They answer 404 module_off to someone who has neither.
// Nothing here says whether something the person can't see exists: a hidden
// target answers exactly as an id nobody has (404 not_found).
import { z } from "zod";
import { socialPublicId } from "./social.ts";

/** What can be reported. A profile by its public id; a post or comment by its number. */
export const reportTargetType = z.enum(["profile", "post", "comment", "listing", "question", "answer"]);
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

export const blockedPerson = z.object({ publicId: z.string(), displayName: z.string(), blockedAt: z.string() });
export const blocksResponse = z.object({ blocked: z.array(blockedPerson) });
export const blockParams = z.object({ id: socialPublicId });
