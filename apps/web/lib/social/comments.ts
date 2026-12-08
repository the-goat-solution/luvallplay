// Comments and kudos on a post (Social plan, Task 4).
//
// Every call here asks loadVisiblePost first (lib/social/posts.ts): a post
// the person can't see, and a comment on one, answer `not_found`, exactly as
// an id nobody has (Review Focus 6).
//
// Which comments a viewer sees on a post they can see (commentVisibleSql):
// - their own, unless removed (a held one waits for a moderator, a hidden
//   one was taken down; `state` says which);
// - anyone else's `visible` comment, unless: the commenter's account is
//   deleted or has no profile; the commenter is suspended; the viewer and the
//   commenter have blocked each other, either way; the post's author and the
//   commenter have (so a blocked person's old comments leave the blocker's
//   posts for everyone, Review Focus 1); the post's club has banned the
//   commenter.
// The comment count on a post is the count of exactly those rows, so it never
// tells a viewer about a comment they can't read. Kudos are counted the same
// way: not from a deleted, suspended or blocked (either way) person.
//
// Writing: a comment or kudos needs a `visible` post (not the author's own
// held or hidden one) and a person the post's club hasn't banned. The text is
// cleaned and screened as a post's is: `reject` refuses, `hold` saves it
// `held`. At most COMMENTS_PER_DAY in 24 hours, behind the person's lock.
// Only the person who wrote a comment can delete or edit it here (a moderator's
// removal is the moderation pages' job).
//
// Replies (C6, one level): a comment may carry `parentId`, the id of another
// comment on the SAME post that the writer can read. The server stores the
// TOP-LEVEL comment as parent_id and the one actually answered as reply_to_id:
// a reply to a reply hangs under the same top-level comment, so a thread is
// never deeper than one. A comment taken down (deleted, held, hidden or by a
// person the reader has blocked) leaves its row and the replies under it; the
// list simply has replies whose parent isn't in it, which the app draws under
// "this comment was removed". Who is told about a reply: lib/social/replies.ts.
//
// Editing (C6): only the author, only a visible or held comment, only while
// they could write on the post (not banned, not suspended, the post still
// there for them). The new words go through the same cleaning, word screen
// and tag rules as new ones: `reject` refuses, `hold` puts the comment back
// to `held` (a held one stays held: an edit never releases it). The tag rows
// follow the words (lib/social/tags.ts syncTags); only a person newly tagged
// is told, once. No history is kept: the old words are not stored, and what a
// report was filed about is its own copy. `edited_at` says it changed.
//
// Takes a small `Db`, like lib/juniors/family.ts, so tests and scripts share it.
import { DEFAULT_REACTION, REACTIONS, SOCIAL_LIMITS, cleanText, reactionCounts, readReaction, screenText, withoutTags, type Reaction } from "@luvallplay/core/social";
import { noClubBlockSql, notBlockedSql } from "../moderation/blocks.ts";
import { registerReportTarget } from "../moderation/reports.ts";
import { err, ok, type Result } from "../moderation/result.ts";
import { notSuspendedSql } from "../moderation/suspensions.ts";
import type { Env } from "../juniors/switch-rule.ts";
import { withPlayerLock } from "../player-lock.ts";
import { pictureSql, socialAccess, socialPicture } from "./access.ts";
import type { SocialEvent } from "./notify.ts";
import { bannedInClub, isRowId, loadVisiblePost, underReview, type Db, type LockDb, type VisiblePost } from "./posts.ts";
import { attachTags, storeTags, syncTags, validateTags, type ReadTag } from "./tags.ts";
import { profileVisibleSql, socialClubsParam } from "./visible.ts";

/** Comments a person may write in 24 hours. */
export const COMMENTS_PER_DAY = 100;
/** The most comments one read of a post gives, oldest first. */
export const COMMENTS_SHOWN = 200;

const PARAM = /^\$[1-9][0-9]*$/;

/**
 * The condition that the viewer in `viewerParam` may see comment `c` on post
 * `p` (which they can already see). Both tables must be in the query under
 * those names.
 */
