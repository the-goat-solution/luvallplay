// Reply threads and editing in place (build sheet item C6): the pure parts, so they are tested without a screen.
//
// The server sends a post's comments oldest first, each reply with `parentId` (the top-level comment it hangs under,
// never a reply: the depth is one) and `replyToId` (the comment it answers). Here they are grouped:
// - each top-level comment with its replies, in the order they were written;
// - a reply whose top-level comment isn't in the list (deleted, held, hidden, or by someone this person blocked) is
//   grouped under a gap ("This comment was removed.") so the thread keeps its shape. The gap carries no words and no
//   name: there is nothing of the comment to show.
import { tagParts, type Picked } from "@luvallplay/core/social";
import type { Comment, Tag } from "./logic.ts";

export type Thread = {
  /** The id of the top-level comment (or of the missing one). */
  id: number;
  /** The top-level comment, or null when it isn't in the list. */
  top: Comment | null;
  replies: Comment[];
};

/** The comments as threads. A reply never starts a thread of its own unless its parent is missing; nothing is dropped. */
export function threadsOf(comments: readonly Comment[]): Thread[] {
  const out: Thread[] = [];
  const byId = new Map<number, Thread>();
  const present = new Set(comments.filter((c) => c.parentId === undefined).map((c) => c.id));
  for (const c of comments) {
    if (c.parentId === undefined) {
      const thread: Thread = { id: c.id, top: c, replies: [] };
      byId.set(c.id, thread);
      out.push(thread);
      continue;
    }
    let thread = byId.get(c.parentId);
    if (!thread) {
      thread = { id: c.parentId, top: present.has(c.parentId) ? (comments.find((x) => x.id === c.parentId) ?? null) : null, replies: [] };
      byId.set(c.parentId, thread);
      out.push(thread);
    }
    thread.replies.push(c);
  }
  return out;
}

/** The name of the person a reply answers, if that comment is in the list; null when it is gone (the screen says "a comment"). */
export function repliedTo(c: Comment, comments: readonly Comment[]): string | null {
  if (c.replyToId === undefined) return null;
  return comments.find((x) => x.id === c.replyToId)?.author.displayName ?? null;
}

/**
 * The words as the edit box holds them: each tag token is "@Name" and the person is picked (so sending makes the token
 * again), as it was when the words were written. A tag this person can no longer see, or a second copy of one, is plain
 * "@someone" / "@Name": it stays words, never a tag the server would refuse.
 */
export function fromTokens(body: string, tags: readonly Tag[] | undefined, someone: string): { text: string; picks: Picked[] } {
  const picks: Picked[] = [];
  let text = "";
  for (const part of tagParts(body)) {
    if (part.type === "text") {
      text += part.text;
      continue;
    }
    const tag = tags?.find((g) => g.publicId === part.publicId);
    if (!tag) text += `@${someone}`;
    else {
      text += `@${tag.displayName}`;
      if (!picks.some((p) => p.publicId === tag.publicId)) picks.push({ publicId: tag.publicId, displayName: tag.displayName });
    }
  }
  return { text, picks };
}
