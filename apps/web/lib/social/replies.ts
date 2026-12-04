// Telling people about a reply to a comment (build sheet item C6; docs/NOTIFICATIONS.md).
//
// A reply is a comment with a parent (social_comments.parent_id, one level: a reply to a reply hangs under the same
// top-level comment). Who is told, at most once each, when the reply is shown:
// - the author of the comment that was answered (reply_to_id): "Linh replied to your comment";
// - the post's author, if they are someone else: "Linh replied to a comment on your post". (A comment that is not a
//   reply keeps its own notice, lib/social/notify.ts, and a reply sends this one INSTEAD of it, never both.)
// One person is one notice: the author of the comment answered who is also the post's author gets "replied to your
// comment" only; a person the reply TAGS gets the tag's notice (lib/social/mentions.ts) and nothing from here.
//
// Once: social_comments.reply_notified_at is claimed by one UPDATE ... WHERE reply_notified_at IS NULL, and only the
// call that claimed it sends, so a retry, an edit (which never calls this), or a second look sends nothing. A reply
// that is held (waiting for a moderator) or hidden, or on a post that is, claims nothing and tells nobody; when it is
// shown (a moderator restoring it, lib/moderation/queue.ts -> mentions-after.ts) the claim is made then.
//
// Whether to tell is worked out for the RECEIVER, from the database, now: not the writer, still has Social, and can
// SEE the reply and its post (the same rule as reading them: blocks either way, suspensions, a club's ban, a deleted
// account). The notice goes through notifyPlayer, kind "social": the person's own Community switch rules the push,
// and the Inbox keeps it unless they turned messages off.
//
// Best effort: nothing here throws, and a failure never fails the reply that was written.
import { plainWords } from "@luvallplay/core/social";
import { clubShortName } from "../club-brand";
import { notifyPlayer, type NotifyInput } from "../notify-player";
import type { Env } from "../juniors/switch-rule.ts";
import { socialAccess } from "./access.ts";
import { commentVisibleSql } from "./comments.ts";
import { loadVisiblePost, type Db } from "./posts.ts";

/** What a reply's notice is about: the reply (a comment with a parent) on a post. */
export type ReplyEvent = { type: "reply"; commentId: number; postId: number };

export type ReplyDeps = {
  notify?: (playerId: number, input: NotifyInput) => Promise<unknown>;
  clubName?: () => string;
  env?: Env;
};

const oneLine = (text: unknown, max: number): string => {
  const t = String(text ?? "").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

export type ReplyNotice = { to: number; input: NotifyInput };

/** The notices this reply may send. The database is only read; claiming and sending is tellAboutReply's. */
export async function replyNotices(db: Db, event: ReplyEvent, { env = process.env, clubName = clubShortName }: Pick<ReplyDeps, "env" | "clubName"> = {}): Promise<ReplyNotice[]> {
  const row = (
    await db.query(
      `SELECT c.author_id, c.body, c.state, c.parent_id, c.reply_to_id, p.author_id AS post_author, p.state AS post_state,
              (SELECT x.author_id FROM social_comments x WHERE x.id = coalesce(c.reply_to_id, c.parent_id)) AS answered_author
       FROM social_comments c JOIN social_posts p ON p.id = c.post_id
       WHERE c.id = $1 AND p.id = $2 AND c.parent_id IS NOT NULL`,
      [event.commentId, event.postId],
    )
  ).rows[0];
  if (!row || row.state !== "visible" || row.post_state !== "visible") return [];
  const writerId = Number(row.author_id);
  const writer = (await db.query(`SELECT sp.display_name FROM social_profiles sp JOIN players pl ON pl.id = sp.player_id AND pl.deleted_at IS NULL WHERE sp.player_id = $1`, [writerId])).rows[0];
  if (!writer) return [];
  const actor = String(writer.display_name);
  const club = clubName();
  const line = oneLine(plainWords(String(row.body), new Map(), "someone"), 140);
  const answered = row.answered_author === null ? null : Number(row.answered_author);
  const postAuthor = Number(row.post_author);

  const wanted: { to: number; title: string }[] = [];
  if (answered !== null) wanted.push({ to: answered, title: `${actor} replied to your comment` });
  if (!wanted.some((w) => w.to === postAuthor)) wanted.push({ to: postAuthor, title: `${actor} replied to a comment on your post` });

  const out: ReplyNotice[] = [];
  for (const w of wanted) {
    if (w.to === writerId) continue;
    if (!(await socialAccess(db, w.to, env)).ok) continue;
    const post = await loadVisiblePost(db, w.to, event.postId, { env });
    if (!post || post.state !== "visible") continue;
    // Could the person read the reply? A tag in it already tells them (one notice for one person), so a tagged person is skipped here.
    const seen = await db.query(
      `SELECT 1 FROM social_comments c JOIN social_posts p ON p.id = c.post_id
        WHERE c.id = $2 AND c.state = 'visible' AND ${commentVisibleSql("$1")}
          AND NOT EXISTS (SELECT 1 FROM social_tags tg WHERE tg.comment_id = c.id AND tg.tagged_id = $1 AND tg.removed_at IS NULL)`,
      [w.to, event.commentId],
    );
    if (!seen.rows[0]) continue;
    out.push({
      to: w.to,
      input: {
        kind: "social",
        type: "reply",
        clubName: club,
        title: w.title,
        body: line || "Tap to see it",
        preview: oneLine(line, 100),
        actor,
        path: `/community/posts/${event.postId}`,
        // One notice per reply: its own group, never shared with kudos or other comments, so nothing replaces it.
        group: `reply:comment:${event.commentId}`,
      },
    });
  }
  return out;
}

/**
 * Works out and sends the notices for one reply. The reply is claimed first (reply_notified_at, only while it is empty,
 * the reply is shown and its post is), and only the call that claimed it sends. Never throws. True when at least one
 * notice was sent.
 */
export async function tellAboutReply(db: Db, event: ReplyEvent, deps: ReplyDeps = {}): Promise<boolean> {
  try {
    const claimed = await db.query(
      `UPDATE social_comments c SET reply_notified_at = now()
        WHERE c.id = $1 AND c.post_id = $2 AND c.parent_id IS NOT NULL AND c.reply_notified_at IS NULL AND c.state = 'visible'
          AND EXISTS (SELECT 1 FROM social_posts p WHERE p.id = c.post_id AND p.state = 'visible')
        RETURNING c.id`,
      [event.commentId, event.postId],
    );
    if (!claimed.rows[0]) return false;
    const notices = await replyNotices(db, event, deps);
    for (const n of notices) await (deps.notify ?? notifyPlayer)(n.to, n.input);
    return notices.length > 0;
  } catch (err) {
    // The kind of failure only: a database message can carry a row's values.
    console.error("[social] reply notice failed:", (err as { code?: string } | null)?.code ?? (err instanceof Error ? err.name : "unknown error"));
    return false;
  }
}
