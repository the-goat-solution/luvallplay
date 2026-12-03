// The lineup's data (module `polls`, build sheet item 1.4): one poll's lineup
// and the four things people do with it (build, publish, take someone off,
// join). Who plays, the order of the waiting list and who moves up are the
// server's (packages/core/src/polls/lineup.ts); the section only shows what
// comes back. Loaded with the section (Lineup.tsx), never on the first screen.
import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { BodyOf, ResponseOf } from "@luvallplay/api/contract";
import { format } from "@luvallplay/i18n/format";
import { lineup, type LineupKey } from "@luvallplay/i18n/lineup";
import { useLang } from "../../hooks.tsx";
import { usePollsApi } from "./data.ts";

export type LineupData = ResponseOf<"polls.lineup">;
export type PollLineup = NonNullable<LineupData["lineup"]>;
export type LineupPerson = PollLineup["waiting"][number];
export type LineupT = (key: LineupKey, vars?: Record<string, string | number>) => string;

/** The lineup's own words in the person's language. */
export function useLineupT(): LineupT {
  const lang = useLang();
  return useMemo(() => (key, vars) => format(lineup[lang][key], vars, lang), [lang]);
}

export function usePollLineup(pollId: number) {
  const { slug, ready, api, who } = usePollsApi();
  return useQuery({
    queryKey: ["poll-lineup", slug, who, pollId],
    queryFn: ({ signal }) => api.polls.lineup({ club: slug, id: pollId }, { signal }),
    enabled: ready,
    staleTime: 15_000,
  });
}

export function useLineupActions(pollId: number) {
  const { slug, api, who } = usePollsApi();
  const queryClient = useQueryClient();
  const put = (data: LineupData) => queryClient.setQueryData(["poll-lineup", slug, who, pollId], data);
  const params = { club: slug, id: pollId };
  const build = useMutation({ mutationFn: (body: BodyOf<"polls.lineupBuild">) => api.polls.lineupBuild(params, body), onSuccess: put });
  const publish = useMutation({ mutationFn: () => api.polls.lineupPublish(params, {}), onSuccess: put });
  const withdraw = useMutation({ mutationFn: (playerId: number) => api.polls.lineupWithdraw(params, { playerId }), onSuccess: put });
  const join = useMutation({ mutationFn: () => api.polls.lineupJoin(params, {}), onSuccess: put });
  return { build, publish, withdraw, join };
}

export { DEFAULT_PER_COURT, defaultCourts, lineupErrorKey } from "./lineup-logic.ts";
