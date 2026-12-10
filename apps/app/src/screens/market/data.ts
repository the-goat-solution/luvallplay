// The Marketplace's data: account endpoints (a person's Marketplace spans
// their clubs), so they go to the home API host, as Social's do. Nothing here
// is saved on the device for offline use (lib/offline.ts saves only what it
// names): other people's listings stay on the server.
//
// Without access every market.* call answers 404 module_off, so market.me is
// asked only when one of the person's clubs lists the Marketplace in its
// config's modules: people outside pilot clubs make no Marketplace request.
import { useEffect, useState } from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { API_PREFIX } from "@luvallplay/api/routes";
import { api, HOME_HOST, store } from "../../app.ts";
import { useClubConfigStates, useClubs, useSession, useWho } from "../../hooks.tsx";
import { marketState, SEARCH_DEBOUNCE_MS, type BrowsePage, type MarketState } from "./logic.ts";

const statusOf = (err: unknown) => (err as { status?: number } | null)?.status ?? 0;
const noRetryOn = (codes: number[]) => (count: number, err: unknown) => !codes.includes(statusOf(err)) && count < 2;

/** A refusal's code (the API's error), for the words to show. */
export function codeOf(err: unknown): string | undefined {
  return (err as { code?: string } | null)?.code;
}

/**
 * The person's Marketplace: access, membership, clubs, limits. Asked only
 * when one of their clubs has it on; if the clubs or a club's config can't
 * be read (and no other club is known to have it), "error" with a way to try
 * again, never a skeleton for ever.
 */
export function useMarketMe() {
  const who = useWho();
  const clubsQuery = useClubs();
  const clubs = clubsQuery.data?.clubs ?? null;
  const { configs, failed, retry: retryConfigs } = useClubConfigStates(clubs);
  const anyClub = configs.some((c) => !!c?.modules.includes("marketplace"));
  const known = clubs !== null && configs.every((c) => c !== null);
  const unreadable = (clubsQuery.isError && clubs === null) || failed;
  const query = useQuery({
    queryKey: ["market", who, "me"],
    queryFn: ({ signal }) => api.market.me({ signal }),
    enabled: !!who && anyClub,
    staleTime: 60_000,
    retry: noRetryOn([403, 404]),
  });
  const state: MarketState = !who ? "off" : anyClub ? marketState(query.data, query.error) : known ? "off" : unreadable ? "error" : "loading";
  const retry = () => {
    if (anyClub) void query.refetch();
    else if (clubs === null) void clubsQuery.refetch();
    else retryConfigs();
  };
  return { ...query, state, retry };
}

/** A read answered 403 suspended (a moderator paused the person while the page was open): market.me is asked again. */
function useNoticeSuspension(error: unknown) {
  const who = useWho();
  const qc = useQueryClient();
  const suspended = statusOf(error) === 403;
  useEffect(() => {
    if (suspended) void qc.invalidateQueries({ queryKey: ["market", who, "me"] });
  }, [suspended, qc, who]);
}

/**
 * `q` is the one search field: an item's name, a town and a price together
 * ("yonex auckland under 100"). `seller` is a member's Marketplace id: their
 * listings only (from a profile, or a Community person's page).
 */
export type BrowseFilters = { sport?: string; category?: string; q?: string; seller?: string };
type Cursor = BrowsePage["next"];

/**
 * A value that follows `value` once it has stopped changing for `ms`: give
 * it the search field's text, and pass what it answers to useBrowse, so one
 * request is made per pause in typing, not per key. Clearing the field is
 * followed at once.
 */
export function useDebounced<T>(value: T, ms: number = SEARCH_DEBOUNCE_MS): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    if (value === "" || value === undefined) {
      setSettled(value);
      return;
    }
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

/**
 * Listings in the person's Marketplace clubs, newest first, a page at a
 * time. Each page says what the search text was read as (`search`: words
 * and a price, or null), and each card what matched (`matched`). The page
 * before stays on screen while the next search loads.
 */
export function useBrowse(filters: BrowseFilters, enabled = true) {
  const who = useWho();
  const query = {
    ...(filters.sport ? { sport: filters.sport } : {}),
    ...(filters.category ? { category: filters.category } : {}),
    ...(filters.q ? { text: filters.q } : {}),
    ...(filters.seller ? { seller: filters.seller } : {}),
  };
  const q = useInfiniteQuery({
    queryKey: ["market", who, "browse", query],
    queryFn: ({ signal, pageParam }) => api.market.browse({ ...query, ...(pageParam ? { before: pageParam.before, beforeId: pageParam.beforeId } : {}) }, { signal }),
    initialPageParam: null as Cursor,
    getNextPageParam: (last: BrowsePage) => last.next,
    enabled: !!who && enabled,
    staleTime: 30_000,
    placeholderData: (previous) => previous,
    retry: noRetryOn([403, 404]),
  });
  useNoticeSuspension(q.error);
  return q;
}

