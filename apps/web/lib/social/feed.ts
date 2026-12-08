// The feed (Social plan, Task 4): posts by people the viewer follows, posts
// in the viewer's clubs with Social on, the viewer's own, and (Community,
// migration 0038) posts their authors shared with everyone, from any club.
// `scope: "club"` (the app's "My club" filter) keeps only posts in the
// viewer's own clubs' spaces.
//
// - Who sees what is postVisibleSql (lib/social/posts.ts), the same rule as
//   every by-id read; nothing here decides visibility again.
// - Pages are keyset pages on (created_at, id), newest first. The cursor
//   carries the last row's time to the microsecond, as text, so a post that
//   arrives between two pages, or several posts written at the same instant,
//   never make a page repeat or skip a row.
// - A post's photo is joined again on every read (postPhotoJoinSql): one an
//   admin has since hidden or deleted drops out, and the post stays.
// - Counts are over what this viewer could read (lib/social/comments.ts).
// - A person is shown by display name and public id, never by account id.
// - A match post reads its match from the Arena's own row each time (nothing
//   is copied into the post). Its partner and opponents are named only when
//   the VIEWER could see that person's profile (the profile gate,
//   lib/social/visible.ts, asked once for the whole page); anyone else is
//   null, and the card says "a pair from {club}".
//
// Takes a small `Db`, like lib/juniors/family.ts, so tests and scripts share it.
import { readReaction, type PostKind, type Reaction, type SocialVisibility } from "@luvallplay/core/social";
import { err, ok, type Result } from "../moderation/result.ts";
import type { Env } from "../juniors/switch-rule.ts";
import { pictureSql, socialAccess, socialPicture } from "./access.ts";
import { commentVisibleSql, kudosCountedSql, readReactionCounts } from "./comments.ts";
import { morePostPhotos, postPhotoJoinSql, waitingPostPhotos, type ShownPhoto } from "./photos.ts";
import { MATCH_REF, postVisibleSql, type Db } from "./posts.ts";
import { attachTags, type ReadTag } from "./tags.ts";
import { shownPreview, type LinkPreview } from "./link-previews.ts";
import { loadVisibleProfile, profileVisibleSql, socialClubsParam } from "./visible.ts";

/** Where the next page starts: the last row's time (to the microsecond, UTC) and id. */
export type FeedCursor = { before: string; beforeId: number };

export type FeedMatch = {
  /** The author's partner, by display name. Null: not someone this viewer can see. */
  partner: string | null;
  /** The other pair, each by display name or null. */
  opponents: (string | null)[];
  /** The author's side first ("21-17"). Null when the game was decided without a score (a pair retired). */
  score: string | null;
  /** The author's side won. */
  won: boolean;
};

export type FeedPost = {
  id: number;
  kind: PostKind;
  /** `held` and `hidden` only ever on the viewer's own. */
  state: "visible" | "held" | "hidden";
  /**
   * `profile: false`: the author's profile isn't open to this viewer (a post
   * shared with everyone by someone outside the viewer's clubs whose profile
   * is for their clubs only), so the app shows the name without a link.
   * Left out: it is open.
   */
  author: { publicId: string; displayName: string; avatarUrl: string | null; profile?: false };
  club: { slug: string; name: string };
  /** Who the author shared it with (0038): "club" or "everyone". */
  visibility: SocialVisibility;
  body: string | null;
  match?: FeedMatch;
  /** A rank-up post: the rank's place on the ladder (LADDER in @luvallplay/core/ranks). */
  rankIndex?: number;
  /** The first photo the viewer may see (an older app shows only this one). */
  photoUrl?: string;
  photoWidth?: number | null;
  photoHeight?: number | null;
  /**
   * Every photo the viewer may see, in the author's order, when there are two or more (C8, the carousel): only
   * approved ones, so a photo still waiting, refused, hidden or deleted is not in it. `photoUrl` is its first.
   */
  photos?: ShownPhoto[];
  /** The viewer's own post: how many of its photos are still waiting for the image check or an admin. Left out: none. */
  photosWaiting?: number;
  kudos: number;
  kudosByMe: boolean;
  /** Up to two other people who gave kudos that count for the viewer, newest first (the line under the post). */
  kudosBy?: string[];
  /** The viewer's own reaction (C8a) when they gave one; `kudos` is the total of every type. */
  myReaction?: Reaction;
  /** How many of each type count for the viewer (only types given); left out when there are none. */
  reactions?: Partial<Record<Reaction, number>>;
  comments: number;
  createdAt: string;
  /** Its author changed the words after posting (C6). Left out when never. */
  edited?: true;
  mine: boolean;
  /** The people tagged in the post's words that this viewer may see (lib/social/tags.ts); left out when there are none. */
  tags?: ReadTag[];
  /** The preview of the link in its words (C8c): only on a visible post, never on a held or hidden one. Left out: none. */
  link?: LinkPreview;
};

