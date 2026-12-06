// Posts (Social plan, Task 4): writing one, deleting your own, and the ONE
// gate that says whether a person may see a post.
//
// Who sees a post is decided by canSeePost (@luvallplay/core/social). This
// file holds the same rule as SQL (postVisibleSql), used by loadVisiblePost
// for every by-id call and by the feed (lib/social/feed.ts), so a list and a
// by-id read can't disagree. tests/social-feed.test.ts checks the SQL against
// canSeePost over every combination.
//
// On top of canSeePost's inputs the SQL also hides, from everybody:
// - a post whose author has no social profile, or no club left with Social
//   on (Review Focus 2: the rows stay, the person disappears);
// - a match post whose match is no longer `completed` (see auto-posts.ts).
// And from everybody but the author: a post whose author the post's club has
// banned (the club's ban closes its space both ways).
//
// A post the viewer can't see answers exactly like one that doesn't exist
// (Review Focus 6): loadVisiblePost gives null and says nothing more.
//
// Community (migration 0038): the author picks who can see each post.
// `club` (the default, and every post before 0038) is the post's club, as
// before; `everyone` also reaches people in every other club with Social,
// through the same gate (blocks both ways, suspensions, the club's bans, the
// author's own held and hidden posts), and only while the author is still in
// the post's club with Social on there. The post stays in its club's space:
// its reports go to that club's moderators, its photo is checked as any
// other, and only words and photos can be shared with everyone (automatic
// posts stay in their club; the database's check says so too). social_posts
// is a platform table (no row-level security, 0023), so nothing here reads
// another club's own rows; the one exception, a post's photo, goes through
// social_everyone_post_photo (lib/social/photos.ts postPhotoJoinSql).
//
// Rules for writing:
// - the club must be one of the author's clubs with Social on, and the author
//   not banned there (`not_member` either way);
// - `visibility` is "club" (left out) or "everyone"; anything else is
//   `invalid`;
// - the text is cleaned and screened: `reject` refuses it, `hold` saves the
//   post `held`: only its author sees it, for good. Nothing lists held posts
//   for a moderator and nobody else can see one to report it (the app's
//   words say so: state_held, compose_held);
// - a photo must be the author's own post photo, filed under the same club
//   and in no other post; one still waiting for an admin keeps the post held
//   until an admin approves the photo (adminSetPhotoStatus, lib/photos-db.ts,
//   then makes the post visible, unless its words are held too);
// - several photos (C8, the carousel; `photoIds`, at most POST_PHOTOS_MAX):
//   each must pass the photo rule above. The post is held only when none of
//   them is approved yet (heldForPhotos); otherwise it is shown with the
//   approved ones, and one still waiting joins it when an admin approves it.
//   The first is the post's photo_id (what older apps read), the others go in
//   social_post_photos, in the author's order;
// - a post needs words unless it has a photo;
// - at most POSTS_PER_DAY text and photo posts in 24 hours, counted and
//   written behind the person's lock, deleted ones included.
//
// Takes a small `Db`, like lib/juniors/family.ts, so tests and scripts share it.
import { SOCIAL_LIMITS, cleanText, heldForPhotos, postPhotoIds, screenText, withoutTags, type PostKind, type PostState, type SocialVisibility } from "@luvallplay/core/social";
import { notBlockedSql } from "../moderation/blocks.ts";
import { registerReportTarget } from "../moderation/reports.ts";
import { err, ok, type Result } from "../moderation/result.ts";
import { notSuspendedSql } from "../moderation/suspensions.ts";
import type { Env } from "../juniors/switch-rule.ts";
import { withPlayerLock, type LockPool } from "../player-lock.ts";
import { socialAccess, socialClubIdsDespiteSuspension } from "./access.ts";
import { deleteSocialPhotos, photosInPosts, usablePostPhoto, type DeleteOptions } from "./photos.ts";
import type { SocialEvent } from "./notify.ts";
import { storeTags, syncTags, validateTags } from "./tags.ts";
import { linkForPost, shownPreview, storedUrl } from "./link-previews.ts";
import { socialClubsParam } from "./visible.ts";

export type Db = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> };
/** A `Db` that can also hand out a connection, for the daily cap's lock (the app's `sql` is one). */
export type LockDb = Db & LockPool;