/**
 * "My profile": the person's own listings in four groups (active, committed,
 * sold, expired; a sold one carries its trade), their ratings as seller and
 * as buyer, and the counts. One request.
 */
export function useMyProfile(enabled = true) {
  const who = useWho();
  const q = useQuery({
    queryKey: ["market", who, "profile"],
    queryFn: ({ signal }) => api.market.profile({ signal }),
    enabled: !!who && enabled,
    retry: noRetryOn([403, 404]),
  });
  useNoticeSuspension(q.error);
  return q;
}

/**
 * Another member's public Marketplace profile, by their Marketplace id (a
 * card's or a listing's `seller.publicId`, or a Community person's
 * `marketPublicId`): name, ratings as seller and as buyer, how many sales
 * they completed, and the first page of their listings for sale. 404 when
 * there is nobody the person may see (blocked either way included). More of
 * their listings: useBrowse({ seller: publicId }).
 */
export function useMember(publicId: string | null | undefined, enabled = true) {
  const who = useWho();
  const q = useQuery({
    queryKey: ["market", who, "member", publicId],
    queryFn: ({ signal }) => api.market.member({ publicId: publicId as string }, { signal }),
    enabled: !!who && !!publicId && enabled,
    staleTime: 30_000,
    retry: noRetryOn([403, 404]),
  });
  useNoticeSuspension(q.error);
  return q;
}

type RatingsPage = Awaited<ReturnType<typeof api.market.memberRatings>>;

/** A member's published ratings, newest first, a page at a time; `as` keeps those they got as the seller or as the buyer. */
export function useMemberRatings(publicId: string | null | undefined, as?: "seller" | "buyer", enabled = true) {
  const who = useWho();
  const q = useInfiniteQuery({
    queryKey: ["market", who, "member", publicId, "ratings", as ?? "all"],
    queryFn: ({ signal, pageParam }) =>
      api.market.memberRatings({ publicId: publicId as string }, { ...(as ? { as } : {}), ...(pageParam ? { before: pageParam.before, beforeId: pageParam.beforeId } : {}) }, { signal }),
    initialPageParam: null as RatingsPage["next"],
    getNextPageParam: (last: RatingsPage) => last.next,
    enabled: !!who && !!publicId && enabled,
    staleTime: 30_000,
    retry: noRetryOn([403, 404]),
  });
  useNoticeSuspension(q.error);
  return q;
}

/** The person's sales and purchases between members, newest first: each with their role, its status, and what they may do now. */
export function useTrades(enabled = true) {
  const who = useWho();
  const q = useQuery({
    queryKey: ["market", who, "trades"],
    queryFn: ({ signal }) => api.market.trades({ signal }).then((r) => r.trades),
    enabled: !!who && enabled,
    retry: noRetryOn([403, 404]),
  });
  useNoticeSuspension(q.error);
  return q;
}

/** One trade of the person's own (404 for anyone else's). A listing's own screen carries it too (`listing.trade`). */
export function useTrade(id: number | null | undefined, enabled = true) {
  const who = useWho();
  const q = useQuery({
    queryKey: ["market", who, "trade", id],
    queryFn: ({ signal }) => api.market.trade({ id: id as number }, { signal }).then((r) => r.trade),
    enabled: !!who && !!id && enabled,
    retry: noRetryOn([403, 404]),
  });
  useNoticeSuspension(q.error);
  return q;
}

export function useListing(id: number, enabled = true) {
  const who = useWho();
  const q = useQuery({
    queryKey: ["market", who, "listing", id],
    queryFn: ({ signal }) => api.market.listing({ id }, { signal }).then((r) => r.listing),
    enabled: !!who && enabled,
    retry: noRetryOn([403, 404]),
  });
  useNoticeSuspension(q.error);
  return q;
}

export function useQuestions(id: number, enabled = true) {
  const who = useWho();
  const q = useQuery({
    queryKey: ["market", who, "questions", id],
    queryFn: ({ signal }) => api.market.questions({ id }, { signal }).then((r) => r.questions),
    enabled: !!who && enabled,
    retry: noRetryOn([403, 404]),
  });
  useNoticeSuspension(q.error);
  return q;
}

