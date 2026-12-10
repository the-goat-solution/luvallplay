// Reports: the reasons a person can pick, which are serious, and how soon a
// moderator must act. Pure: no I/O.

export const REPORT_REASONS = ["spam", "harassment", "hate", "sexual", "violence", "self_harm", "child_safety", "scam", "prohibited_item", "other"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export type ReportSeverity = "normal" | "serious";

/**
 * A club's own content, reported from the club's screens outside Social
 * (store launch U7, Apple 1.2): an Arena challenge's note, an Arena pair's
 * name, a player's photo, a Gallery photo. Each is in one club.
 */
export const CLUB_TARGET_TYPES = ["arena_note", "pair_name", "avatar", "gallery_photo"] as const;
export type ClubTargetType = (typeof CLUB_TARGET_TYPES)[number];

/**
 * Community's newer targets (build sheet item C7, migration 0055):
 * - `tag`: a tag of a person in a post or a comment, reported by the person
 *   tagged; about the person who wrote the words. Taken down, it is taken off.
 * - `club_cover`: a club's cover picture (C3), reported by anyone who sees it;
 *   always Luvallplay's moderators' to decide (the club's own admins set it).
 */
export const COMMUNITY_TARGET_TYPES = ["tag", "club_cover"] as const;

/**
 * What a report can be about. `listing`, `question` and `answer` are the
 * Marketplace's; an `answer` is named by its question's id, and its author
 * is the seller who wrote it (migration 0033). Then CLUB_TARGET_TYPES and
 * COMMUNITY_TARGET_TYPES. `trade_rating` is a rating one member gave another
 * after a sale (migration 0069): about the member who wrote it.
 */
export const TARGET_TYPES = ["profile", "post", "comment", "listing", "question", "answer", ...CLUB_TARGET_TYPES, ...COMMUNITY_TARGET_TYPES, "trade_rating"] as const;
export type TargetType = (typeof TARGET_TYPES)[number];

export function isClubTargetType(value: unknown): value is ClubTargetType {
  return typeof value === "string" && (CLUB_TARGET_TYPES as readonly string[]).includes(value);
}

/**
 * A target the review queue reads and takes down in place, through the
 * database's moderation_club_target and moderation_take_down (0029, 0055):
 * a club's own content, and a club's cover. Nothing to restore afterwards,
 * and no club switch-off for its author.
 */
export function isTakenDownInPlace(value: unknown): value is ClubTargetType | "club_cover" {
  return isClubTargetType(value) || value === "club_cover";
}

/** Serious reports go to the platform queue and are due sooner. */
const SERIOUS: readonly ReportReason[] = ["child_safety", "sexual", "self_harm", "violence", "hate"];

const HOUR = 60 * 60 * 1000;
/** Hours a moderator has. 24 is Apple 1.2's limit; serious ones get half. */
export const REPORT_DUE_HOURS = { serious: 12, normal: 24 } as const satisfies Record<ReportSeverity, number>;

export function isReportReason(value: unknown): value is ReportReason {
  return typeof value === "string" && (REPORT_REASONS as readonly string[]).includes(value);
}

export function severityOf(reason: ReportReason): ReportSeverity {
  return SERIOUS.includes(reason) ? "serious" : "normal";
}

/**
 * Reports on a listing that go first in their queue, due in 12 hours like a
 * serious one (Marketplace plan, Task 6): a prohibited item or a scam is
 * money or safety at stake today. Their severity stays `normal` (so a
 * player's listing stays in its club's queue); only the deadline and the
 * order change. A report never hides a listing by itself.
 */
export const URGENT_LISTING_REASONS: readonly ReportReason[] = ["prohibited_item", "scam"];

/** Whether a report about this kind of target, for this reason, goes first with the shorter deadline. */
export function isUrgentReport(targetType: TargetType, reason: ReportReason): boolean {
  return targetType === "listing" && URGENT_LISTING_REASONS.includes(reason);
}

/** How many hours a report has: a serious one, or an urgent one on a listing, 12; any other 24. */
export function reportDueHours(targetType: TargetType, reason: ReportReason): number {
  return severityOf(reason) === "serious" || isUrgentReport(targetType, reason) ? REPORT_DUE_HOURS.serious : REPORT_DUE_HOURS.normal;
}

/** When a report filed at `createdAt` must have been handled. */
export function dueBy(createdAt: Date, severity: ReportSeverity): Date {
  return new Date(createdAt.getTime() + REPORT_DUE_HOURS[severity] * HOUR);
}
