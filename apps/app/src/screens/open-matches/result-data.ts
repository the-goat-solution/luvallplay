// A game's recorded result (module `polls`, build sheet item 1.5): the result
// (if any) and what the person may enter, and the actions on it (enter,
// confirm, dispute, withdraw, settle). Whether a score is possible, who may
// confirm and what each tap does are the server's (apps/web/lib/match-results);
// the screen only shows what comes back. Loaded with the result card (lazy).
import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { BodyOf, ResponseOf } from "@luvallplay/api/contract";
import { format, type Vars } from "@luvallplay/i18n/format";
import { matchResults, type MatchResultsKey } from "@luvallplay/i18n/match-results";
import { useLang } from "../../hooks.tsx";
import { usePollsApi } from "../polls/data.ts";

export type ResultState = ResponseOf<"results.forMatch">;
export type MatchResult = NonNullable<ResultState["result"]>;
export type ResultT = (key: MatchResultsKey, vars?: Vars) => string;

/** The results' words in the person's language. */
export function useResultT(): ResultT {
  const lang = useLang();
  return useMemo(() => (key, vars) => format(matchResults[lang][key], vars, lang), [lang]);
}

export function useResultState(matchId: number) {
  const { slug, ready, api, who } = usePollsApi();
  return useQuery({
    queryKey: ["match-result", slug, who, matchId],
    queryFn: ({ signal }) => api.results.forMatch({ club: slug, id: matchId }, { signal }),
    enabled: ready,
    staleTime: 15_000,
  });
}

export function useResultActions(matchId: number) {
  const { slug, api, who } = usePollsApi();
  const queryClient = useQueryClient();
  const key = ["match-result", slug, who, matchId];
  // Every change answers with the result as it now is: put it in the cache, so the card shows it without another read.
  const put = (data: { result: MatchResult }) => {
    queryClient.setQueryData<ResultState>(key, (old) => ({ result: data.result, entry: null, blocked: old?.blocked ?? null }));
  };
  // A refusal means the result changed under the person (it was confirmed, withdrawn, someone else entered one): read it again.
  const reread = () => void queryClient.invalidateQueries({ queryKey: key });
  const params = (id: number) => ({ club: slug, id });
  const enter = useMutation({
    mutationFn: (body: BodyOf<"results.create">) => api.results.create({ club: slug, id: matchId }, body),
    onSuccess: put,
    onError: reread,
  });
  const confirm = useMutation({ mutationFn: (id: number) => api.results.confirm(params(id), {}), onSuccess: put, onError: reread });
  const dispute = useMutation({ mutationFn: (v: { id: number; note: string }) => api.results.dispute(params(v.id), { note: v.note.trim() || null }), onSuccess: put, onError: reread });
  const withdraw = useMutation({ mutationFn: (id: number) => api.results.withdraw(params(id), {}), onSuccess: put, onError: reread });
  const resolve = useMutation({ mutationFn: (v: { id: number; outcome: "validate" | "void" }) => api.results.resolve(params(v.id), { outcome: v.outcome }), onSuccess: put, onError: reread });
  return { enter, confirm, dispute, withdraw, resolve };
}