export function commentVisibleSql(viewerParam: string, { report = false }: { report?: boolean } = {}): string {
  if (!PARAM.test(viewerParam)) throw new Error(`commentVisibleSql: "${viewerParam}" is not a parameter like $1.`);
  // For a report about the comment, a block between the viewer and its author doesn't hide it: neither
  // the viewer's own, nor (when the viewer wrote the post) the one between the post's author and the commenter.
  // Only for a comment written BEFORE that block: one written after it stays hidden, so reporting can't tell
  // a blocked person whether the other has written since.
  // A block between the post's author and the commenter hides the comment from everyone: one made in Social, or
  // from a card in the club (player_blocks), so a blocked player's words don't stay under the blocker's posts.
  const postAuthorsBlock = `(NOT EXISTS (SELECT 1 FROM user_blocks pb WHERE (pb.blocker_id = p.author_id AND pb.blocked_id = c.author_id) OR (pb.blocker_id = c.author_id AND pb.blocked_id = p.author_id))
       AND ${noClubBlockSql("p.author_id", "c.author_id", "pcb")})`;
  const noBlockBeforeComment = `NOT EXISTS (SELECT 1 FROM user_blocks rb WHERE ((rb.blocker_id = ${viewerParam} AND rb.blocked_id = c.author_id) OR (rb.blocker_id = c.author_id AND rb.blocked_id = ${viewerParam})) AND rb.created_at <= c.created_at)`;
  return `(c.state <> 'removed'
     AND EXISTS (SELECT 1 FROM social_profiles csp JOIN players cp ON cp.id = csp.player_id AND cp.deleted_at IS NULL WHERE csp.player_id = c.author_id)
     AND (c.author_id = ${viewerParam} OR (
           c.state = 'visible'
       AND ${report ? noBlockBeforeComment : notBlockedSql(viewerParam, "c.author_id")}
       AND ${report ? `(p.author_id = ${viewerParam} OR ${postAuthorsBlock})` : postAuthorsBlock}
       AND ${notSuspendedSql("c.author_id", "social")}
       AND NOT EXISTS (SELECT 1 FROM social_club_bans ccb WHERE ccb.club_id = p.club_id AND ccb.player_id = c.author_id))))`;
}

/** The condition that kudos row `k` counts for the viewer in `viewerParam`. */
export function kudosCountedSql(viewerParam: string): string {
  if (!PARAM.test(viewerParam)) throw new Error(`kudosCountedSql: "${viewerParam}" is not a parameter like $1.`);
  return `(EXISTS (SELECT 1 FROM players kp WHERE kp.id = k.player_id AND kp.deleted_at IS NULL)
     AND (k.player_id = ${viewerParam} OR (${notBlockedSql(viewerParam, "k.player_id")} AND ${notSuspendedSql("k.player_id", "social")})))`;
}

/** One person who gave kudos, as the list under a post names them: display name and public id, never anything else. */
export type KudosPerson = { publicId: string; displayName: string; avatarUrl: string | null; mine?: true; profile?: false; reaction: Reaction };

/** The most people the list under a post names (the newest first); `total` is how many gave kudos. */
export const KUDOS_LISTED = 100;

/**
 * Who gave kudos to a post, for the list behind "Anna, Ben and 3 others": the person's own first, then the newest.
 * Only the post's readers ask (a post they can't see is `not_found`, as for its comments), and only kudos that count
 * for them are listed: never a person they blocked or who blocked them, nor one who is suspended or gone (the count
 * under the post is the same rule, `kudosCountedSql`). `profile: false`: that person's profile isn't open to the
 * reader, so the app shows the name without a link.
 */
export async function listKudos(db: Db, viewerId: number, postId: unknown, { env = process.env }: { env?: Env } = {}): Promise<Result<{ people: KudosPerson[]; total: number }, "not_found">> {
  const post = await loadVisiblePost(db, viewerId, postId, { env });
  if (!post) return err("not_found");
  const { rows } = await db.query(
    `SELECT ksp.public_id, ksp.display_name, ${pictureSql("kpl")} AS picture, k.reaction, (k.player_id = $1) AS mine,
            (k.player_id = $1 OR EXISTS (SELECT 1 FROM social_profiles sp WHERE sp.player_id = k.player_id AND ${profileVisibleSql("$1", "$3")})) AS profile_open,
            count(*) OVER ()::int AS total
     FROM social_kudos k
     JOIN social_profiles ksp ON ksp.player_id = k.player_id
     JOIN players kpl ON kpl.id = k.player_id
     WHERE k.post_id = $2 AND ${kudosCountedSql("$1")}
     ORDER BY (k.player_id = $1) DESC, k.created_at DESC, k.player_id DESC
     LIMIT ${KUDOS_LISTED}`,
    [viewerId, post.id, socialClubsParam(env)],
  );
  const people = rows.map((r) => ({
    publicId: String(r.public_id),
    displayName: String(r.display_name),
    avatarUrl: socialPicture(r.picture),
    ...(r.mine === true ? { mine: true as const } : {}),
    ...(r.profile_open === true ? {} : { profile: false as const }),
    reaction: readReaction(r.reaction),
  }));
  return ok({ people, total: Number(rows[0]?.total ?? 0) });
}

