// Who sees a post. Pure: the caller looks the facts up, this decides.
// The feed's SQL (Task 4) must agree with it; by-id reads call it directly.
import type { PostState, SocialVisibility } from "./rules.ts";

export type CanSeePostInput = {
  viewerId: number;
  authorId: number;
  authorSuspended: boolean;
  /** The author's account is deleted (or being deleted). */
  authorDeleted: boolean;
  /** The author's setting now, not when they posted. */
  authorVisibility: SocialVisibility;
  postState: PostState;
  blockedEitherWay: boolean;
  /** The viewer follows the author. */
  follows: boolean;
  /** The viewer is in the club the post was made in, and Social is on there. */
  sharesPostClub: boolean;
  /** The viewer is banned from Social in the club the post was made in. */
  bannedInPostClub: boolean;
  /**
   * Who the author shared this post with (Community, migration 0038):
   * "club" (the default, every post before it) or "everyone". Left out: "club".
   */
  postVisibility?: SocialVisibility;
  /**
   * The author is still in the post's club and Social is still on there, so
   * that club's moderators still answer for it. A post shared with everyone
   * is seen across clubs only while this holds. Left out: true.
   */
  postClubLive?: boolean;
};

/**
 * The rules, first match wins:
 * 1. A removed post, or a post of a deleted account, is seen by nobody.
 * 2. The author sees their own post in any other state (`held`, `hidden`),
 *    whatever else is true of them. A suspended author has no access to
 *    Social at all; that is checked before this, not here.
 * 3. Everyone else sees only `visible` posts, never across a block, never
 *    from a suspended author.
 * 4. A viewer banned in the post's club sees none of that club's posts, not
 *    even through a follow or a post shared with everyone: the ban closes the
 *    club's space to them.
 * 5. People in the post's club see it.
 * 6. A post shared with `everyone` is seen by anyone with Community (that is
 *    checked before this), while its author is still in its club with Social
 *    on there.
 * 7. Otherwise (a `club` post, seen from outside its club): an `everyone`
 *    author is also seen by their followers. Anything that isn't `everyone`
 *    is read as `club`.
 */
export function canSeePost(input: CanSeePostInput): boolean {
  if (input.authorDeleted || input.postState === "removed") return false;
  if (input.viewerId === input.authorId) return true;
  if (input.postState !== "visible") return false;
  if (input.blockedEitherWay || input.authorSuspended) return false;
  if (input.bannedInPostClub) return false;
  if (input.sharesPostClub) return true;
  if (input.postVisibility === "everyone" && input.postClubLive !== false) return true;
  return input.authorVisibility === "everyone" && input.follows;
}
