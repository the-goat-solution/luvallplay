// Telling people about what happens to them in Community: a comment on their
// post, kudos (or another reaction, C8a) on it, a new follower (Social plan; docs/NOTIFICATIONS.md).
//
// Every notice goes through notifyPlayer (lib/notify-player.ts), so the person's
// own choices rule: push only for the "social" kind they left on, a message in
// the Inbox's Notifications conversation unless they turned that off (never for
// kudos: too chatty), and never to a phone outside production.
//
// What makes a notice safe to send, checked here again for the person who would
// RECEIVE it (the writer was already allowed to act):
// - it is not about themselves;
// - they still have Social, and the one who acted is not suspended, deleted,
//   blocked by them (or the other way round) or banned from the post's club:
//   the same conditions that decide whether they would SEE the comment, the
//   kudos or the follower (commentVisibleSql, kudosCountedSql, notBlockedSql).
// A held comment (waiting for a moderator) tells nobody: only its author sees it.
//
// Best effort: it never throws, and a failure here never fails the action.
import { notifyPlayer, type NotifyInput } from "../notify-player";
import { clubShortName } from "../club-brand";
import { notBlockedSql } from "../moderation/blocks.ts";
import { notSuspendedSql } from "../moderation/suspensions.ts";
import type { Env } from "../juniors/switch-rule.ts";
import { socialAccess } from "./access.ts";
import { plainWords } from "@luvallplay/core/social";
import { commentVisibleSql, kudosCountedSql } from "./comments.ts";
import { tellAboutMentions, type MentionEvent } from "./mentions.ts";
import { tellAboutReply, type ReplyEvent } from "./replies.ts";

export type Db = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> };

export type SocialEvent =
  | { type: "comment"; commentId: number; postId: number; postAuthorId: number; actorId: number; actorName: string }
  | { type: "kudos"; postId: number; postAuthorId: number; actorId: number; actorName: string }
  | { type: "follow"; followeeId: number; actorId: number; actorName: string; actorPublicId: string }
  // Someone was tagged in a new (or newly shown) post or comment: lib/social/mentions.ts works out who to tell.
  | MentionEvent
  // A reply to a comment (C6): lib/social/replies.ts works out who to tell (the comment answered, and the post's author).
  | ReplyEvent;

export type SocialNotifyDeps = {
  notify?: (playerId: number, input: NotifyInput) => Promise<unknown>;
  clubName?: () => string;
  env?: Env;
};

/** One line, trimmed to `max` characters (it is read on a lock screen). */
export function snippet(text: unknown, max: number): string {
  const t = String(text ?? "").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

const quoted = (text: string) => (text ? `“${text}”` : "");

/** "Linh", "Linh and 1 other", "Linh and 3 others". */
export function namesLine(first: string, others: number): string {
  return others <= 0 ? first : `${first} and ${others} other${others === 1 ? "" : "s"}`;
}

/**
 * The notice for one event, or null when its recipient shouldn't get one. The
 * database is only read; sending is the caller's.
 */
export async function socialNotice(db: Db, event: Exclude<SocialEvent, MentionEvent | ReplyEvent>, { env = process.env, clubName = clubShortName }: Pick<SocialNotifyDeps, "env" | "clubName"> = {}): Promise<{ to: number; input: NotifyInput } | null> {
  const to = event.type === "follow" ? event.followeeId : event.postAuthorId;
  if (to === event.actorId) return null;
  if (!(await socialAccess(db, to, env)).ok) return null;
  const club = clubName();

  if (event.type === "comment") {
    const { rows } = await db.query(
      `SELECT c.body AS comment, p.body AS post FROM social_comments c JOIN social_posts p ON p.id = c.post_id
        WHERE c.id = $2 AND p.id = $3 AND ${commentVisibleSql("$1")}
          AND NOT EXISTS (SELECT 1 FROM social_tags tg WHERE tg.comment_id = c.id AND tg.tagged_id = $1 AND tg.removed_at IS NULL)`,
      [to, event.commentId, event.postId],
    );
    if (!rows[0]) return null;
    return {
      to,
      input: {
        kind: "social",
        type: "comment",
        clubName: club,
        title: `${event.actorName} commented on your post`,
        body: snippet(plainWords(String(rows[0].comment), new Map(), "someone"), 140),
        preview: snippet(plainWords(String(rows[0].comment), new Map(), "someone"), 100),
        actor: event.actorName,
        path: `/community/posts/${event.postId}`,
      },
    };
  }

  if (event.type === "kudos") {
    const { rows } = await db.query(
      `SELECT p.body AS post,
              (SELECT count(*)::int FROM social_kudos k WHERE k.post_id = p.id AND k.player_id <> $3 AND ${kudosCountedSql("$1")}) AS others,
              NOT EXISTS (SELECT 1 FROM social_kudos k WHERE k.post_id = p.id AND k.reaction <> 'kudos' AND ${kudosCountedSql("$1")}) AS all_kudos
         FROM social_posts p
        WHERE p.id = $2 AND EXISTS (SELECT 1 FROM social_kudos k WHERE k.post_id = p.id AND k.player_id = $3 AND ${kudosCountedSql("$1")})`,
      [to, event.postId, event.actorId],
    );
    if (!rows[0]) return null;
    const post = quoted(snippet(plainWords(String(rows[0].post ?? ""), new Map(), "someone"), 80));
    return {
      to,
      input: {
        kind: "social",
        type: "kudos",
        clubName: club,
        // Other reaction types (C8a) are told in the same notice, grouped the same way: "gave kudos" while every
        // reaction is kudos, "reacted" once any is another type. A change of type is never an event (comments.ts).
        title: `${namesLine(event.actorName, Number(rows[0].others ?? 0))} ${rows[0].all_kudos === false ? "reacted to" : "gave kudos to"} your post`,
        body: post || "Tap to see your post",
        actor: event.actorName,
        path: `/community/posts/${event.postId}`,
        // More kudos on the same post replace this one on the phone ("Linh and 2 others…") instead of stacking.
        group: `kudos:post:${event.postId}`,
        inapp: false,
      },
    };
  }

  const { rows } = await db.query(
    `SELECT 1 FROM social_follows f
      WHERE f.follower_id = $2 AND f.followee_id = $1 AND ${notBlockedSql("$1", "f.follower_id")} AND ${notSuspendedSql("f.follower_id", "social")}`,
    [to, event.actorId],
  );
  if (!rows[0]) return null;
  return {
    to,
    input: {
      kind: "social",
      type: "follow",
      clubName: club,
      title: `${event.actorName} started following you`,
      body: "Tap to see their profile",
      actor: event.actorName,
      path: `/community/people/${event.actorPublicId}`,
    },
  };
}

/** Works out and sends the notice for one event. Never throws. */
export async function tellAboutSocial(db: Db, event: SocialEvent, deps: SocialNotifyDeps = {}): Promise<boolean> {
  try {
    // A tag has its own rules and its own once-only claim (lib/social/mentions.ts).
    if (event.type === "mention") return await tellAboutMentions(db, event, deps);
    // A reply has its own once-only claim and its own receivers (lib/social/replies.ts).
    if (event.type === "reply") return await tellAboutReply(db, event, deps);
    const notice = await socialNotice(db, event, deps);
    if (!notice) return false;
    await (deps.notify ?? notifyPlayer)(notice.to, notice.input);
    return true;
  } catch (err) {
    console.error("[social] notice failed:", err instanceof Error ? err.message : "unknown error");
    return false;
  }
}
