// Reporting a tag (build sheet item C7): the person tagged tells the moderators that the tag itself is abuse (being
// tagged to be harassed, to be named in words about them, again and again). It goes to the existing review queues
// (lib/moderation/reports.ts, queue.ts), as any other report: no queue of its own.
//
// Rules of this file:
// - Only the person TAGGED can report a tag: the tag row must name the reporter (social_tags.tagged_id). Anyone else
//   who finds the words wrong reports the post or the comment itself. There is no tag id in what a person sends: they
//   name the post or the comment ("post:<id>", "comment:<id>"), and their own tag on it is found here, so a tag id
//   can't be guessed or walked.
// - The words must still be there for the reporter, read through the same gate as reporting the post or the comment
//   (loadVisiblePost and commentVisibleSql with `report`): a block between the two made AFTER the words doesn't hide
//   them (a harasser who blocks first can still be reported), and the reporter's own suspension doesn't either.
//   Everything else that hides the words (held, hidden, removed, a club's ban, a deleted account) does. A tag the
//   person already took off can still be reported: taking it off is not forgiving it.
// - Any other case answers null, the same as an id nobody has (`not_found` to the person).
// - The report is about the WRITER of the words (who placed the tag), in the post's club: the routing is the
//   reports' own (a serious reason, or a writer who is an owner or admin of the club, goes to the platform's queue).
//   The evidence copy (child_safety only) is the words as they are now, and which of the two they are.
import { registerReportTarget } from "../moderation/reports.ts";
import { commentVisibleSql } from "./comments.ts";
import { isRowId, loadVisiblePost } from "./posts.ts";

/** What a person sends to name their own tag: "post:<id>" or "comment:<id>". */
const TAG_REF = /^(post|comment):([1-9][0-9]{0,15})$/;

/** The post or the comment a reported tag is in, from what the person sent; null for anything else. */
export function parseTagRef(value: unknown): { kind: "post" | "comment"; id: number } | null {
  if (typeof value !== "string") return null;
  const m = TAG_REF.exec(value);
  if (!m) return null;
  const id = Number(m[2]);
  return isRowId(id) ? { kind: m[1] as "post" | "comment", id } : null;
}

registerReportTarget("tag", async (db, reporterId, sent) => {
  const ref = parseTagRef(sent);
  if (!ref) return null;
  if (ref.kind === "post") {
    const row = (
      await db.query(`SELECT t.id, p.author_id FROM social_tags t JOIN social_posts p ON p.id = t.post_id WHERE t.post_id = $1 AND t.tagged_id = $2`, [ref.id, reporterId])
    ).rows[0];
    if (!row) return null;
    const post = await loadVisiblePost(db, reporterId, ref.id, { report: { about: Number(row.author_id) } });
    if (!post || post.state !== "visible") return null;
    return { targetId: Number(row.id), authorId: post.authorId, clubId: post.clubId, content: { in: "post", body: post.body } };
  }
  const row = (
    await db.query(
      `SELECT t.id, c.post_id, c.author_id FROM social_tags t JOIN social_comments c ON c.id = t.comment_id WHERE t.comment_id = $1 AND t.tagged_id = $2`,
      [ref.id, reporterId],
    )
  ).rows[0];
  if (!row) return null;
  const post = await loadVisiblePost(db, reporterId, Number(row.post_id), { report: { about: Number(row.author_id) } });
  if (!post) return null;
  const words = (
    await db.query(
      `SELECT c.author_id, c.body FROM social_comments c JOIN social_posts p ON p.id = c.post_id WHERE c.id = $2 AND c.state = 'visible' AND ${commentVisibleSql("$1", { report: true })}`,
      [reporterId, ref.id],
    )
  ).rows[0];
  if (!words) return null;
  return { targetId: Number(row.id), authorId: Number(words.author_id), clubId: post.clubId, content: { in: "comment", body: String(words.body) } };
});
