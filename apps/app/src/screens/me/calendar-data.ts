// Every club's play days as the calendar's rows (Home's card, the full
// calendar page, a play day's page): each club's Me, the same queries Home
// uses (so they share the cache and the saved copy for offline), with the
// choices still waiting on this device shown over what each club last said.
import { useQueries } from "@tanstack/react-query";
import { apiForClub } from "../../app.ts";
import { useClubConfigs, useClubs, useMode, useWho, type Club, type ClubConfig } from "../../hooks.tsx";
import { mergeCalendars } from "../../lib/home.ts";
import type { Mode } from "../../lib/theme.ts";
import { meKey, useQueue, withWaiting, type Me, type PlayDay } from "./data.ts";

/**
 * One row of the calendar: a day, whose it is, the club's colour for its dot when there are several clubs (else
 * the page's own), and the club's time zone (its "today": a club a day ahead has already played its day).
 */
export type CalendarRow = { club: Club | null; day: PlayDay; casualPrice: number; colour?: string | null; timezone?: string };

type Loaded = { club: Club; config: ClubConfig | null; me: Me };

/** The clubs' days in one list, by day and time; `several`: each dot in its club's colour. */
export function calendarRows(shown: readonly Loaded[], several: boolean, mode: Mode): CalendarRow[] {
  return mergeCalendars(shown.map((l) => ({ club: l, calendar: l.me.calendar }))).map(({ club: l, item }) => ({
    club: l.club,
    day: item,
    casualPrice: l.me.casualPrice,
    colour: several ? (l.config?.theme[mode].primary ?? null) : null,
    timezone: l.config?.club.timezone,
  }));
}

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
