// Skill ratings' data (module `ratings`, build sheet item 2.2): the club's
// board, your own ratings and history, and another player's rating. All reads:
// a rating moves only when a verified result counts (the server's job), so the
// screens never change one. Nothing is asked of the server while the module is
// off for the club. Loaded with the screens (lazy), never on the first screen.
import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import type { ResponseOf } from "@luvallplay/api/contract";
import type { Vars } from "@luvallplay/i18n/format";
import { ratings, type RatingsKey } from "@luvallplay/i18n/ratings";
import { apiForClub } from "../../app.ts";
import { useCurrentClub, useWho } from "../../hooks.tsx";
import { useNs } from "../../lib/ns-words.ts";
import type { Discipline } from "./logic.ts";

export type RatingsBoard = ResponseOf<"ratings.board">;
export type BoardEntry = RatingsBoard["ranked"][number];
export type MyRatings = ResponseOf<"ratings.me">["ratings"][number];
export type RatingsT = (key: RatingsKey, vars?: Vars) => string;

/** The ratings' words in the person's language. */
export function useRatingsT(): RatingsT {
  return useNs("ratings", ratings);
}

/** The club whose ratings these are, and whether it has the module on (no request is made while it doesn't). */
export function useRatingsApi() {
  const who = useWho();
  const { current, slug, config } = useCurrentClub();
  const on = !!config && config.modules.includes("ratings");
  return { slug: slug as string, on, known: !!config, ready: !!who && !!slug && !!current && on, api: apiForClub(current?.apiBase), who };
}

/** A person's id or a club's refusal: no reason to ask a second time for a 403 or a 404. */
const retry = (count: number, err: unknown) => count < 1 && ![403, 404].includes((err as { status?: number } | null)?.status ?? 0);

/** The club's board; `sport` is the club's own when left out (Compete's Filters sheet asks for another of its sports). `scope`: a wider board (N1), for people who turned them on. */
export function useRatingsBoard(discipline: Discipline, sport?: string, on = true, scope: "club" | "city" | "country" | "world" = "club") {
  const { slug, ready, api, who } = useRatingsApi();
  return useQuery({
    queryKey: ["ratings", "board", slug, who, discipline, sport ?? "", scope],
    queryFn: ({ signal }) => api.ratings.board({ club: slug }, { discipline, ...(sport ? { sport } : {}), ...(scope !== "club" ? { scope } : {}) }, { signal }),
    enabled: ready && on,
    // A match that is validated moves the board within a minute (the job): look again when the screen is opened.
    staleTime: 30_000,
    placeholderData: keepPreviousData,
    retry,
  });
}

export function useMyRatings(enabled = true) {
  const { slug, ready, api, who } = useRatingsApi();
  return useQuery({
    queryKey: ["ratings", "me", slug, who],
    queryFn: ({ signal }) => api.ratings.me({ club: slug }, {}, { signal }),
    enabled: ready && enabled,
    staleTime: 30_000,
    retry,
  });
}

/** Your own weeks of one discipline, newest first, a page at a time (`nextBefore` is the cursor for older ones). */
export function useMyHistory(discipline: Discipline, enabled = true) {
  const { slug, ready, api, who } = useRatingsApi();
  return useInfiniteQuery({
    queryKey: ["ratings", "history", slug, who, discipline],
    queryFn: ({ signal, pageParam }) => api.ratings.history({ club: slug }, { discipline, ...(pageParam ? { before: pageParam } : {}) }, { signal }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextBefore,
    enabled: ready && enabled,
    staleTime: 30_000,
    retry,
  });
}

export function usePlayerRating(id: number | null, enabled = true) {
  const { slug, ready, api, who } = useRatingsApi();
  return useQuery({
    queryKey: ["ratings", "player", slug, who, id],
    queryFn: ({ signal }) => api.ratings.player({ club: slug, id: id as number }, {}, { signal }),
    enabled: ready && enabled && id !== null,
    staleTime: 30_000,
    retry,
  });
}