export type FeedPage = { posts: FeedPost[]; next: FeedCursor | null };

/** Which posts the feed lists: "all" (the default), or only those in the viewer's own clubs ("club"). */
export type FeedScope = "all" | "club";

export const FEED_PAGE = 20;
export const FEED_PAGE_MAX = 50;

const STAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$/;
const EMPTY: FeedPage = { posts: [], next: null };

function validCursor(c: unknown): c is FeedCursor {
  const v = c as Partial<FeedCursor> | null;
  return !!v && typeof v.before === "string" && STAMP.test(v.before) && !Number.isNaN(Date.parse(v.before)) && typeof v.beforeId === "number" && Number.isSafeInteger(v.beforeId) && v.beforeId >= 1;
}

const pageSize = (limit: unknown) => (typeof limit === "number" && Number.isInteger(limit) && limit >= 1 ? Math.min(limit, FEED_PAGE_MAX) : FEED_PAGE);

/** The names, among these accounts, that the viewer may see (the profile gate, asked once). */
export async function visibleNames(db: Db, viewerId: number, playerIds: number[], env: Env): Promise<Map<number, string>> {
  const names = new Map<number, string>();
  if (playerIds.length === 0) return names;
  const { rows } = await db.query(
    `SELECT sp.player_id, sp.display_name
     FROM social_profiles sp
     JOIN players p ON p.id = sp.player_id AND p.deleted_at IS NULL
     WHERE sp.player_id = ANY($2::int[]) AND ${profileVisibleSql("$1", "$3")}`,
    [viewerId, playerIds, socialClubsParam(env)],
  );
  for (const r of rows) names.set(Number(r.player_id), String(r.display_name));
  return names;
}

type Side = "posting" | "accepting";
type MatchRow = { id: number; posting: number[]; accepting: number[]; scorePosting: number | null; scoreAccepting: number | null; retiredBy: Side | null };

/** The matches behind a page's match posts, by challenge id. */
async function matches(db: Db, ids: number[]): Promise<Map<number, MatchRow>> {
  const out = new Map<number, MatchRow>();
  if (ids.length === 0) return out;
  const { rows } = await db.query(
    `SELECT id, p1, p2, a1, a2, score_posting, score_accepting, retired_by FROM arena_challenges WHERE id = ANY($1::int[]) AND status = 'completed'`,
    [ids],
  );
  // A singles game's row names its one player twice (p2 = p1, a2 = a1): each person once.
  const people = (...v: unknown[]) => [...new Set(v.filter((x) => x !== null && x !== undefined).map(Number))];
  for (const r of rows) {
    out.set(Number(r.id), {
      id: Number(r.id),
      posting: people(r.p1, r.p2),
      accepting: people(r.a1, r.a2),
      scorePosting: r.score_posting === null ? null : Number(r.score_posting),
      scoreAccepting: r.score_accepting === null ? null : Number(r.score_accepting),
      retiredBy: r.retired_by === "posting" || r.retired_by === "accepting" ? r.retired_by : null,
    });
  }
  return out;
}

function matchOf(m: MatchRow, side: Side, authorId: number, names: Map<number, string>): FeedMatch {
  const mine = side === "posting" ? m.posting : m.accepting;
  const theirs = side === "posting" ? m.accepting : m.posting;
  const [own, other] = side === "posting" ? [m.scorePosting, m.scoreAccepting] : [m.scoreAccepting, m.scorePosting];
  const scored = m.retiredBy === null && own !== null && other !== null;
  const partner = mine.find((id) => id !== authorId);
  return {
    partner: partner === undefined ? null : (names.get(partner) ?? null),
    opponents: theirs.map((id) => names.get(id) ?? null),
    score: scored ? `${own}-${other}` : null,
    won: m.retiredBy !== null ? m.retiredBy !== side : scored && own! > other!,
  };
}