export function useMine(enabled = true) {
  const who = useWho();
  const q = useQuery({
    queryKey: ["market", who, "mine"],
    queryFn: ({ signal }) => api.market.mine({ signal }).then((r) => r.listings),
    enabled: !!who && enabled,
    retry: noRetryOn([403, 404]),
  });
  useNoticeSuspension(q.error);
  return q;
}

export function useNotices(enabled = true) {
  const who = useWho();
  return useQuery({
    queryKey: ["market", who, "notices"],
    queryFn: ({ signal }) => api.market.notices({ signal }).then((r) => r.notices),
    enabled: !!who && enabled,
    staleTime: 30_000,
    retry: noRetryOn([403, 404]),
  });
}

export function useMarketActions() {
  const who = useWho();
  const qc = useQueryClient();
  const refresh = (...parts: unknown[]) => qc.invalidateQueries({ queryKey: ["market", who, ...parts] });
  const listingChanged = (id: number) => {
    void refresh("listing", id);
    void refresh("mine");
    void refresh("browse");
    void refresh("profile");
  };
  // A trade changed (confirmed, disputed, rated): its own answer is kept, and every screen that shows it asks again.
  type TradeAnswer = Awaited<ReturnType<typeof api.market.tradeConfirm>>;
  const tradeChanged = ({ trade }: TradeAnswer) => {
    qc.setQueryData(["market", who, "trade", trade.id], trade);
    void refresh("trades");
    void refresh("mine");
    void refresh("profile");
    void refresh("member");
    if (trade.listing) void refresh("listing", trade.listing.id);
  };
  // A refusal (too late, done already, cancelled meanwhile): what is on screen is stale, so it is asked again.
  const tradeStale = (tradeId: number) => {
    void refresh("trade", tradeId);
    void refresh("trades");
    void refresh("listing");
  };
  return {
    join: useMutation({
      mutationFn: (v: { adultConfirmed: boolean; rulesVersion: string; displayName?: string }) => api.market.join(v),
      onSuccess: () => refresh(),
    }),
    create: useMutation({
      mutationFn: (v: Parameters<typeof api.market.create>[0]) => api.market.create(v).then((r) => r.listing),
      onSuccess: () => {
        void refresh("mine");
        void refresh("browse");
      },
    }),
    update: useMutation({
      mutationFn: (v: { id: number; patch: Parameters<typeof api.market.update>[1] }) => api.market.update({ id: v.id }, v.patch).then((r) => r.listing),
      onSuccess: (listing) => {
        qc.setQueryData(["market", who, "listing", listing.id], listing);
        listingChanged(listing.id);
      },
    }),
    remove: useMutation({ mutationFn: (id: number) => api.market.remove({ id }), onSuccess: (_r, id) => listingChanged(id) }),
    renew: useMutation({ mutationFn: (id: number) => api.market.renew({ id }), onSuccess: (_r, id) => listingChanged(id) }),
    // The answer carries the trade a sale to a confirmed buyer opens (null for a sale with no buyer, and a club's).
    sold: useMutation({
      mutationFn: (id: number) => api.market.sold({ id }),
      onSuccess: (_r, id) => {
        listingChanged(id);
        void refresh("trades");
      },
    }),
    /** The buyer: "I received it". The trade is complete and both may rate. */
    // These four are tried even when the phone says it is offline: a press that waits silently for a connection reads as
    // a button that does nothing. Offline they fail at once, and the screen says nothing was changed.
    tradeConfirm: useMutation({ networkMode: "always", mutationFn: (tradeId: number) => api.market.tradeConfirm({ id: tradeId }), onSuccess: tradeChanged, onError: (_e, id) => tradeStale(id) }),
    /** The buyer: "this didn't happen". No rating either way; the seller is told. */
    tradeDispute: useMutation({ networkMode: "always", mutationFn: (tradeId: number) => api.market.tradeDispute({ id: tradeId }), onSuccess: tradeChanged, onError: (_e, id) => tradeStale(id) }),
    /** Rate the other person of a completed trade: 1 to 5 stars, a short comment or none. Once; the same again is fine. */
    rate: useMutation({
      networkMode: "always",
      mutationFn: (v: { tradeId: number; stars: number; comment?: string | null }) => api.market.tradeRate({ id: v.tradeId }, { stars: v.stars, ...(v.comment ? { comment: v.comment } : {}) }),
      onSuccess: tradeChanged,
      onError: (_e, v) => tradeStale(v.tradeId),
    }),
    /** Change one's own rating while it may be (`myRating.editableUntil`): before the other person rates, within a day. */
    rateEdit: useMutation({
      networkMode: "always",
      mutationFn: (v: { tradeId: number; stars: number; comment?: string | null }) => api.market.tradeRateEdit({ id: v.tradeId }, { stars: v.stars, comment: v.comment ? v.comment : null }),
      onSuccess: tradeChanged,
      onError: (_e, v) => tradeStale(v.tradeId),
    }),
    ask: useMutation({
      mutationFn: (v: { listingId: number; body: string }) => api.market.ask({ id: v.listingId }, { body: v.body }),
      onSuccess: (_r, v) => refresh("questions", v.listingId),
    }),
    answer: useMutation({
      mutationFn: (v: { questionId: number; listingId: number; body: string }) => api.market.answer({ id: v.questionId }, { body: v.body }),
      onSuccess: (_r, v) => {
        void refresh("questions", v.listingId);
        void refresh("mine");
      },
    }),
    commit: useMutation({
      // The commit screen says it first: if the seller accepts, the two get each other's email address.
      mutationFn: (v: { listingId: number; termsVersion: number }) => api.market.commit({ id: v.listingId }, { termsVersion: v.termsVersion, consentToShareEmail: true }),
      onSuccess: (_r, v) => listingChanged(v.listingId),
      onError: (_e, v) => listingChanged(v.listingId),
    }),
    withdraw: useMutation({
      mutationFn: (v: { commitmentId: number; listingId: number }) => api.market.withdraw({ id: v.commitmentId }),
      onSuccess: (_r, v) => listingChanged(v.listingId),
    }),
    confirm: useMutation({
      mutationFn: (v: { commitmentId: number; listingId: number }) => api.market.confirm({ id: v.commitmentId }),
      onSettled: (_r, _e, v) => listingChanged(v.listingId),
    }),
    decline: useMutation({
      mutationFn: (v: { commitmentId: number; listingId: number }) => api.market.decline({ id: v.commitmentId }),
      onSettled: (_r, _e, v) => listingChanged(v.listingId),
    }),
    release: useMutation({ mutationFn: (listingId: number) => api.market.release({ id: listingId }), onSettled: (_r, _e, id) => listingChanged(id) }),
    contact: useMutation({ mutationFn: (listingId: number) => api.market.contact({ id: listingId }) }),
    report: useMutation({
      mutationFn: (v: { targetType: "listing" | "question" | "answer" | "trade_rating"; targetId: number; reason: string; details: string | null }) => api.moderation.report(v),
    }),
    block: useMutation({
      mutationFn: (publicId: string) => api.moderation.block({ id: publicId }),
      onSuccess: () => refresh(),
    }),
    noticeRead: useMutation({ mutationFn: (id: number) => api.market.noticeRead({ id }), onSuccess: () => refresh("notices") }),
  };
}