/**
 * A comment as it is sent to a person: its author by display name and public
 * id only. `profile: false`: the author's profile isn't open to this person
 * (someone from another club on a post shared with everyone), so the app
 * shows the name without a link, as the feed does for a post's author.
 */
export type Comment = {
  id: number;
  author: { publicId: string; displayName: string; avatarUrl: string | null; profile?: false };
  body: string;
  /** `held` and `hidden` only ever on the viewer's own. */
  state: "visible" | "held" | "hidden";
  createdAt: string;
  mine: boolean;
  /** The top-level comment this is a reply under (C6); left out for a comment on the post itself. */
  parentId?: number;
  /** The comment this answers (the top-level one, or another reply); left out for a comment on the post itself. */
  replyToId?: number;
  /** Its author changed the words after writing them; left out when never. */
  edited?: true;
  /** The people tagged in it that this reader may see (lib/social/tags.ts); left out when there are none. */
  tags?: ReadTag[];
};

const COMMENT_COLUMNS = `c.id, c.body, c.state, c.created_at, c.author_id, c.parent_id, c.reply_to_id, (c.edited_at IS NOT NULL) AS edited, csp.public_id, csp.display_name, ${pictureSql("cpl")} AS picture`;

function comment(r: Record<string, unknown>, viewerId: number): Comment {
  return {
    id: Number(r.id),
    author: { publicId: String(r.public_id), displayName: String(r.display_name), avatarUrl: socialPicture(r.picture), ...(r.profile_open === false ? { profile: false as const } : {}) },
    body: String(r.body),
    state: r.state as Comment["state"],
    createdAt: new Date(r.created_at as string | Date).toISOString(),
    mine: Number(r.author_id) === viewerId,
    ...(r.parent_id === null || r.parent_id === undefined ? {} : { parentId: Number(r.parent_id) }),
    ...(r.reply_to_id === null || r.reply_to_id === undefined ? {} : { replyToId: Number(r.reply_to_id) }),
    ...(r.edited === true ? { edited: true as const } : {}),
  };
}

/**
 * Told about each new action by someone else (a visible comment, kudos newly given) so the post's author can be
 * notified (lib/social/notify.ts). Called after the write has committed; its failure never fails the action.
 */
export type OnSocialEvent = (event: SocialEvent) => void;

function told(onEvent: OnSocialEvent | undefined, event: SocialEvent): void {
  try {
    onEvent?.(event);
  } catch {
    // Telling is best effort.
  }
}

/** The comments on a post the viewer may read, oldest first (at most COMMENTS_SHOWN). */
export async function listComments(db: Db, viewerId: number, postId: unknown, { env = process.env }: { env?: Env } = {}): Promise<Result<Comment[], "not_found">> {
  const post = await loadVisiblePost(db, viewerId, postId, { env });
  if (!post) return err("not_found");
  const { rows } = await db.query(
    `SELECT ${COMMENT_COLUMNS},
            (c.author_id = $1 OR EXISTS (SELECT 1 FROM social_profiles sp WHERE sp.player_id = c.author_id AND ${profileVisibleSql("$1", "$3")})) AS profile_open
     FROM social_comments c
     JOIN social_posts p ON p.id = c.post_id
     JOIN social_profiles csp ON csp.player_id = c.author_id
     JOIN players cpl ON cpl.id = c.author_id
     WHERE c.post_id = $2 AND ${commentVisibleSql("$1")}
     ORDER BY c.created_at, c.id LIMIT ${COMMENTS_SHOWN}`,
    [viewerId, post.id, socialClubsParam(env)],
  );
  const tags = await attachTags(db, viewerId, { commentIds: rows.map((r) => Number(r.id)) }, { env });
  return ok(rows.map((r) => ({ ...comment(r, viewerId), ...(tags.has(`comment:${Number(r.id)}`) ? { tags: tags.get(`comment:${Number(r.id)}`) } : {}) })));
}