/**
 * One page of posts. `source` is the extra condition that picks the list
 * (the feed, one club's space, or one author's posts); it may use $1 (the
 * viewer), $2 (the viewer's clubs) and $6 (its own argument).
 */
async function page(db: Db, viewerId: number, clubIds: number[], env: Env, source: string, sourceArg: unknown, cursor: FeedCursor | null, limit: number): Promise<FeedPage> {
  const { rows } = await db.query(
    `SELECT p.id, p.kind, p.state, p.body, p.ref_key, p.author_id, p.club_id, p.visibility, p.created_at, (p.edited_at IS NOT NULL) AS edited,
            CASE WHEN p.state = 'visible' THEN p.link_preview END AS link_preview,
            to_char(p.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS stamp,
            sp.public_id, sp.display_name, ${pictureSql("a")} AS picture, t.slug, t.name,
            ph.display_url AS photo_url, ph.width AS photo_width, ph.height AS photo_height,
            (SELECT count(*)::int FROM social_kudos k WHERE k.post_id = p.id AND ${kudosCountedSql("$1")}) AS kudos,
            (SELECT k.reaction FROM social_kudos k WHERE k.post_id = p.id AND k.player_id = $1) AS my_reaction,
            (SELECT count(*)::int FROM social_comments c WHERE c.post_id = p.id AND ${commentVisibleSql("$1")}) AS comments
     FROM social_posts p
     JOIN players a ON a.id = p.author_id AND a.deleted_at IS NULL
     JOIN social_profiles sp ON sp.player_id = p.author_id
     JOIN tenants t ON t.id = p.club_id
     ${postPhotoJoinSql("p", "ph", "$1")}
     WHERE ${source}
       AND ${cursor ? `(p.created_at, p.id) < ($4::timestamptz, $5::bigint)` : `($4::timestamptz IS NULL AND $5::bigint IS NULL)`}
       AND ${postVisibleSql("$1", "$2", "$3")}
     ORDER BY p.created_at DESC, p.id DESC
     LIMIT ${limit + 1}`,
    [viewerId, clubIds, socialClubsParam(env), cursor?.before ?? null, cursor?.beforeId ?? null, sourceArg],
  );
  const shown = rows.slice(0, limit);

  // The matches and the names of everyone in them, each asked once for the page.
  const refs = new Map<number, { challengeId: number; side: Side }>();
  for (const r of shown) {
    const m = r.kind === "match" ? MATCH_REF.exec(String(r.ref_key)) : null;
    if (m) refs.set(Number(r.id), { challengeId: Number(m[1]), side: m[2] as Side });
  }
  const played = await matches(db, [...new Set([...refs.values()].map((x) => x.challengeId))]);
  // Authors met only through a post shared with everyone (none of the viewer's clubs is the post's): is their profile
  // open to the viewer? Asked with the players in the page's matches, through the same profile gate, once.
  const strangers = shown.filter((r) => r.visibility === "everyone" && Number(r.author_id) !== viewerId && !clubIds.includes(Number(r.club_id))).map((r) => Number(r.author_id));
  const names = await visibleNames(db, viewerId, [...new Set([...[...played.values()].flatMap((m) => [...m.posting, ...m.accepting]), ...strangers])], env);
  const closed = new Set(strangers.filter((id) => !names.has(id)));

  // The two newest other people who gave kudos that count for the viewer, for the line under each post: one query for
  // the page (its own, so the page's query above stays a walk of its index with no sort).
  const kudosBy = new Map<number, string[]>();
  const reactions = new Map<number, Record<string, number>>();
  if (shown.length) {
    const named = await db.query(
      `SELECT post_id, display_name FROM (
         SELECT k.post_id, ksp.display_name, row_number() OVER (PARTITION BY k.post_id ORDER BY k.created_at DESC, k.player_id DESC) AS n
         FROM social_kudos k JOIN social_profiles ksp ON ksp.player_id = k.player_id
         WHERE k.post_id = ANY($2::bigint[]) AND k.player_id <> $1 AND ${kudosCountedSql("$1")}) x
       WHERE n <= 2 ORDER BY post_id, n`,
      [viewerId, shown.map((r) => Number(r.id))],
    );
    for (const r of named.rows) kudosBy.set(Number(r.post_id), [...(kudosBy.get(Number(r.post_id)) ?? []), String(r.display_name)]);
    // How many of each reaction type count for the viewer (C8a), the same rows as the count: one query for the page too.
    const counted = await db.query(
      `SELECT k.post_id, k.reaction, count(*)::int AS n FROM social_kudos k
       WHERE k.post_id = ANY($2::bigint[]) AND ${kudosCountedSql("$1")} GROUP BY k.post_id, k.reaction`,
      [viewerId, shown.map((r) => Number(r.id))],
    );
    for (const r of counted.rows) reactions.set(Number(r.post_id), { ...reactions.get(Number(r.post_id)), [String(r.reaction)]: Number(r.n) });
  }

  // The tags in the page's posts, read for this viewer once for the page.
  const tagged = await attachTags(db, viewerId, { postIds: shown.map((r) => Number(r.id)) }, { env });
  // The carousel's photos (C8) of the page's photo posts, read for this viewer once for the page; and, on the viewer's
  // own, how many photos still wait for a check.
  const photoPosts = shown.filter((r) => r.kind === "photo").map((r) => Number(r.id));
  const morePhotos = await morePostPhotos(db, viewerId, photoPosts);
  const waiting = await waitingPostPhotos(db, viewerId, shown.filter((r) => r.kind === "photo" && Number(r.author_id) === viewerId).map((r) => Number(r.id)));
  const posts: FeedPost[] = [];
  for (const r of shown) {
    const id = Number(r.id);
    const authorId = Number(r.author_id);
    const post: FeedPost = {
      id,
      kind: r.kind as PostKind,
      state: r.state as FeedPost["state"],
      author: { publicId: String(r.public_id), displayName: String(r.display_name), avatarUrl: socialPicture(r.picture), ...(closed.has(authorId) ? { profile: false as const } : {}) },
      club: { slug: String(r.slug), name: String(r.name) },
      visibility: r.visibility === "everyone" ? "everyone" : "club",
      body: r.body === null ? null : String(r.body),
      kudos: Number(r.kudos),
      kudosByMe: r.my_reaction !== null && r.my_reaction !== undefined,
      ...(kudosBy.has(id) ? { kudosBy: kudosBy.get(id) } : {}),
      ...(r.my_reaction !== null && r.my_reaction !== undefined ? { myReaction: readReaction(r.my_reaction) } : {}),
      ...(reactions.has(id) ? { reactions: readReactionCounts(reactions.get(id)) } : {}),
      comments: Number(r.comments),
      createdAt: new Date(r.created_at as string | Date).toISOString(),
      mine: authorId === viewerId,
      ...(r.edited === true ? { edited: true as const } : {}),
    };
    if (r.kind === "match") {
      const ref = refs.get(id);
      const m = ref ? played.get(ref.challengeId) : undefined;
      // The match changed between the two reads: the post is not shown this time.
      if (!ref || !m) continue;
      post.match = matchOf(m, ref.side, authorId, names);
    }
    if (r.kind === "rank_up") {
      const rank = /^rank:(\d{1,3})$/.exec(String(r.ref_key));
      if (rank) post.rankIndex = Number(rank[1]);
    }
    // Its photos the viewer may see, in order: the first (the page's join) and the carousel's (C8). The first that
    // shows is `photoUrl`, for apps that show one photo; with two or more, `photos` lists them all.
    const shownPhotos: ShownPhoto[] = [
      ...(r.photo_url !== null ? [{ url: String(r.photo_url), width: r.photo_width === null ? null : Number(r.photo_width), height: r.photo_height === null ? null : Number(r.photo_height) }] : []),
      ...(morePhotos.get(id) ?? []),
    ];
    if (shownPhotos[0]) {
      post.photoUrl = shownPhotos[0].url;
      post.photoWidth = shownPhotos[0].width;
      post.photoHeight = shownPhotos[0].height;
      if (shownPhotos.length > 1) post.photos = shownPhotos;
    }
    if (waiting.has(id)) post.photosWaiting = waiting.get(id);
    const tags = tagged.get(`post:${id}`);
    if (tags) post.tags = tags;
    const link = r.state === "visible" ? shownPreview(r.link_preview) : null;
    if (link) post.link = link;
    posts.push(post);
  }
  const last = shown[shown.length - 1];
  return { posts, next: rows.length > limit && last ? { before: String(last.stamp), beforeId: Number(last.id) } : null };
}

