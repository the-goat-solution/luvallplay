// Social's data: account endpoints (a person's Social spans their clubs), so
// they go to the home API host, as Settings' account calls do. Nothing here
// is saved on the device for offline use (lib/offline.ts saves only what it
// names): other people's posts stay on the server.
//
// Without access every social.* call answers 404 module_off: social.me's
// answer is what decides whether anything of Social shows.
import { useEffect, useState, useSyncExternalStore } from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { API_PREFIX } from "@luvallplay/api/routes";
import { api, HOME_HOST, storage, store } from "../../app.ts";
import { useClubConfigStates, useClubs, useSession, useWho } from "../../hooks.tsx";
import { feedClubParam, feedQuery, kudosStateAfter, parseScope, postVisibilityField, socialState, withComments, withKudos, withoutAuthor, withoutPost, type FeedPage, type FeedPages, type FeedScope, type Post, type PostVisibility, type ReportReason, type SocialState } from "./logic.ts";
import type { Reaction } from "@luvallplay/core/social";

const statusOf = (err: unknown) => (err as { status?: number } | null)?.status ?? 0;
const noRetryOn = (codes: number[]) => (count: number, err: unknown) => !codes.includes(statusOf(err)) && count < 2;

/**
 * The person's Social: whether they have it, their profile and clubs. Asked
 * only when one of their clubs has Social on (its config lists the module),
 * so nobody else's app ever calls a Social endpoint. If the clubs or a
 * club's config can't be read (and no other club is known to have Social),
 * the state is "error" with a way to try again, never a skeleton for ever.
 */
export function useSocialMe() {
  const who = useWho();
  const clubsQuery = useClubs();
  const clubs = clubsQuery.data?.clubs ?? null;
  const { configs, failed, retry: retryConfigs } = useClubConfigStates(clubs);
  const anyClub = configs.some((c) => !!c?.modules.includes("social"));
  const known = clubs !== null && configs.every((c) => c !== null);
  const unreadable = (clubsQuery.isError && clubs === null) || failed;
  const query = useQuery({
    queryKey: ["social", who, "me"],
    queryFn: ({ signal }) => api.social.me({ signal }),
    enabled: !!who && anyClub,
    staleTime: 60_000,
    retry: noRetryOn([403, 404]),
  });
  const state: SocialState = !who ? "off" : anyClub ? socialState(query.data, query.error) : known ? "off" : unreadable ? "error" : "loading";
  const retry = () => {
    if (anyClub) void query.refetch();
    else if (clubs === null) void clubsQuery.refetch();
    else retryConfigs();
  };
  return { ...query, state, retry };
}

/**
 * A Social read answered 403 suspended (a moderator paused the person while
 * the page was open): social.me is asked again, so the page says so.
 */
function useNoticeSuspension(error: unknown) {
  const who = useWho();
  const qc = useQueryClient();
  const suspended = statusOf(error) === 403;
  useEffect(() => {
    if (suspended) void qc.invalidateQueries({ queryKey: ["social", who, "me"] });
  }, [suspended, qc, who]);
}

type Cursor = { before: string; beforeId: number } | null;
const pageQuery = (cursor: Cursor) => (cursor ? { before: cursor.before, beforeId: cursor.beforeId } : {});

// Community's filter (All or My club), kept on this device for each account (someone else signing in on the same
// phone starts at All). Here, in Social's own chunk, rather than in the app's store: Home's first screen carries none
// of it (the budget). Every screen showing it hears a change.
const scopeKey = (account: number) => `communityScope.${account}`;
const scopeListeners = new Set<() => void>();
const readScope = (account: number | null): FeedScope => (account === null ? "all" : parseScope(storage.get(scopeKey(account))));
/** Keeps the account's choice: "club" is stored, "all" (the default) is the absence of one. */
export function setFeedScope(account: number | null, scope: FeedScope): void {
  if (account === null || scope === readScope(account)) return;
  if (scope === "all") storage.remove(scopeKey(account));
  else storage.set(scopeKey(account), scope);
  for (const l of scopeListeners) l();
}
/** The signed-in account's choice of posts on this device: "all" (the default, and before the session is known) or "club". */
export function useFeedScope(): [FeedScope, (scope: FeedScope) => void] {
  const account = useSession().data?.player.id ?? null;
  const scope = useSyncExternalStore(
    (l) => {
      scopeListeners.add(l);
      return () => void scopeListeners.delete(l);
    },
    () => readScope(account),
  );
  return [scope, (next) => setFeedScope(account, next)];
}