/** Text and photo posts a person may make in 24 hours. Automatic posts have their own cap. */
export const POSTS_PER_DAY = 10;

const MAX_INT4 = 2_147_483_647;
/** A post's or a comment's id as a person may send it. */
export const isRowId = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 1;
const isAccountId = (v: unknown): v is number => isRowId(v) && v <= MAX_INT4;

const PARAM = /^\$[1-9][0-9]*$/;

/** A match post's key: "challenge:<id>:<side>". */
export const MATCH_REF = /^challenge:([1-9][0-9]{0,8}):(posting|accepting)$/;

/**
 * The match behind a match post still stands. Anything else that is a match
 * post (the match was voided or is disputed again, or its club's rows can't
 * be read from this connection) is out of sight for everybody.
 */
const MATCH_STANDS = `(p.kind <> 'match' OR EXISTS (
         SELECT 1 FROM arena_challenges ac
         WHERE p.ref_key ~ '^challenge:[1-9][0-9]{0,8}:(posting|accepting)$'
           AND ac.id = split_part(p.ref_key, ':', 2)::int AND ac.tenant_id = p.club_id AND ac.status = 'completed'))`;

/**
 * A post shared with everyone is seen across clubs only while its author is
 * still in the post's club with Social on there (its switch, and this
 * deployment's pilot list): that club's moderators answer for it. Read
 * through social_clubs_of, which sees every club (0023).
 */
const EVERYONE_POST_CLUB_LIVE = (pilotParam: string) =>
  `EXISTS (SELECT 1 FROM social_clubs_of(p.author_id) AS pc(c) WHERE pc.c = p.club_id AND (${pilotParam}::int[] IS NULL OR pc.c = ANY(${pilotParam}::int[])))`;

/**
 * The condition that the viewer may see post `p`. The query must have
 *   social_posts p
 *   JOIN players a ON a.id = p.author_id AND a.deleted_at IS NULL
 *   JOIN social_profiles sp ON sp.player_id = p.author_id
 * `viewerParam` is the viewer's account id, `viewerClubsParam` the viewer's
 * clubs with Social on (socialAccess().clubIds, an int[]), `pilotParam`
 * socialClubsParam(). canSeePost in SQL: change one, change the other.
 */
export function postVisibleSql(viewerParam: string, viewerClubsParam: string, pilotParam: string, { blockOkWith }: { blockOkWith?: string } = {}): string {
  for (const p of [viewerParam, viewerClubsParam, pilotParam, ...(blockOkWith === undefined ? [] : [blockOkWith])]) if (!PARAM.test(p)) throw new Error(`postVisibleSql: "${p}" is not a parameter like $1.`);
  // For a report only: a block between the viewer and this account (the parameter) doesn't hide a post made
  // BEFORE the block. One made after it stays hidden, so reporting can't tell a blocked person whether the
  // other has posted since (an existence oracle).
  const notBlocked = notBlockedSql(viewerParam, "p.author_id");
  const blockedBeforePost = `EXISTS (SELECT 1 FROM user_blocks rb WHERE ((rb.blocker_id = ${viewerParam} AND rb.blocked_id = p.author_id) OR (rb.blocker_id = p.author_id AND rb.blocked_id = ${viewerParam})) AND rb.created_at <= p.created_at)`;
  return `(p.state <> 'removed'
     AND ${MATCH_STANDS}
     AND EXISTS (SELECT 1 FROM social_clubs_of(p.author_id) AS ac(c) WHERE (${pilotParam}::int[] IS NULL OR ac.c = ANY(${pilotParam}::int[])))
     AND (p.author_id = ${viewerParam} OR (
           p.state = 'visible'
       AND ${blockOkWith === undefined ? notBlocked : `((p.author_id = ${blockOkWith}::int AND NOT ${blockedBeforePost}) OR ${notBlocked})`}
       AND ${notSuspendedSql("p.author_id", "social")}
       AND NOT EXISTS (SELECT 1 FROM social_club_bans cb WHERE cb.club_id = p.club_id AND cb.player_id IN (${viewerParam}, p.author_id))
       AND (p.club_id = ANY(${viewerClubsParam}::int[])
            OR (p.visibility = 'everyone' AND ${EVERYONE_POST_CLUB_LIVE(pilotParam)})
            OR (sp.visibility = 'everyone' AND EXISTS (SELECT 1 FROM social_follows f WHERE f.follower_id = ${viewerParam} AND f.followee_id = p.author_id))))))`;
}