/**
 * The viewer's feed, newest first. Pass the previous page's `next` as
 * `cursor` for the page after it; `next` is null on the last page. Someone
 * who may not use Social, and a cursor that isn't one, get an empty page.
 *
 * `scope` (Community, 0038): "all" (the default) is everything above, posts
 * shared with everyone from every club included; "club" (the app's "My club"
 * filter) is only the posts in the viewer's own clubs' spaces: no follows
 * from elsewhere, nothing from other clubs.
 *
 * `clubs` (club ids) narrows the feed to posts in those clubs' spaces, for
 * Home's Community card when it is filtered to the club. It only ever
 * narrows: a club where the viewer has no Social is dropped, so it gives an
 * empty page exactly as a club with no posts does (and an empty list gives
 * an empty page, never the whole feed). With `clubs`, `scope` changes nothing.
 */
export async function feed(
  db: Db,
  viewerId: number,
  cursor?: FeedCursor | null,
  limit: number = FEED_PAGE,
  { env = process.env, clubs, scope = "all" }: { env?: Env; clubs?: number[]; scope?: FeedScope } = {},
): Promise<FeedPage> {
  if (cursor !== undefined && cursor !== null && !validCursor(cursor)) return EMPTY;
  if (scope !== "all" && scope !== "club") return EMPTY;
  const access = await socialAccess(db, viewerId, env);
  if (!access.ok) return EMPTY;
  if (clubs !== undefined) {
    const only = access.clubIds.filter((id) => clubs.includes(id));
    if (only.length === 0) return EMPTY;
    return page(db, viewerId, access.clubIds, env, `p.club_id = ANY($6::int[])`, only, cursor ?? null, pageSize(limit));
  }
  if (scope === "club") return page(db, viewerId, access.clubIds, env, `($6::int IS NULL AND p.club_id = ANY($2::int[]))`, null, cursor ?? null, pageSize(limit));
  return page(
    db,
    viewerId,
    access.clubIds,
    env,
    `($6::int IS NULL AND (p.club_id = ANY($2::int[]) OR p.author_id = $1 OR p.visibility = 'everyone' OR p.author_id IN (SELECT f.followee_id FROM social_follows f WHERE f.follower_id = $1)))`,
    null,
    cursor ?? null,
    pageSize(limit),
  );
}