/** The caller may write on this post: it is there for them, shown to others, and its club hasn't banned them. */
async function writablePost(db: Db, playerId: number, postId: unknown, env: Env): Promise<VisiblePost | null> {
  const post = await loadVisiblePost(db, playerId, postId, { env });
  if (!post || post.state !== "visible" || (await bannedInClub(db, playerId, post.clubId))) return null;
  return post;
}

/** What a reply hangs under: the top-level comment, and the comment it answers. */
type Thread = { parentId: number; replyToId: number };

/**
 * The thread for a reply to comment `answeredId`, which must be on post `postId` (the path's, already checked as
 * visible and writable), shown, and readable by the writer. A comment on another post, an id nobody has, a comment the
 * writer can't see (a block, a ban, a suspension, held, hidden, removed) are all `null`, the same answer. A reply to a
 * reply hangs under that reply's own top-level comment: the depth stays one.
 */
async function threadFor(db: Db, writerId: number, postId: number, answeredId: unknown): Promise<Thread | null> {
  if (!isRowId(answeredId)) return null;
  const row = (
    await db.query(
      `SELECT c.id, c.parent_id FROM social_comments c JOIN social_posts p ON p.id = c.post_id
        WHERE c.id = $2 AND c.post_id = $3 AND c.state = 'visible' AND ${commentVisibleSql("$1")}`,
      [writerId, answeredId, postId],
    )
  ).rows[0];
  if (!row) return null;
  const id = Number(row.id);
  return { parentId: row.parent_id === null ? id : Number(row.parent_id), replyToId: id };
}

/**
 * Writes a comment, or a reply when `parentId` names the comment it answers (see the top of the file). The words are
 * checked first (`required`, `too_long`, `not_allowed`), which says nothing about the post; then the post
 * (`not_found`), which a comment to answer on another post, or one the writer can't read, also gives. A `held` answer
 * means only its author sees it for now. `db` must be able to give a connection (the daily cap's lock).
 */
export async function addComment(
  db: LockDb,
  authorId: number,
  postId: unknown,
  body: unknown,
  { env = process.env, onEvent, parentId }: { env?: Env; onEvent?: OnSocialEvent; parentId?: unknown } = {},
): Promise<Result<Comment, "not_found" | "not_joined" | "rules_outdated" | "required" | "too_long" | "not_allowed" | "rate_limited" | "tag_invalid" | "too_many_tags">> {
  const access = await socialAccess(db, authorId, env);
  if (!access.ok) return err("not_found");
  if (!access.profile) return err("not_joined");
  // As createPost: the current community rules are agreed to before writing (lib/social/posts.ts).
  if (!access.rulesCurrent) return err("rules_outdated");
  const cleaned = cleanText(body, SOCIAL_LIMITS.comment);
  if (!cleaned.ok) return err(cleaned.code);
  // The words around the tags are what is screened: a person's id is random letters, not a word.
  const screened = screenText(withoutTags(cleaned.text));
  if (screened === "reject") return err("not_allowed");
  const post = await writablePost(db, authorId, postId, env);
  if (!post) return err("not_found");
  let thread: Thread | null = null;
  if (parentId !== undefined && parentId !== null) {
    thread = await threadFor(db, authorId, post.id, parentId);
    if (!thread) return err("not_found");
  }
  // Tags (C4): the tokens in the words are checked here, on the server; their rows are written with the comment, below.
  const tags = await validateTags(db, authorId, cleaned.text, { kind: "comment", postId: post.id }, { env });
  if (!tags.ok) return err(tags.code);
  const state = screened === "hold" ? "held" : "visible";
  const profile = access.profile;
  try {
    const written = await withPlayerLock(db, authorId, "social.comments", async (tx) => {
      const today = await tx.query(`SELECT count(*)::int AS n FROM social_comments WHERE author_id = $1 AND created_at > now() - interval '24 hours'`, [authorId]);
      if (Number(today.rows[0]?.n ?? 0) >= COMMENTS_PER_DAY) return err("rate_limited");
      const { rows } = await tx.query(`INSERT INTO social_comments (post_id, author_id, body, state, parent_id, reply_to_id) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, created_at`, [post.id, authorId, cleaned.text, state, thread?.parentId ?? null, thread?.replyToId ?? null]);
      await storeTags(tx, { commentId: Number(rows[0].id) }, tags.value);
      const tagged = await attachTags(tx, authorId, { commentIds: [Number(rows[0].id)] }, { env });
      return ok({
        id: Number(rows[0].id),
        author: { publicId: profile.publicId, displayName: profile.displayName, avatarUrl: profile.avatarUrl },
        body: cleaned.text,
        state,
        createdAt: new Date(rows[0].created_at as string | Date).toISOString(),
        mine: true,
        ...(thread ? { parentId: thread.parentId, replyToId: thread.replyToId } : {}),
        ...(tagged.size > 0 ? { tags: tagged.get(`comment:${Number(rows[0].id)}`) } : {}),
      } as Comment);
    });
    // A held comment waits for a moderator: nobody is told about it yet, its tags and its reply included.
    if (written.ok && state === "visible" && tags.value.length > 0) told(onEvent, { type: "mention", postId: post.id, commentId: written.value.id });
    // A reply tells the comment's author and the post's author in one go (and the post's author is not also told of a plain comment).
    if (written.ok && state === "visible") {
      if (thread) told(onEvent, { type: "reply", commentId: written.value.id, postId: post.id });
      else told(onEvent, { type: "comment", commentId: written.value.id, postId: post.id, postAuthorId: post.authorId, actorId: authorId, actorName: profile.displayName });
    }
    return written;
  } catch (e) {
    // The post was deleted for good between the look and the insert.
    if ((e as { code?: string }).code === "23503") return err("not_found");
    throw e;
  }
}