/**
 * A post as the libraries pass it around. `authorId` is for joins and checks
 * inside the server and is never sent to a person: what goes out is the
 * feed's shape (lib/social/feed.ts), with the author's public id.
 */
export type VisiblePost = {
  id: number;
  authorId: number;
  clubId: number;
  kind: PostKind;
  state: Exclude<PostState, "removed">;
  body: string | null;
  photoId: number | null;
  /** Who the author shared it with (0038). */
  visibility: SocialVisibility;
  createdAt: string;
  /** It is the viewer's own. */
  mine: boolean;
};

/**
 * The post with this id, if `viewerId` may see it and may use Social;
 * otherwise null, whatever the reason. Everything that takes a post's id from
 * a person (comments, kudos, deleting, reporting) asks here first.
 *
 * `report`: for filing a report, and nothing else. The viewer's own
 * suspension doesn't hide it (a suspension doesn't close reporting), nor
 * does a block between the viewer and `report.about` (the account the
 * report is about: the post's author, or a comment's) for a post made
 * before the block. Every other reason still does.
 */
export async function loadVisiblePost(db: Db, viewerId: number, postId: unknown, { env = process.env, report }: { env?: Env; report?: { about: number } } = {}): Promise<VisiblePost | null> {
  if (!isAccountId(viewerId) || !isRowId(postId)) return null;
  if (report && !isAccountId(report.about)) return null;
  const access = await socialAccess(db, viewerId, env);
  const clubIds = access.ok ? access.clubIds : report && access.code === "suspended" ? await socialClubIdsDespiteSuspension(db, viewerId, env) : null;
  if (!clubIds || clubIds.length === 0) return null;
  const { rows } = await db.query(
    `SELECT p.id, p.author_id, p.club_id, p.kind, p.state, p.body, p.photo_id, p.visibility, p.created_at
     FROM social_posts p
     JOIN players a ON a.id = p.author_id AND a.deleted_at IS NULL
     JOIN social_profiles sp ON sp.player_id = p.author_id
     WHERE p.id = $4 AND ${postVisibleSql("$1", "$2", "$3", report ? { blockOkWith: "$5" } : {})}`,
    [viewerId, clubIds, socialClubsParam(env), postId, ...(report ? [report.about] : [])],
  );
  const r = rows[0];
  if (!r) return null;
  return {
    id: Number(r.id),
    authorId: Number(r.author_id),
    clubId: Number(r.club_id),
    kind: r.kind as PostKind,
    state: r.state as VisiblePost["state"],
    body: r.body === null ? null : String(r.body),
    photoId: r.photo_id === null ? null : Number(r.photo_id),
    visibility: r.visibility === "everyone" ? "everyone" : "club",
    createdAt: new Date(r.created_at as string | Date).toISOString(),
    mine: Number(r.author_id) === viewerId,
  };
}

/** Whether the club has banned this person from its space. */
export async function bannedInClub(db: Db, playerId: number, clubId: number): Promise<boolean> {
  return (await db.query(`SELECT 1 FROM social_club_bans WHERE club_id = $1 AND player_id = $2`, [clubId, playerId])).rows.length > 0;
}

export type CreatedPost = { id: number; kind: "text" | "photo"; state: "visible" | "held"; visibility: SocialVisibility; createdAt: string };

/**
 * `visibility`: "club" (left out or null) or "everyone"; anything else is refused as `invalid`.
 * `linkPreview: false`: the author removed the preview of the link in the words (C8c); anything else keeps it.
 */
export type PostInput = { clubId: number; body?: unknown; photoId?: unknown; photoIds?: unknown; visibility?: unknown; linkPreview?: unknown };

/** A post written or edited with a link the preview cache hadn't got: fetch it after the answer (lib/social/link-previews.ts fetchForPost). */
export type LinkJob = { id: number; authorId: number; url: string };