/**
 * The feed, newest first, a page at a time. `scope` "club" keeps the person's own clubs' posts ("My club");
 * `clubs` narrows it to those clubs' spaces (the Home card, filtered to the club).
 */
export function useFeed(opts: { clubs?: readonly string[]; scope?: FeedScope; enabled?: boolean } = {}) {
  const who = useWho();
  const club = feedClubParam(opts.clubs);
  const scope = opts.scope ?? "all";
  const q = useInfiniteQuery({
    queryKey: ["social", who, "feed", club ?? "all", scope],
    queryFn: ({ signal, pageParam }) => api.social.feed({ ...pageQuery(pageParam), ...feedQuery(scope, club ?? undefined) }, { signal }),
    initialPageParam: null as Cursor,
    getNextPageParam: (last: FeedPage) => last.next,
    enabled: !!who && club !== null && opts.enabled !== false,
    staleTime: 30_000,
    retry: noRetryOn([403, 404]),
  });
  useNoticeSuspension(q.error);
  return q;
}

/** One person's posts. */
export function usePersonPosts(id: string, enabled = true) {
  const who = useWho();
  const q = useInfiniteQuery({
    queryKey: ["social", who, "person-posts", id],
    queryFn: ({ signal, pageParam }) => api.social.personPosts({ id }, pageQuery(pageParam), { signal }),
    initialPageParam: null as Cursor,
    getNextPageParam: (last: FeedPage) => last.next,
    enabled: !!who && enabled,
    retry: noRetryOn([403, 404]),
  });
  useNoticeSuspension(q.error);
  return q;
}

export function usePerson(id: string, enabled = true) {
  const who = useWho();
  const q = useQuery({
    queryKey: ["social", who, "person", id],
    queryFn: ({ signal }) => api.social.profile({ id }, { signal }).then((r) => r.profile),
    enabled: !!who && enabled,
    retry: noRetryOn([403, 404]),
  });
  useNoticeSuspension(q.error);
  return q;
}

/** One post, for its own page (/community/posts/<id>). */
export function useOnePost(id: number, enabled = true) {
  const who = useWho();
  const q = useQuery({
    queryKey: ["social", who, "post", id],
    queryFn: ({ signal }) => api.social.getPost({ id }, { signal }).then((r) => r.post),
    enabled: !!who && enabled,
    retry: noRetryOn([403, 404]),
  });
  useNoticeSuspension(q.error);
  return q;
}

export function useComments(postId: number, enabled: boolean) {
  const who = useWho();
  const q = useQuery({
    queryKey: ["social", who, "comments", postId],
    queryFn: ({ signal }) => api.social.comments({ id: postId }, { signal }).then((r) => r.comments),
    enabled: !!who && enabled,
    retry: noRetryOn([403, 404]),
  });
  useNoticeSuspension(q.error);
  return q;
}

/** Who gave kudos to a post (the list behind the line under it), read when it is opened. */
export function useKudosList(postId: number, enabled: boolean) {
  const who = useWho();
  const q = useQuery({
    queryKey: ["social", who, "kudos-list", postId],
    queryFn: ({ signal }) => api.social.kudosList({ id: postId }, { signal }),
    enabled: !!who && enabled,
    retry: noRetryOn([403, 404]),
  });
  useNoticeSuspension(q.error);
  return q;
}

export function useBlocked(enabled: boolean) {
  const who = useWho();
  return useQuery({
    queryKey: ["social", who, "blocks"],
    queryFn: ({ signal }) => api.moderation.blocks({ signal }).then((r) => r.blocked),
    enabled: !!who && enabled,
    retry: noRetryOn([403, 404]),
  });
}

const PAGES = ["feed", "person-posts"] as const;

/** Every page of posts this person has open (the feed, Home's card, profiles), and a post's own page. */
function updatePages(qc: QueryClient, who: string | null, f: (d: FeedPages | undefined) => FeedPages | undefined) {
  for (const kind of PAGES) qc.setQueriesData<FeedPages>({ queryKey: ["social", who, kind] }, f);
  // A post's own page holds one post: run it through the same change as a page of one.
  qc.setQueriesData<Post | null>({ queryKey: ["social", who, "post"] }, (p) => {
    if (!p) return p;
    const after = f({ pages: [{ posts: [p], next: null }], pageParams: [null] });
    return after?.pages[0]?.posts[0] ?? null;
  });
}

/** A short tap the hand can feel, where the phone can, unless the person asked for less motion. */
export function tapFeedback(): void {
  try {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    navigator.vibrate?.(12);
  } catch {
    // Not allowed here.
  }
}

