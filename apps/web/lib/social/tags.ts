// Tags in Community posts and comments (build sheet item C4; docs/NOTIFICATIONS.md for C5).
//
// The words carry a tag as the token "@{<public id>}" (@luvallplay/core/social,
// tags.ts). Everything about WHO may be tagged is decided here, on the server,
// from the database: never from a name or an id the client claims.
//
// Who may be tagged by a writer (taggable):
// - a live account with a social profile who the writer may see (the one
//   profile gate, profileVisibleSql: not blocked either way, not suspended, in
//   a club with Social on, on this deployment's pilot list), and who is not
//   the writer. A junior has no account and no profile, so can never be one;
// - who shares at least one club with the writer where Social is on and
//   neither of them is banned (decided Thu 3 Dec: people who share a Social
//   club). For a post shared with the writer's club only, that club is the
//   post's club: the tagged person must be able to see the post;
// - for a comment, who can see the post it is on (loadVisiblePost for them).
// Any reason, or no such person at all, answers the same: `tag_invalid`. Nobody
// learns which of the reasons it was (no oracle for blocks, bans or suspensions).
//
// What the person sends back is checked, not trusted: the TOKENS in the words
// are what is parsed, every id is looked up again, at most MAX_TAGS people, and
// the tag rows are written in the same transaction as the words.
//
// What a reader sees (attachTags): the active tags (not taken off) of people
// whose profile this reader may see, each by public id and the display name
// read now. A tag whose person this reader can't see is simply not listed, and
// its token is drawn as "@someone" with no link.
//
// Search (searchTaggable): the same conditions, plus the typed letters, at most
// SEARCH_LIMIT people, each as public id and display name only.
//
// Taking a tag off (removeOwnTag): only the tagged person's own row can change;
// there is no id in the path to guess.
import { MAX_TAGS, tagsIn } from "@luvallplay/core/social";
import { err, ok, type Result } from "../moderation/result.ts";
import type { Env } from "../juniors/switch-rule.ts";
import { socialAccess } from "./access.ts";
import { loadVisiblePost, type Db } from "./posts.ts";
import { profileVisibleSql, socialClubsParam } from "./visible.ts";

/** The most people one search gives. */
export const SEARCH_LIMIT = 8;
/** The longest search text (a display name is at most 40 characters). */
export const SEARCH_MAX = 40;

/** A person in a tag or a search result: the public id and the display name, nothing else. */
export type TagPerson = { publicId: string; displayName: string };
/** A tag as a reader sees it. `mine`: it is the reader's own (they may take it off). */
export type ReadTag = TagPerson & { mine?: true };

/** Where the words are written: a post in `clubId`, shared as `visibility`; or a comment on `postId`. */
export type TagContext = { kind: "post"; clubId: number; visibility: "club" | "everyone" } | { kind: "comment"; postId: number };

type Target = { postId: number; commentId?: undefined } | { commentId: number; postId?: undefined };