/**
 * Writes a post in one of the author's clubs. See the top of the file for the
 * rules. `held` in the answer means only the author sees it for now.
 * `db` must be able to give a connection (the daily cap's lock); not to be
 * called inside another withPlayerLock.
 */
export async function createPost(
  db: LockDb,
  authorId: number,
  input: PostInput,
  { env = process.env, onEvent, onLink }: { env?: Env; onEvent?: (event: SocialEvent) => void; onLink?: (job: LinkJob) => void } = {},
): Promise<Result<CreatedPost, "invalid" | "not_allowed" | "required" | "too_long" | "not_member" | "not_joined" | "rules_outdated" | "photo_not_found" | "rate_limited" | "tag_invalid" | "too_many_tags">> {
  if (!isAccountId(authorId)) return err("not_member");
  const askedFor = input?.visibility;
  if (askedFor !== undefined && askedFor !== null && askedFor !== "club" && askedFor !== "everyone") return err("invalid");
  const visibility: SocialVisibility = askedFor === "everyone" ? "everyone" : "club";
  const access = await socialAccess(db, authorId, env);
  if (!access.ok) return err("not_member");
  if (!access.profile) return err("not_joined");
  // Someone who joined under older community rules agrees to the current ones before writing again. The app
  // already asks (social.me's rulesCurrent); the server holds it too, as the Marketplace does, so an old build or a
  // direct call can't skip it. The app shows "the rules have changed" for this code and reopens them.
  if (!access.rulesCurrent) return err("rules_outdated");
  const clubId = input?.clubId;
  if (!isAccountId(clubId) || !access.clubIds.includes(clubId) || (await bannedInClub(db, authorId, clubId))) return err("not_member");

  const asked = postPhotoIds(input.photoId, input.photoIds);
  // A list that breaks the rules is `invalid`; one photo id that isn't one is, as it always was, a photo not found.
  if (!asked.ok) return err(input.photoIds === undefined || input.photoIds === null ? "photo_not_found" : "invalid");
  const withPhoto = asked.ids.length > 0;
  const cleaned = cleanText(input.body, SOCIAL_LIMITS.post);
  if (!cleaned.ok && (cleaned.code === "too_long" || !withPhoto)) return err(cleaned.code);
  const body = cleaned.ok ? cleaned.text : null;
  let held = false;
  if (body !== null) {
    // The words around the tags are what is screened: a person's id is random letters, not a word.
    const screened = screenText(withoutTags(body));
    if (screened === "reject") return err("not_allowed");
    held = screened === "hold";
  }
  // Every photo, in the author's order: the first is the post's photo_id, the others its carousel (C8).
  const statuses: ("approved" | "needs_review")[] = [];
  for (const one of asked.ids) {
    const photo = await usablePostPhoto(db, authorId, one);
    if (!photo || photo.clubId !== clubId) return err("photo_not_found");
    statuses.push(photo.status);
  }
  if (heldForPhotos(statuses)) held = true;
  const photoIds = asked.ids;
  const photoId: number | null = photoIds[0] ?? null;

  // Tags (C4): the tokens in the words are checked here, on the server; their rows are written with the post, below.
  const tags = body === null ? ok<number[]>([]) : await validateTags(db, authorId, body, { kind: "post", clubId, visibility }, { env });
  if (!tags.ok) return err(tags.code);
  // The link's preview (C8c), from the cache only: a link the cache hasn't got is fetched after the answer.
  const link = await linkForPost(db, body, input.linkPreview, clubId, env);
  try {
    const written = await withPlayerLock(db, authorId, "social.posts", async (tx) => {
      const today = await tx.query(`SELECT count(*)::int AS n FROM social_posts WHERE author_id = $1 AND kind IN ('text', 'photo') AND created_at > now() - interval '24 hours'`, [authorId]);
      if (Number(today.rows[0]?.n ?? 0) >= POSTS_PER_DAY) return err("rate_limited");
      // The look at the photos came before the lock: another post of this author may have taken one meanwhile.
      if ((await photosInPosts(tx, photoIds)).length > 0) return err("photo_not_found");
      const kind = photoId === null ? "text" : "photo";
      const { rows } = await tx.query(
        `INSERT INTO social_posts (author_id, club_id, kind, body, photo_id, state, visibility, link_preview) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb) RETURNING id, created_at`,
        [authorId, clubId, kind, body, photoId, held ? "held" : "visible", visibility, link.value === null ? null : JSON.stringify(link.value)],
      );
      if (photoIds.length > 1) {
        await tx.query(
          `INSERT INTO social_post_photos (post_id, position, photo_id) SELECT $1, p.ord + 1, p.id FROM unnest($2::int[]) WITH ORDINALITY AS p(id, ord)`,
          [Number(rows[0].id), photoIds.slice(1)],
        );
      }
      await storeTags(tx, { postId: Number(rows[0].id) }, tags.value);
      return ok({ id: Number(rows[0].id), kind, state: held ? "held" : "visible", visibility, createdAt: new Date(rows[0].created_at as string | Date).toISOString() } as CreatedPost);
    });
    if (written.ok && link.fetch !== null) {
      try {
        onLink?.({ id: written.value.id, authorId, url: link.fetch });
      } catch {
        // A preview is best effort.
      }
    }
    // A held post's tags tell nobody yet: they are told if it is released (lib/photos-db.ts), and not before.
    if (written.ok && written.value.state === "visible" && tags.value.length > 0) {
      try {
        onEvent?.({ type: "mention", postId: written.value.id });
      } catch {
        // Telling is best effort.
      }
    }
    return written;
  } catch (e) {
    // Another post took the photo between the look and the insert.
    const clash = (e as { code?: string }).code === "23505" && ["social_posts_photo_id_key", "social_post_photos_photo_id_key"].includes(String((e as { constraint?: string }).constraint));
    if (clash) return err("photo_not_found");
    throw e;
  }
}

