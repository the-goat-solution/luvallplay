// Community's safety extras (build sheet item C7): reporting a tag of yours, and a moderator taking down someone
// else's post or comment through the review queue. The pure parts, tested (tests/social-safety.test.ts); the words'
// hook is useSafetyT in words.ts, and the sheet is ModRemoveSheet.tsx, its own chunk, fetched on the first "Take down".
import type { SocialSafetyKey } from "@luvallplay/i18n/social-safety";
import type { SocialMe } from "./logic.ts";

/**
 * Whether this person may offer "Take down as moderator" on content in this club: one of Luvallplay's moderators
 * anywhere, or an admin of the club whose review queue is open (social.me's `moderates`). The server decides again.
 */
export function canModerate(me: Pick<SocialMe, "moderates"> | undefined, clubSlug: string | undefined): boolean {
  const m = me?.moderates;
  if (!m) return false;
  return m.everywhere || (!!clubSlug && m.clubs.includes(clubSlug));
}

/** A tag of yours is reported by the post or comment it is in: never by the tag's own id. */
export function tagRef(where: { postId: number; commentId?: number }): string {
  return where.commentId === undefined ? `post:${where.postId}` : `comment:${where.commentId}`;
}

/** The words for a refused take-down. */
export function removeErrorKey(code: string | undefined): SocialSafetyKey {
  return code === "forbidden" ? "mod_remove_forbidden" : "mod_remove_failed";
}