/**
 * The author changes the words of their own comment (see the top of the file). `not_found` for anyone else's, one that
 * is removed or hidden by a moderator, one on a post they can no longer write on (a ban, a block, the post gone), and
 * an id nobody has; all the same answer. Words that are the same as now change nothing (no "edited"). `db` must be able
 * to give a connection (the author's lock, so two edits of the same comment don't interleave).
 */
export async function editComment(
  db: LockDb,
  authorId: number,
  commentId: unknown,
  body: unknown,
  { env = process.env, onEvent }: { env?: Env; onEvent?: OnSocialEvent } = {},
): Promise<Result<Comment, "not_found" | "not_joined" | "rules_outdated" | "required" | "too_long" | "not_allowed" | "tag_invalid" | "too_many_tags" | "under_review">> {
  if (!isRowId(commentId)) return err("not_found");
  const access = await socialAccess(db, authorId, env);
  if (!access.ok) return err("not_found");
  if (!access.profile) return err("not_joined");
  if (!access.rulesCurrent) return err("rules_outdated");
  const cleaned = cleanText(body, SOCIAL_LIMITS.comment);
  if (!cleaned.ok) return err(cleaned.code);
  const screened = screenText(withoutTags(cleaned.text));
  if (screened === "reject") return err("not_allowed");
  // Only the author's own, shown or held: the id from the path is never enough on its own.
  const own = (await db.query(`SELECT post_id FROM social_comments WHERE id = $1 AND author_id = $2 AND state IN ('visible', 'held')`, [commentId, authorId])).rows[0];
  if (!own) return err("not_found");
  const post = await writablePost(db, authorId, Number(own.post_id), env);
  if (!post) return err("not_found");
  // What was reported stays as it was until a moderator has looked (C7).
  if (await underReview(db, { commentId })) return err("under_review");
  const tags = await validateTags(db, authorId, cleaned.text, { kind: "comment", postId: post.id }, { env });
  if (!tags.ok) return err(tags.code);
  const profile = access.profile;
  const done = await withPlayerLock(db, authorId, "social.edits", async (tx) => {
    const { rows } = await tx.query(
      `UPDATE social_comments SET body = $3, edited_at = CASE WHEN body = $3 THEN edited_at ELSE now() END,
              state = CASE WHEN $4::boolean THEN 'held' ELSE state END
        WHERE id = $1 AND author_id = $2 AND state IN ('visible', 'held')
        RETURNING id, state, created_at, edited_at IS NOT NULL AS edited, parent_id, reply_to_id`,
      [commentId, authorId, cleaned.text, screened === "hold"],
    );
    const r = rows[0];
    if (!r) return err("not_found");
    const { added } = await syncTags(tx, { commentId }, tags.value);
    const tagged = await attachTags(tx, authorId, { commentIds: [commentId] }, { env });
    const comment: Comment = {
      id: commentId,
      author: { publicId: profile.publicId, displayName: profile.displayName, avatarUrl: profile.avatarUrl },
      body: cleaned.text,
      state: r.state as Comment["state"],
      createdAt: new Date(r.created_at as string | Date).toISOString(),
      mine: true,
      ...(r.parent_id === null ? {} : { parentId: Number(r.parent_id) }),
      ...(r.reply_to_id === null ? {} : { replyToId: Number(r.reply_to_id) }),
      ...(r.edited === true ? { edited: true as const } : {}),
      ...(tagged.has(`comment:${commentId}`) ? { tags: tagged.get(`comment:${commentId}`) } : {}),
    };
    return ok({ comment, added });
  });
  if (!done.ok) return done;
  // Only a person newly tagged is told, once (their tag row's claim); a held comment tells nobody until it is shown.
  if (done.value.added > 0 && done.value.comment.state === "visible") told(onEvent, { type: "mention", postId: post.id, commentId });
  return ok(done.value.comment);
}