/**
 * The author deletes their own post: it becomes `removed`, which nobody sees
 * again, and lets go of its photos (the first and the carousel's), which are
 * then deleted with their files.
 * `not_found` for a post that isn't theirs, that they can't see, or that
 * doesn't exist. If the photo store can't remove the file the photo is still
 * taken out of every read (marked deleted); deleting the account asks the
 * store again.
 */
export async function deletePost(db: Db, authorId: number, postId: unknown, { env = process.env, deleteFiles }: { env?: Env; deleteFiles?: DeleteOptions["deleteFiles"] } = {}): Promise<Result<null, "not_found">> {
  const post = await loadVisiblePost(db, authorId, postId, { env });
  if (!post || !post.mine) return err("not_found");
  // One statement: the post is removed, lets go of its first photo, and its later photos (the carousel, 0063) go
  // from it, so every one of its photos is then in no post and can be deleted.
  const { rows } = await db.query(
    `WITH old AS (SELECT id, photo_id FROM social_posts WHERE id = $1 AND author_id = $2 AND state <> 'removed' FOR UPDATE),
     more AS (DELETE FROM social_post_photos spp USING old WHERE spp.post_id = old.id RETURNING spp.position, spp.photo_id)
     UPDATE social_posts p SET state = 'removed', photo_id = NULL FROM old WHERE p.id = old.id
     RETURNING old.photo_id, (SELECT coalesce(array_agg(more.photo_id ORDER BY more.position), '{}') FROM more) AS more`,
    [post.id, authorId],
  );
  if (!rows[0]) return err("not_found");
  const photoIds = [...(rows[0].photo_id === null ? [] : [Number(rows[0].photo_id)]), ...((rows[0].more as unknown[] | null) ?? []).map(Number)];
  if (photoIds.length > 0) {
    try {
      await deleteSocialPhotos(db, authorId, deleteFiles ? { among: photoIds, deleteFiles } : { among: photoIds });
    } catch (e) {
      // The files are still in the store. The rows stay, marked deleted, so nothing shows them and no post can take them.
      await db.query(`UPDATE player_photos SET deleted_at = now() WHERE id = ANY($1::int[]) AND player_id = $2 AND purpose = 'social' AND deleted_at IS NULL`, [photoIds, authorId]);
      console.error("[social] a deleted post's photo files could not be removed:", (e as Error)?.name ?? "error");
    }
  }
  return ok(null);
}

