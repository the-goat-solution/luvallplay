// The whole club directory, for searching. It is small (only clubs that chose to be listed), so all of it is read and
// distances, sports and cities are worked out here. Used by Find a club (FindClubs.tsx) and the Clubs tab's own search.
import { useEffect } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { api } from "../../app.ts";
import { withClubApis } from "../../lib/club-apis.ts";
import { useWho } from "../../hooks.tsx";

export const DIRECTORY_PAGE = 30;
/** Past this many pages the typed words are also asked of the server (FindClubs.tsx). */
const MOST_PAGES = 10;

export function useEveryClub(wanted = true) {
  const who = useWho();
  const query = useInfiniteQuery({
    queryKey: ["club-directory", who, "every"],
    enabled: !!who && wanted,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam, signal }) => withClubApis(await api.clubs.directory({ limit: DIRECTORY_PAGE, cursor: pageParam }, { signal })),
    getNextPageParam: (last, pages) => (pages.length < MOST_PAGES ? (last.nextCursor ?? undefined) : undefined),
    staleTime: 60_000,
  });
  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = query;
  useEffect(() => {
    if (wanted && hasNextPage && !isFetchingNextPage && !isFetchNextPageError) void fetchNextPage();
  }, [wanted, hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage]);
  return {
    clubs: query.data?.pages.flatMap((p) => p.clubs) ?? [],
    loaded: !!query.data,
    /** Nothing could be read at all. */
    failed: query.isError && !query.data,
    /** Some was read, then a later page failed: what is shown is not all of them. */
    cut: isFetchNextPageError,
    /** More is on its way. */
    reading: hasNextPage && !isFetchNextPageError,
    capped: query.data?.pages.length === MOST_PAGES && !!query.data.pages[MOST_PAGES - 1].nextCursor,
    retry: () => void (isFetchNextPageError ? fetchNextPage() : query.refetch()),
  };
}