/**
 * The person deletes their own comment: it becomes `removed`. `not_found`
 * for anyone else's, one on a post they can't see, and an id nobody has.
 */
export async function deleteComment(db: Db, playerId: number, commentId: unknown, { env = process.env }: { env?: Env } = {}): Promise<Result<null, "not_found">> {
  if (!isRowId(commentId)) return err("not_found");
  const own = (await db.query(`SELECT post_id FROM social_comments WHERE id = $1 AND author_id = $2 AND state <> 'removed'`, [commentId, playerId])).rows[0];
  if (!own) return err("not_found");
  const post = await loadVisiblePost(db, playerId, Number(own.post_id), { env });
  if (!post) return err("not_found");
  const { rows } = await db.query(`UPDATE social_comments SET state = 'removed' WHERE id = $1 AND author_id = $2 AND state <> 'removed' RETURNING id`, [commentId, playerId]);
  return rows[0] ? ok(null) : err("not_found");
}

/** A post's reactions as one reader sees them: the total (`kudos`, every type), theirs, and the count of each type given. */
export type KudosState = { kudos: number; kudosByMe: boolean; myReaction?: Reaction; reactions: Partial<Record<Reaction, number>> };

/**
 * The SQL for the reactions on post `postExpr` that count for the viewer in `viewerParam`, as one JSON object of
 * type → count (only types given; `{}` for none). The same rows as the count under the post (kudosCountedSql).
 */
export function reactionCountsSql(viewerParam: string, postExpr: string): string {
  if (!PARAM.test(viewerParam)) throw new Error(`reactionCountsSql: "${viewerParam}" is not a parameter like $1.`);
  return `(SELECT coalesce(jsonb_object_agg(x.reaction, x.n), '{}'::jsonb) FROM (
       SELECT k.reaction, count(*)::int AS n FROM social_kudos k WHERE k.post_id = ${postExpr} AND ${kudosCountedSql(viewerParam)} GROUP BY k.reaction) x)`;
}

/** A row's `reactions` JSON (reactionCountsSql) as counts of known types; an unknown word counts as kudos. */
export function readReactionCounts(raw: unknown): Partial<Record<Reaction, number>> {
  return reactionCounts(typeof raw === "string" ? (JSON.parse(raw) as unknown) : raw);
}

/**
 * Gives (`on`) or takes back the person's reaction on a post (build sheet C8a: one per person per post).
 * `reaction`: the type to give; a person who already reacted with another type changes it (the row is updated, its
 * time kept). Left out (a tap on the button, an older app): kudos for a new reaction, and an existing one stays as it
 * is. Doing it twice changes nothing and answers the same. Taking it back removes whatever type it was.
 *
 * Only a NEW reaction tells the post's author (once; the notices are grouped per post, lib/social/notify.ts): changing
 * the type never does, nor does giving the same one again.
 *
 * The answer is the post's reactions as this person sees them (kudosCountedSql: never one from a person they blocked
 * or who blocked them, nor from a suspended or deleted account).
 */