/**
 * Whether a post or a comment is waiting for a moderator: an open report about it, or about a tag in it (C7). Its
 * author can't change its words meanwhile (`under_review`), so what was reported is what the moderator reads: an edit
 * can't scrub the words, or take a reported tag out of them, before anyone looks. Deleting stays open to the author
 * (the words are then gone for everyone, which is what a report asks for).
 */
export async function underReview(db: Db, target: { postId: number } | { commentId: number }): Promise<boolean> {
  const [type, column, id] = "postId" in target ? ["post", "post_id", target.postId] : ["comment", "comment_id", target.commentId];
  const { rows } = await db.query(
    `SELECT EXISTS (SELECT 1 FROM content_reports r WHERE r.status = 'open'
       AND ((r.target_type = $1 AND r.target_id = $2) OR (r.target_type = 'tag' AND r.target_id IN (SELECT t.id FROM social_tags t WHERE t.${column} = $2)))) AS open`,
    [type, id],
  );
  return rows[0]?.open === true;
}

/**
 * The author changes the words of their own post (build sheet item C6). Only the author, only a text or photo post
 * that is shown or held (an automatic post is made by the app, a hidden or removed one by a moderator or its author),
 * and only while they could write in its club (not suspended, not banned there): anything else is `not_found`, the same
 * as an id nobody has. The words are cleaned, screened and their tags checked exactly as a new post's: `reject`
 * refuses, `hold` puts the post `held` (a held one stays held: an edit never releases it). A photo post may have its
 * words emptied; a text post needs words. The tag rows follow the words (syncTags): only a person newly tagged is told,
 * once. Words that are the same as now change nothing (no "edited"). No history is kept. `db` must be able to give a
 * connection (the author's lock).
 */
export async function editPost(
  db: LockDb,
  authorId: number,
  postId: unknown,
  body: unknown,
  { env = process.env, onEvent, onLink, linkPreview }: { env?: Env; onEvent?: (event: SocialEvent) => void; onLink?: (job: LinkJob) => void; linkPreview?: unknown } = {},
): Promise<Result<{ id: number; state: "visible" | "held" }, "not_found" | "not_joined" | "rules_outdated" | "required" | "too_long" | "not_allowed" | "tag_invalid" | "too_many_tags" | "under_review">> {
  if (!isAccountId(authorId)) return err("not_found");
  const access = await socialAccess(db, authorId, env);
  if (!access.ok) return err("not_found");
  if (!access.profile) return err("not_joined");
  if (!access.rulesCurrent) return err("rules_outdated");
  const post = await loadVisiblePost(db, authorId, postId, { env });
  if (!post || !post.mine || (post.state !== "visible" && post.state !== "held") || (post.kind !== "text" && post.kind !== "photo")) return err("not_found");
  if (await bannedInClub(db, authorId, post.clubId)) return err("not_found");
  if (await underReview(db, { postId: post.id })) return err("under_review");
  const cleaned = cleanText(body, SOCIAL_LIMITS.post);
  if (!cleaned.ok && (cleaned.code === "too_long" || post.photoId === null)) return err(cleaned.code);
  const text = cleaned.ok ? cleaned.text : null;
  let hold = false;
  if (text !== null) {
    const screened = screenText(withoutTags(text));
    if (screened === "reject") return err("not_allowed");
    hold = screened === "hold";
  }
  const tags = text === null ? ok<number[]>([]) : await validateTags(db, authorId, text, { kind: "post", clubId: post.clubId, visibility: post.visibility }, { env });
  if (!tags.ok) return err(tags.code);
  // The link's preview (C8c): the same link keeps what it has (its preview, or its removal) unless the author now
  // removes it or asks for it back; a new link gets a new one (from the cache, else fetched after the answer); no
  // link, none.
  const link = await linkForPost(db, text, linkPreview, post.clubId, env);
  const done = await withPlayerLock(db, authorId, "social.edits", async (tx) => {
    const before = (await tx.query(`SELECT link_preview FROM social_posts WHERE id = $1 AND author_id = $2 FOR UPDATE`, [post.id, authorId])).rows[0];
    if (!before) return err("not_found");
    const old = (before.link_preview ?? null) as { url?: unknown; off?: unknown; title?: unknown } | null;
    const same = link.value !== null && storedUrl(old) === link.value.url;
    // Kept: a preview it already shows, or a removal the author doesn't take back. One still waiting is looked up again.
    const keep = same && linkPreview !== false && (old?.off === true ? linkPreview !== true : typeof old?.title === "string");
    const value = keep ? old : link.value;
    const { rows } = await tx.query(
      `UPDATE social_posts SET body = $3, edited_at = CASE WHEN body IS NOT DISTINCT FROM $3 THEN edited_at ELSE now() END,
              state = CASE WHEN $4::boolean THEN 'held' ELSE state END, link_preview = $5::jsonb
        WHERE id = $1 AND author_id = $2 AND state IN ('visible', 'held') AND kind IN ('text', 'photo')
        RETURNING state`,
      [post.id, authorId, text, hold, value === null ? null : JSON.stringify(value)],
    );
    if (!rows[0]) return err("not_found");
    const { added } = await syncTags(tx, { postId: post.id }, tags.value);
    return ok({ state: rows[0].state as "visible" | "held", added, fetch: keep ? null : link.fetch });
  });
  if (!done.ok) return done;
  if (done.value.fetch !== null) {
    try {
      onLink?.({ id: post.id, authorId, url: done.value.fetch });
    } catch {
      // A preview is best effort.
    }
  }
  // Only a person newly tagged is told, once; a held post tells nobody until it is shown (lib/photos-db.ts, the moderation queue).
  if (done.value.added > 0 && done.value.state === "visible") {
    try {
      onEvent?.({ type: "mention", postId: post.id });
    } catch {
      // Telling is best effort.
    }
  }
  return ok({ id: post.id, state: done.value.state });
}

