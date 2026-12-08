// Telling a person they were tagged (build sheet item C5; docs/NOTIFICATIONS.md).
//
// One notice per person per post or comment, ever: the tag's own row says it
// was sent (social_tags.notified_at), and the update that sets it is what lets
// one call, and only one, send. Looking again, a retry, or a post being shown
// again after a moderator's look never sends a second one. Nothing here is
// batched: a tag is its own notice (group "mention:..."), never one of the
// "kudos on post 7" groups that replace each other.
//
// The notice goes through notifyPlayer like every other (lib/notify-player.ts),
// kind "social" and type "mention", so the person's own choices rule it: the
// phone's push only while they have Community notices on (they are on until
// switched off), the Inbox message unless they turned messages off.
//
// Whether to tell is worked out for the RECEIVER, from the database, now:
// - the words are `visible`: a held post or comment (waiting for a moderator),
//   a hidden or removed one, or a comment on such a post, tells nobody. Tags
//   in held words are told when the words are shown (lib/photos-db.ts calls
//   tellAboutMentions after releasing a held post);
// - the person is not the writer, still has Social, has not been tagged out
//   (removed_at), and can SEE the words: the same rule as reading them
//   (loadVisiblePost, commentVisibleSql), which is also what puts a block either
//   way, a suspension, a club's ban and a deleted account out of it. A person
//   who couldn't read the post gets nothing and learns nothing;
// - one writer's notices are capped at MENTION_NOTICES_PER_DAY a day, so a
//   run of comments full of tags can't be used to flood people, and at
//   MENTION_NOTICES_PER_PERSON_PER_DAY to any one person, so one person can't be
//   buzzed again and again by the same writer (C7: tagging as harassment; the
//   person's own remedy, a block, still works at once). The tags stay; only the
//   notices stop.
//
// The notice says what the receiver could read: the writer's display name, and a
// short line of the words in which each tag is the name this receiver may see
// (@someone for anyone they may not). It opens the post.
//
// Best effort: nothing here throws, and a failure never fails the post or
// comment that was written.
import { plainWords, tagsIn } from "@luvallplay/core/social";
import { clubShortName } from "../club-brand";
import { notifyPlayer, type NotifyInput } from "../notify-player";
import type { Env } from "../juniors/switch-rule.ts";
import { socialAccess } from "./access.ts";
import { commentVisibleSql } from "./comments.ts";
import { loadVisiblePost, type Db } from "./posts.ts";
import { profileVisibleSql, socialClubsParam } from "./visible.ts";

/** What a tag's notice is about: a post, or a comment on a post (which is then also named). */
export type MentionEvent = { type: "mention"; postId: number; commentId?: number };

export type MentionDeps = {
  notify?: (playerId: number, input: NotifyInput) => Promise<unknown>;
  clubName?: () => string;
  env?: Env;
};

/** The notices one writer's tags may send in 24 hours. */
export const MENTION_NOTICES_PER_DAY = 50;
/** The notices one writer's tags may send to one person in 24 hours. */
export const MENTION_NOTICES_PER_PERSON_PER_DAY = 5;