export async function setKudos(
  db: Db,
  playerId: number,
  postId: unknown,
  on: boolean,
  { env = process.env, onEvent, reaction }: { env?: Env; onEvent?: OnSocialEvent; reaction?: unknown } = {},
): Promise<Result<KudosState, "not_found" | "not_joined" | "bad_reaction">> {
  if (reaction !== undefined && !(REACTIONS as readonly unknown[]).includes(reaction)) return err("bad_reaction");
  const access = await socialAccess(db, playerId, env);
  if (!access.ok) return err("not_found");
  if (!access.profile) return err("not_joined");
  const post = await writablePost(db, playerId, postId, env);
  if (!post) return err("not_found");
  try {
    if (on === true) {
      // xmax = 0: the row was inserted now (a new reaction), not updated (a change of type) or left alone.
      const given = await db.query(
        reaction === undefined
          ? `INSERT INTO social_kudos (post_id, player_id, reaction) VALUES ($1, $2, $3) ON CONFLICT (post_id, player_id) DO NOTHING RETURNING (xmax = 0) AS fresh`
          : `INSERT INTO social_kudos (post_id, player_id, reaction) VALUES ($1, $2, $3)
             ON CONFLICT (post_id, player_id) DO UPDATE SET reaction = EXCLUDED.reaction WHERE social_kudos.reaction <> EXCLUDED.reaction
             RETURNING (xmax = 0) AS fresh`,
        [post.id, playerId, reaction ?? DEFAULT_REACTION],
      );
      // Only a new reaction tells the author: giving it again, or changing its type, is the same reaction.
      if (given.rows[0]?.fresh === true && access.profile) told(onEvent, { type: "kudos", postId: post.id, postAuthorId: post.authorId, actorId: playerId, actorName: access.profile.displayName });
    } else await db.query(`DELETE FROM social_kudos WHERE post_id = $1 AND player_id = $2`, [post.id, playerId]);
  } catch (e) {
    if ((e as { code?: string }).code === "23503") return err("not_found");
    throw e;
  }
  return ok(await kudosState(db, playerId, post.id));
}

/** A post's reactions as the reader sees them (the answer to giving, changing or taking one back). */
export async function kudosState(db: Db, viewerId: number, postId: number): Promise<KudosState> {
  const { rows } = await db.query(
    `SELECT (SELECT count(*)::int FROM social_kudos k WHERE k.post_id = $2 AND ${kudosCountedSql("$1")}) AS n,
            (SELECT k.reaction FROM social_kudos k WHERE k.post_id = $2 AND k.player_id = $1) AS mine,
            ${reactionCountsSql("$1", "$2")} AS reactions`,
    [viewerId, postId],
  );
  const mine = rows[0]?.mine;
  return {
    kudos: Number(rows[0]?.n ?? 0),
    kudosByMe: mine !== null && mine !== undefined,
    ...(mine !== null && mine !== undefined ? { myReaction: readReaction(mine) } : {}),
    reactions: readReactionCounts(rows[0]?.reactions),
  };
}

// Reporting a comment: the reporter must be able to read it, on a post they
// can see, except that neither a block between the reporter and the
// comment's author nor the reporter's own suspension hides it. The report is
// filed in the post's club.
registerReportTarget("comment", async (db, reporterId, id) => {
  if (!isRowId(id)) return null;
  const found = (await db.query(`SELECT post_id, author_id FROM social_comments WHERE id = $1`, [id])).rows[0];
  if (!found) return null;
  const post = await loadVisiblePost(db, reporterId, Number(found.post_id), { report: { about: Number(found.author_id) } });
  if (!post) return null;
  const { rows } = await db.query(
    `SELECT c.id, c.author_id, c.body FROM social_comments c JOIN social_posts p ON p.id = c.post_id WHERE c.id = $2 AND ${commentVisibleSql("$1", { report: true })}`,
    [reporterId, id],
  );
  const r = rows[0];
  if (!r) return null;
  return { targetId: Number(r.id), authorId: Number(r.author_id), clubId: post.clubId, content: { body: String(r.body) } };
});
