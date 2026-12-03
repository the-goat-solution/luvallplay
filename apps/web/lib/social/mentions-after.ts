// Tells the people tagged in a post or comment that was out of sight and is now shown (an admin approving its photo, lib/photos-db.ts; a moderator restoring it, lib/moderation/queue.ts).
// After the answer is sent, never failing it, and not from a preview's or a test's database: the same as
// tellLater in lib/social/app-social.ts.
import { after } from "next/server";
import { sql } from "../database";
import { tellAboutMentions } from "./mentions.ts";

export function tellMentionsAfter(postId: number, commentId?: number): void {
  if (!process.env.POSTGRES_URL) return;
  const work = () => tellAboutMentions(sql, { type: "mention", postId, ...(commentId === undefined ? {} : { commentId }) }).then(() => undefined);
  try {
    after(work);
  } catch {
    // outside a request
    void work();
  }
}