const oneLine = (text: unknown, max: number): string => {
  const t = String(text ?? "").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

export type MentionNotice = { to: number; tagId: number; input: NotifyInput };

/**
 * The notices this event may send, one per person still to be told. The database is only read; claiming each tag and
 * sending is tellAboutMentions's.
 */
export async function mentionNotices(db: Db, event: MentionEvent, { env = process.env, clubName = clubShortName }: Pick<MentionDeps, "env" | "clubName"> = {}): Promise<MentionNotice[]> {
  const forComment = event.commentId !== undefined;
  const target = (
    await db.query(
      forComment
        ? `SELECT c.author_id, c.body, c.state, p.state AS post_state FROM social_comments c JOIN social_posts p ON p.id = c.post_id WHERE c.id = $1 AND p.id = $2`
        : `SELECT p.author_id, p.body, p.state, p.state AS post_state FROM social_posts p WHERE p.id = $2 AND $1::bigint IS NULL`,
      [forComment ? event.commentId : null, event.postId],
    )
  ).rows[0];
  // Held, hidden and removed words, and a comment on such a post, tell nobody.
  if (!target || target.state !== "visible" || target.post_state !== "visible") return [];
  const writerId = Number(target.author_id);
  const writer = (await db.query(`SELECT sp.display_name FROM social_profiles sp JOIN players pl ON pl.id = sp.player_id AND pl.deleted_at IS NULL WHERE sp.player_id = $1`, [writerId])).rows[0];
  if (!writer) return [];
  const sentToday = Number(
    (
      await db.query(
        `SELECT count(*)::int AS n FROM social_tags t
           LEFT JOIN social_posts p ON p.id = t.post_id LEFT JOIN social_comments c ON c.id = t.comment_id
          WHERE t.notified_at > now() - interval '24 hours' AND coalesce(p.author_id, c.author_id) = $1`,
        [writerId],
      )
    ).rows[0]?.n ?? 0,
  );
  let room = MENTION_NOTICES_PER_DAY - sentToday;
  if (room <= 0) return [];
  // Who this writer has already told, and how many times, in the same 24 hours (for the per-person cap below).
  const toldBefore = new Map<number, number>();
  for (const r of (
    await db.query(
      `SELECT t.tagged_id, count(*)::int AS n FROM social_tags t
         LEFT JOIN social_posts p ON p.id = t.post_id LEFT JOIN social_comments c ON c.id = t.comment_id
        WHERE t.notified_at > now() - interval '24 hours' AND coalesce(p.author_id, c.author_id) = $1
        GROUP BY t.tagged_id`,
      [writerId],
    )
  ).rows)
    toldBefore.set(Number(r.tagged_id), Number(r.n));

  const pending = (
    await db.query(
      forComment
        ? `SELECT id, tagged_id FROM social_tags WHERE comment_id = $1 AND removed_at IS NULL AND notified_at IS NULL ORDER BY id`
        : `SELECT id, tagged_id FROM social_tags WHERE post_id = $1 AND removed_at IS NULL AND notified_at IS NULL ORDER BY id`,
      [forComment ? event.commentId : event.postId],
    )
  ).rows;
  const actor = String(writer.display_name);
  const club = clubName();
  const words = String(target.body ?? "");
  const ids = tagsIn(words);
  const out: MentionNotice[] = [];
  for (const row of pending) {
    if (room <= 0) break;
    const to = Number(row.tagged_id);
    if (to === writerId) continue;
    if ((toldBefore.get(to) ?? 0) >= MENTION_NOTICES_PER_PERSON_PER_DAY) continue;
    if (!(await socialAccess(db, to, env)).ok) continue;
    // Could the person read these words? The post, and for a comment the comment too (blocks, bans, suspensions, deleted accounts).
    const post = await loadVisiblePost(db, to, event.postId, { env });
    if (!post || post.state !== "visible") continue;
    if (forComment) {
      const seen = await db.query(`SELECT 1 FROM social_comments c JOIN social_posts p ON p.id = c.post_id WHERE c.id = $2 AND ${commentVisibleSql("$1")} AND c.state = 'visible'`, [to, event.commentId]);
      if (!seen.rows[0]) continue;
    }
    // The names this receiver may see, for the line under the headline.
    const names = new Map<string, string>();
    if (ids.length > 0) {
      const { rows } = await db.query(
        `SELECT sp.public_id, sp.display_name FROM social_profiles sp JOIN players pl ON pl.id = sp.player_id AND pl.deleted_at IS NULL
          WHERE sp.public_id = ANY($2::text[]) AND ${profileVisibleSql("$1", "$3")}`,
        [to, ids, socialClubsParam(env)],
      );
      for (const r of rows) names.set(String(r.public_id), String(r.display_name));
    }
    const line = oneLine(plainWords(words, names, "someone"), 140);
    out.push({
      to,
      tagId: Number(row.id),
      input: {
        kind: "social",
        type: "mention",
        clubName: club,
        title: `${actor} tagged you in a ${forComment ? "comment" : "post"}`,
        body: line || "Tap to see it",
        preview: oneLine(line, 100),
        actor,
        path: `/community/posts/${event.postId}`,
        // One notice per tag: its own group, never shared with kudos or comments, so nothing replaces it.
        group: forComment ? `mention:comment:${event.commentId}` : `mention:post:${event.postId}`,
      },
    });
    room--;
  }
  return out;
}

/**
 * Works out and sends the notices for one event. Each tag is claimed first (notified_at, only if still empty and the tag
 * still stands), and only the call that claimed it sends, so a retry or a second look sends nothing. Never throws. True
 * when at least one notice was sent.
 */
export async function tellAboutMentions(db: Db, event: MentionEvent, deps: MentionDeps = {}): Promise<boolean> {
  try {
    const notices = await mentionNotices(db, event, deps);
    let sent = false;
    for (const n of notices) {
      const claimed = await db.query(`UPDATE social_tags SET notified_at = now() WHERE id = $1 AND notified_at IS NULL AND removed_at IS NULL RETURNING id`, [n.tagId]);
      if (!claimed.rows[0]) continue;
      await (deps.notify ?? notifyPlayer)(n.to, n.input);
      sent = true;
    }
    return sent;
  } catch (err) {
    // The kind of failure only: a database message can carry a row's values.
    console.error("[social] tag notice failed:", (err as { code?: string } | null)?.code ?? (err instanceof Error ? err.name : "unknown error"));
    return false;
  }
}