// Reporting a post: through the same gate as reading it, but neither a block
// between the reporter and its author nor the reporter's own suspension hides
// it (loadVisiblePost's `report`). The evidence copy is its words and its
// photo's address as they are now.
registerReportTarget("post", async (db, reporterId, id) => {
  if (!isRowId(id)) return null;
  const found = (await db.query(`SELECT author_id FROM social_posts WHERE id = $1`, [id])).rows[0];
  if (!found) return null;
  const post = await loadVisiblePost(db, reporterId, id, { report: { about: Number(found.author_id) } });
  if (!post) return null;
  // A post shared with everyone from another club: its photo is that club's row (out of this connection's
  // sight under TENANT_SCOPE=enforce), read through the one function that may (0038).
  const photo =
    post.photoId === null
      ? null
      : (
          await db.query(
            `(SELECT display_url FROM player_photos WHERE id = $1) UNION ALL (SELECT display_url FROM social_everyone_post_photo($2, $3, true) WHERE $4) LIMIT 1`,
            [post.photoId, post.id, reporterId, post.visibility === "everyone"],
          )
        ).rows[0];
  // Its later photos (the carousel, 0063), in order, as they are now: the club's own rows, or (a post shared with
  // everyone from another club) through the function that may read them. Each as its own key, so the evidence copy
  // keeps every picture's address.
  const more =
    post.photoId === null
      ? []
      : (
          await db.query(
            `SELECT DISTINCT ON (x.position) x.position, x.display_url FROM (
               SELECT spp.position, ph.display_url FROM social_post_photos spp JOIN player_photos ph ON ph.id = spp.photo_id AND ph.deleted_at IS NULL WHERE spp.post_id = $1
               UNION ALL
               SELECT g.position, g.display_url FROM social_everyone_post_more_photos(ARRAY[$1::bigint], $2::int, true) g WHERE $3
             ) x ORDER BY x.position`,
            [post.id, reporterId, post.visibility === "everyone"],
          )
        ).rows;
  const morePhotos = Object.fromEntries(more.map((r) => [`photoUrl${Number(r.position)}`, String(r.display_url)]));
  // The link preview it shows (C8c) is part of what is reported: its address and its words as they are now.
  const link = post.state === "visible" ? shownPreview((await db.query(`SELECT link_preview FROM social_posts WHERE id = $1`, [post.id])).rows[0]?.link_preview) : null;
  return { targetId: post.id, authorId: post.authorId, clubId: post.clubId, content: { body: post.body, photoUrl: photo ? String(photo.display_url) : null, ...morePhotos, ...(link ? { linkUrl: link.url, linkTitle: link.title, linkSite: link.siteName } : {}) } };
});