/**
 * One person's posts, for their profile: the same rule and the same shape as
 * the feed. `not_found` for a profile the viewer can't see, exactly as for a
 * public id nobody has.
 */
export async function profilePosts(db: Db, viewerId: number, publicId: unknown, cursor?: FeedCursor | null, limit: number = FEED_PAGE, { env = process.env }: { env?: Env } = {}): Promise<Result<FeedPage, "not_found">> {
  const access = await socialAccess(db, viewerId, env);
  if (!access.ok) return err("not_found");
  const profile = await loadVisibleProfile(db, viewerId, publicId, env);
  if (!profile) return err("not_found");
  if (cursor !== undefined && cursor !== null && !validCursor(cursor)) return ok(EMPTY);
  return ok(await page(db, viewerId, access.clubIds, env, `p.author_id = $6::int`, profile.playerId, cursor ?? null, pageSize(limit)));
}

/**
 * One post, for its own page: the same rule and the same shape as the feed.
 * `not_found` for a post the viewer can't see (held, hidden or removed when
 * it isn't theirs, another club's, a blocked or suspended author, a deleted
 * account, a match no longer completed), exactly as for an id nobody has.
 */
export async function onePost(db: Db, viewerId: number, postId: unknown, { env = process.env }: { env?: Env } = {}): Promise<Result<FeedPost, "not_found">> {
  if (typeof postId !== "number" || !Number.isSafeInteger(postId) || postId < 1) return err("not_found");
  const access = await socialAccess(db, viewerId, env);
  if (!access.ok) return err("not_found");
  const { posts } = await page(db, viewerId, access.clubIds, env, `p.id = $6::bigint`, postId, null, 1);
  return posts[0] ? ok(posts[0]) : err("not_found");
}