/**
 * The composer's preview of the link being written (C8c): asked once the person stops typing, for a link the app
 * would preview at all (core normaliseLink). The server answers from its cache or fetches the page; `null` is "no
 * preview". Kept for the session, never retried (a page that didn't answer won't in a second either).
 */
export function useLinkPreview(url: string | null) {
  const who = useWho();
  return useQuery({
    queryKey: ["social", who, "link", url],
    queryFn: ({ signal }) => api.social.linkPreview({ url: url! }, { signal }).then((r) => r.preview),
    enabled: !!who && !!url,
    staleTime: 30 * 60_000,
    gcTime: 30 * 60_000,
    retry: false,
  });
}

export function useSocialActions() {
  const who = useWho();
  const qc = useQueryClient();
  const refreshAll = () => qc.invalidateQueries({ queryKey: ["social", who] });
  return {
    join: useMutation({
      mutationFn: (v: { displayName: string; visibility: "club" | "everyone"; adultConfirmed: boolean; rulesVersion: string }) => api.social.join(v),
      onSuccess: () => refreshAll(),
    }),
    updateProfile: useMutation({
      mutationFn: (v: { displayName?: string; bio?: string | null; visibility?: "club" | "everyone" }) => api.social.updateProfile(v),
      onSuccess: () => refreshAll(),
    }),
    post: useMutation({
      // Shared to the club unless `visibility` says everyone (the Arena's and the achievements' shares say nothing: their club).
      // `linkPreview: false`: the person removed the link's preview before posting (C8c).
      mutationFn: ({ visibility = "club", ...v }: { clubId: number; body: string | null; photoId?: number; photoIds?: number[]; visibility?: PostVisibility; linkPreview?: false }) => api.social.post({ ...v, ...postVisibilityField(visibility) }),
      onSuccess: () => qc.invalidateQueries({ queryKey: ["social", who, "feed"] }),
    }),
    deletePost: useMutation({
      mutationFn: (id: number) => api.social.deletePost({ id }),
      onSuccess: (_r, id) => {
        updatePages(qc, who, (d) => withoutPost(d, id));
        void qc.invalidateQueries({ queryKey: ["social", who, "feed"] });
      },
    }),
    // The reader's reaction (C8a): `to` is the type it becomes, or null to take it back (logic.ts reactionAfter). The type
    // is always sent, so a change of type is one PUT; the server tells the author only about a new reaction.
    kudos: useMutation({
      mutationFn: (v: { post: Post; to: Reaction | null }) => (v.to ? api.social.kudos({ id: v.post.id }, { reaction: v.to }) : api.social.unkudos({ id: v.post.id })),
      // Shown at once; a page loading meanwhile mustn't overwrite it, and a refusal puts it back as it was.
      onMutate: async ({ post, to }) => {
        if (to) tapFeedback();
        await Promise.all([...PAGES, "post"].map((kind) => qc.cancelQueries({ queryKey: ["social", who, kind] })));
        updatePages(qc, who, (d) => withKudos(d, post.id, kudosStateAfter(post, to)));
      },
      onSuccess: (k, { post }) => {
        updatePages(qc, who, (d) => withKudos(d, post.id, k));
        // The names under the post and its list changed with it: read them again the next time they are asked for.
        void qc.invalidateQueries({ queryKey: ["social", who, "kudos-list", post.id] });
      },
      onError: (_e, { post }) => updatePages(qc, who, (d) => withKudos(d, post.id, { kudos: post.kudos, kudosByMe: post.kudosByMe, ...(post.myReaction ? { myReaction: post.myReaction } : {}), ...(post.reactions ? { reactions: post.reactions } : {}) })),
    }),
    comment: useMutation({
      // `parentId`: a reply to that comment (the server hangs it under the top-level one).
      mutationFn: (v: { postId: number; body: string; parentId?: number }) => api.social.comment({ id: v.postId }, { body: v.body, ...(v.parentId === undefined ? {} : { parentId: v.parentId }) }),
      onSuccess: (_r, v) => {
        updatePages(qc, who, (d) => withComments(d, v.postId, 1));
        void qc.invalidateQueries({ queryKey: ["social", who, "comments", v.postId] });
      },
    }),
    // The author changes the words of their own comment or reply, or post (build sheet C6); every list is read again.
    editComment: useMutation({
      mutationFn: (v: { id: number; postId: number; body: string }) => api.social.editComment({ id: v.id }, { body: v.body }),
      onSuccess: () => refreshAll(),
    }),
    editPost: useMutation({
      // `linkPreview: false` removes the link's preview (the post's own menu, C8c); left out, the server keeps or renews it.
      mutationFn: (v: { id: number; body: string; linkPreview?: false }) => api.social.editPost({ id: v.id }, { body: v.body, ...(v.linkPreview === false ? { linkPreview: false } : {}) }),
      onSuccess: () => refreshAll(),
    }),
    deleteComment: useMutation({
      mutationFn: (v: { id: number; postId: number }) => api.social.deleteComment({ id: v.id }),
      onSuccess: (_r, v) => {
        updatePages(qc, who, (d) => withComments(d, v.postId, -1));
        void qc.invalidateQueries({ queryKey: ["social", who, "comments", v.postId] });
      },
    }),
    // The tagged person takes their own tag off a post, or off a comment on it.
    removeTag: useMutation({
      mutationFn: (v: { postId: number; commentId?: number }) => (v.commentId === undefined ? api.social.removePostTag({ id: v.postId }) : api.social.removeCommentTag({ id: v.commentId })),
      onSuccess: () => refreshAll(),
    }),
    follow: useMutation({
      mutationFn: (v: { id: string; on: boolean }) => (v.on ? api.social.follow({ id: v.id }) : api.social.unfollow({ id: v.id })),
      onSuccess: (_r, v) => {
        void qc.invalidateQueries({ queryKey: ["social", who, "person", v.id] });
        void qc.invalidateQueries({ queryKey: ["social", who, "feed"] });
      },
    }),
    report: useMutation({
      mutationFn: (v: { targetType: "post" | "comment" | "profile" | "tag" | "club_cover"; targetId: string | number; reason: ReportReason; details: string | null }) => api.moderation.report(v),
    }),
    // A moderator takes down someone else's post or comment (build sheet C7): through the review queue, so it can be undone.
    modRemove: useMutation({
      mutationFn: (v: { targetType: "post" | "comment"; targetId: number; reason: ReportReason; details: string | null }) => api.moderation.remove(v),
      onSuccess: () => refreshAll(),
    }),
    block: useMutation({
      mutationFn: (publicId: string) => api.moderation.block({ id: publicId }),
      onSuccess: (_r, publicId) => {
        updatePages(qc, who, (d) => withoutAuthor(d, publicId));
        void refreshAll();
      },
    }),
    unblock: useMutation({
      mutationFn: (publicId: string) => api.moderation.unblock({ id: publicId }),
      onSuccess: () => refreshAll(),
    }),
  };
}