const like = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`);

/**
 * The people `writerId` may tag in the words of `ctx`, among those whose public ids are in `publicIds` (or whose names
 * start with `search`). `postClubId`: the one club the tag must be shared in (a post for the club only), or null for any.
 */
async function candidates(db: Db, writerId: number, ctx: { postClubId: number | null }, filter: { publicIds: string[] } | { search: string }, env: Env, limit: number): Promise<{ playerId: number; publicId: string; displayName: string }[]> {
  const byIds = "publicIds" in filter;
  const prefix = byIds ? "" : `${like(filter.search.toLowerCase())}%`;
  // The typed letters are a parameter, never part of the statement: a name starts with them, or one of its words does.
  const match = byIds ? "sp.public_id = ANY($4::text[])" : "(lower(sp.display_name) like $4 escape '\\' or lower(sp.display_name) like $5 escape '\\')";
  const { rows } = await db.query(
    `SELECT sp.player_id, sp.public_id, sp.display_name
     FROM social_profiles sp
     JOIN players pl ON pl.id = sp.player_id AND pl.deleted_at IS NULL
     WHERE sp.player_id <> $1
       AND ${match}
       AND ${profileVisibleSql("$1", "$3")}
       AND EXISTS (SELECT 1 FROM social_clubs_of($1) AS wc(c) JOIN social_clubs_of(sp.player_id) AS tc(c) USING (c)
                    WHERE ($3::int[] IS NULL OR c = ANY($3::int[]))
                      AND ($2::int IS NULL OR c = $2::int)
                      AND NOT EXISTS (SELECT 1 FROM social_club_bans cb WHERE cb.club_id = c AND cb.player_id IN ($1, sp.player_id)))
     ORDER BY sp.display_name, sp.public_id
     LIMIT ${limit}`,
    byIds ? [writerId, ctx.postClubId, socialClubsParam(env), filter.publicIds] : [writerId, ctx.postClubId, socialClubsParam(env), prefix, `% ${prefix}`],
  );
  return rows.map((r) => ({ playerId: Number(r.player_id), publicId: String(r.public_id), displayName: String(r.display_name) }));
}

/**
 * Where tagging has to be shared, from where the words are written. Null: the writer has no Social (or has not joined,
 * or is suspended), or cannot see the post they would comment on. Nobody finds or tags anyone without a profile of their own.
 */
async function contextClub(db: Db, writerId: number, ctx: TagContext, env: Env): Promise<{ postClubId: number | null; postId: number | null } | null> {
  const access = await socialAccess(db, writerId, env);
  if (!access.ok || !access.profile) return null;
  if (ctx.kind === "post") return { postClubId: ctx.visibility === "club" ? ctx.clubId : null, postId: null };
  const post = await loadVisiblePost(db, writerId, ctx.postId, { env });
  if (!post || post.state !== "visible") return null;
  return { postClubId: post.visibility === "club" ? post.clubId : null, postId: post.id };
}

/** Keeps those who can see the post the comment is on (a block with the post's author, a club's ban, a suspension hide it from them). */
async function seeingPost<T extends { playerId: number }>(db: Db, people: T[], postId: number | null, env: Env): Promise<T[]> {
  if (postId === null) return people;
  const out: T[] = [];
  for (const p of people) {
    const post = await loadVisiblePost(db, p.playerId, postId, { env });
    if (post && post.state === "visible") out.push(p);
  }
  return out;
}

/**
 * The accounts to tag for the tokens in `body`: each person once, in the order of the words. `tag_invalid` when any
 * token names someone `writerId` may not tag (or no one), `too_many_tags` past MAX_TAGS. No tokens: an empty list.
 */
export async function validateTags(db: Db, writerId: number, body: string, ctx: TagContext, { env = process.env }: { env?: Env } = {}): Promise<Result<number[], "tag_invalid" | "too_many_tags">> {
  const ids = tagsIn(body);
  if (ids.length === 0) return ok([]);
  if (ids.length > MAX_TAGS) return err("too_many_tags");
  const where = await contextClub(db, writerId, ctx, env);
  if (!where) return err("tag_invalid");
  const found = await seeingPost(db, await candidates(db, writerId, { postClubId: where.postClubId }, { publicIds: ids }, env, MAX_TAGS), where.postId, env);
  const byId = new Map(found.map((p) => [p.publicId, p.playerId]));
  const accounts: number[] = [];
  for (const id of ids) {
    const account = byId.get(id);
    if (account === undefined) return err("tag_invalid");
    accounts.push(account);
  }
  return ok(accounts);
}

/** Writes the tag rows for new words, on the transaction that wrote them. A person already tagged there is left alone. */
export async function storeTags(db: Db, target: Target, accounts: number[]): Promise<void> {
  if (accounts.length === 0) return;
  const column = target.postId !== undefined ? "post_id" : "comment_id";
  const id = target.postId ?? target.commentId;
  await db.query(
    `INSERT INTO social_tags (${column}, tagged_id) SELECT $1::bigint, t FROM unnest($2::int[]) AS t ON CONFLICT DO NOTHING`,
    [id, accounts],
  );
}

/**
 * Makes the tag rows match the words after an EDIT (C6), on the transaction that changed them. `accounts` are the people
 * the new words tag, already checked by validateTags.
 * - A person no longer in the words: a tag never told is deleted; one already told is kept as taken out by the edit
 *   (removed_at and dropped_by_edit), so the notice that was claimed is remembered.
 * - A person put back who was taken out by an edit: the tag stands again, with its old claim, so they are NOT told twice.
 * - A person whose tag they took off themselves stays off, whatever the words say.
 * - A person newly in the words gets a new row (notified_at empty): they are told once, by tellAboutMentions.
 * Returns how many new rows there are (the ones to tell).
 */
export async function syncTags(db: Db, target: Target, accounts: number[]): Promise<{ added: number }> {
  const column = target.postId !== undefined ? "post_id" : "comment_id";
  const id = target.postId ?? target.commentId;
  await db.query(`DELETE FROM social_tags WHERE ${column} = $1 AND removed_at IS NULL AND notified_at IS NULL AND NOT (tagged_id = ANY($2::int[]))`, [id, accounts]);
  await db.query(`UPDATE social_tags SET removed_at = now(), dropped_by_edit = true WHERE ${column} = $1 AND removed_at IS NULL AND notified_at IS NOT NULL AND NOT (tagged_id = ANY($2::int[]))`, [id, accounts]);
  await db.query(`UPDATE social_tags SET removed_at = NULL, dropped_by_edit = false WHERE ${column} = $1 AND dropped_by_edit AND tagged_id = ANY($2::int[])`, [id, accounts]);
  if (accounts.length === 0) return { added: 0 };
  const { rows } = await db.query(
    `INSERT INTO social_tags (${column}, tagged_id) SELECT $1::bigint, t FROM unnest($2::int[]) AS t ON CONFLICT DO NOTHING RETURNING id`,
    [id, accounts],
  );
  return { added: rows.length };
}

/**
 * Who `writerId` may tag, for the "@" box: people whose display name (or one of its words) starts with `text`.
 * `ctx`: the post being written (its club and who it is for) or the post being commented on. A comment on a post the
 * writer can't see gives nobody. An empty list is the answer for anything that isn't a name.
 */
export async function searchTaggable(db: Db, writerId: number, text: unknown, ctx: TagContext, { env = process.env }: { env?: Env } = {}): Promise<TagPerson[]> {
  if (typeof text !== "string") return [];
  const search = text.normalize("NFC").replace(/\s+/g, " ").trim();
  if (search === "" || [...search].length > SEARCH_MAX) return [];
  const where = await contextClub(db, writerId, ctx, env);
  if (!where) return [];
  const found = await seeingPost(db, await candidates(db, writerId, { postClubId: where.postClubId }, { search }, env, SEARCH_LIMIT), where.postId, env);
  return found.map((p) => ({ publicId: p.publicId, displayName: p.displayName }));
}

/**
 * The tags on these posts and comments as `viewerId` reads them (see the top of the file). Keys: "post:<id>" and
 * "comment:<id>". A post or comment with none has no key.
 */
export async function attachTags(db: Db, viewerId: number, ids: { postIds?: number[]; commentIds?: number[] }, { env = process.env }: { env?: Env } = {}): Promise<Map<string, ReadTag[]>> {
  const out = new Map<string, ReadTag[]>();
  const postIds = ids.postIds ?? [];
  const commentIds = ids.commentIds ?? [];
  if (postIds.length === 0 && commentIds.length === 0) return out;
  const { rows } = await db.query(
    `SELECT t.post_id, t.comment_id, sp.public_id, sp.display_name, (t.tagged_id = $1) AS mine
     FROM social_tags t
     JOIN social_profiles sp ON sp.player_id = t.tagged_id
     JOIN players pl ON pl.id = t.tagged_id AND pl.deleted_at IS NULL
     WHERE t.removed_at IS NULL AND (t.post_id = ANY($2::bigint[]) OR t.comment_id = ANY($4::bigint[]))
       AND ${profileVisibleSql("$1", "$3")}
     ORDER BY t.id`,
    [viewerId, postIds, socialClubsParam(env), commentIds],
  );
  for (const r of rows) {
    const key = r.post_id !== null ? `post:${Number(r.post_id)}` : `comment:${Number(r.comment_id)}`;
    const tag: ReadTag = { publicId: String(r.public_id), displayName: String(r.display_name), ...(r.mine === true ? { mine: true as const } : {}) };
    out.set(key, [...(out.get(key) ?? []), tag]);
  }
  return out;
}

/**
 * The tagged person takes their own tag off a post or a comment. Only a row naming them can change, so someone else's
 * tag, a tag already off, and an id nobody has all answer `not_found`. Their own tag needs no sight of the words: it is
 * theirs, whatever happened to the post since.
 */
export async function removeOwnTag(db: Db, playerId: number, target: Target): Promise<Result<null, "not_found">> {
  const column = target.postId !== undefined ? "post_id" : "comment_id";
  const id = target.postId ?? target.commentId;
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id < 1) return err("not_found");
  const { rows } = await db.query(`UPDATE social_tags SET removed_at = now() WHERE ${column} = $1 AND tagged_id = $2 AND removed_at IS NULL RETURNING id`, [id, playerId]);
  return rows[0] ? ok(null) : err("not_found");
}
