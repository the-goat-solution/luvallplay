// The calendar's pages' rows (the full calendar, a play day): each club's Me, the same queries Home uses (so they
// share the cache and the saved copy for offline), with the choices still waiting on this device shown over what
// each club last said. Apart from calendar-data.ts so that Home's first screen doesn't carry it.
import { useQueries } from "@tanstack/react-query";
import { apiForClub } from "../../app.ts";
import { useClubConfigs, useClubs, useMode, useWho, type Club } from "../../hooks.tsx";
import { calendarRows, type Loaded } from "./calendar-data.ts";
import { meKey, useQueue, withWaiting, type Me } from "./data.ts";

/**
 * The rows of every club (or of the one in `only`), and whether they're in. Only the clubs asked about count: one
 * club's failure doesn't make another club's day page an error. The list of clubs failing to load is a failure too
 * (not a skeleton for ever).
 */
export function useCalendarRows(only: string | null = null) {
  const who = useWho();
  const clubsQuery = useClubs();
  const clubs = clubsQuery.data?.clubs ?? null;
  const configs = useClubConfigs(clubs);
  const mode = useMode();
  const { waiting } = useQueue();
  const results = useQueries({
    queries: (clubs ?? []).map((c) => ({
      queryKey: meKey(c.slug, who),
      queryFn: ({ signal }: { signal: AbortSignal }) => apiForClub(c.apiBase).me.home({ club: c.slug }, { signal }),
      enabled: !!who,
      staleTime: 30_000,
    })),
  });
  const list = clubs ?? [];
  const asked = (c: Club) => !only || c.slug === only;
  const loaded: Loaded[] = list.flatMap((club, i) => (asked(club) && results[i]?.data ? [{ club, config: configs[i], me: withWaiting(results[i].data as Me, club.slug, waiting) }] : []));
  const clubsFailed = clubs === null && clubsQuery.isError;
  const mine = list.map((c, i) => [c, results[i]] as const).filter(([c]) => asked(c));
  return {
    clubs: list,
    rows: calendarRows(loaded, list.length > 1, mode),
    settled: clubsFailed || (clubs !== null && mine.every(([, r]) => r?.data || r?.isError)),
    failed: clubsFailed || mine.some(([, r]) => r?.isError && !r.data),
    retry: () => {
      if (clubsFailed) void clubsQuery.refetch();
      results.forEach((r) => r.isError && void r.refetch());
    },
  };
}