/**
 * One listing photo, from the phone to the listing: prepared on the device
 * (a display copy, drawn afresh so no location goes with it), uploaded
 * straight to the photo store through market.photoUpload's handshake (into
 * market-photos/<you>/), then registered with market.photoAdd, which runs the
 * image check. Resolves to the photo's id, its status and the stored file's
 * address (the form's preview, kept in the draft). `signal` stops it (the
 * form's Cancel, and its time limit): the upload and the check both.
 */
export function useListingPhotoUpload() {
  const session = useSession();
  return async (file: File, opts: { clubId: number; index: number; presigned: boolean; signal?: AbortSignal }): Promise<{ id: number; status: "approved" | "needs_review" | "rejected"; url: string }> => {
    const playerId = session.data?.player.id;
    if (!playerId) throw new Error("no session");
    const [blob, { prepareListingPhoto }] = await Promise.all([import("@vercel/blob/client"), import("../../lib/image-prep.ts")]);
    const prepared = await prepareListingPhoto(file);
    opts.signal?.throwIfAborted();
    const token = store.get().token;
    const upload = opts.presigned ? blob.uploadPresigned : blob.upload;
    const ext = prepared.blob.type === "image/webp" ? "webp" : "jpg";
    const stored = await upload(`market-photos/${playerId}/${Date.now()}-${opts.index}.${ext}`, prepared.blob, {
      access: "public",
      handleUploadUrl: `${HOME_HOST || window.location.origin}${API_PREFIX}/market/clubs/${opts.clubId}/photos/upload`,
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      abortSignal: opts.signal,
    });
    const r = await api.market.photoAdd({ clubId: opts.clubId }, { url: stored.url, width: prepared.width, height: prepared.height, bytes: prepared.blob.size }, { signal: opts.signal });
    return { id: r.id, status: r.status, url: stored.url };
  };
}