/** A refusal's code (the API's error), for the words to show. */
export function codeOf(err: unknown): string | undefined {
  return (err as { code?: string } | null)?.code;
}

/** The time, a minute at a time: "5 min" ages while the screen is open. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

/**
 * A post's photo: prepared on the device (the display-size copy, the one file a post keeps), uploaded straight to the
 * photo store's social-photos folder through the handshake, then registered, which runs the image check. Resolves to
 * the photo's id and what the check said ("rejected" can't go in a post; "needs_review" holds the post for a moderator).
 */
export async function uploadPostPhoto(
  clubId: number,
  playerId: number,
  file: File,
  mode: "token" | "presigned",
  { signal, index = 0, onProgress }: { signal?: AbortSignal; index?: number; onProgress?: (percent: number) => void } = {},
): Promise<{ id: number; status: "approved" | "needs_review" | "rejected" }> {
  const [blob, { preparePhoto }] = await Promise.all([import("@vercel/blob/client"), import("../../lib/image-prep.ts")]);
  const prepared = await preparePhoto(file);
  signal?.throwIfAborted();
  const token = store.get().token;
  const upload = mode === "presigned" ? blob.uploadPresigned : blob.upload;
  const ext = prepared.display.type === "image/webp" ? "webp" : "jpg";
  // `index`: several photos chosen at once go up in the same millisecond, each to its own file.
  const sent = await upload(`social-photos/${playerId}/${Date.now()}-${index}.${ext}`, prepared.display, {
    access: "public",
    handleUploadUrl: `${HOME_HOST || window.location.origin}${API_PREFIX}/social/clubs/${clubId}/photos/upload`,
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    abortSignal: signal,
    ...(onProgress ? { onUploadProgress: ({ percentage }: { percentage: number }) => onProgress(Math.round(percentage)) } : {}),
  });
  return api.social.photoAdd({ clubId }, { url: sent.url, width: prepared.width, height: prepared.height, bytes: prepared.display.size }, { signal });
}
