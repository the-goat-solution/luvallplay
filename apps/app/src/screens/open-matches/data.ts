// Open matches' data (module `polls`, build sheet item 1.6): the club's games
// that need players, one game, and the four things a person does (post, join,
// leave, cancel). Whether a slot is free, who may join and what each tap does
// are the server's (apps/web/lib/open-matches); the screens only show what
// comes back. Every change puts the answer in the cache and refreshes the list.
// Loaded with the screens (lazy), never on the first screen.
import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { BodyOf, ResponseOf } from "@luvallplay/api/contract";
import { format, type Vars } from "@luvallplay/i18n/format";
import { openMatches, type OpenMatchesKey } from "@luvallplay/i18n/open-matches";
import { useLang } from "../../hooks.tsx";
import { usePollsApi } from "../polls/data.ts";

export type OpenMatchList = ResponseOf<"openMatches.list">;
export type OpenMatch = ResponseOf<"openMatches.get">["match"];
export type OpenT = (key: OpenMatchesKey, vars?: Vars) => string;

/** The open matches' words in the person's language. */
export function useOpenT(): OpenT {
  const lang = useLang();
  return useMemo(() => (key, vars) => format(openMatches[lang][key], vars, lang), [lang]);
}

export function useOpenMatches() {
  const { slug, ready, api, who } = usePollsApi();
  return useQuery({ queryKey: ["open-matches", slug, who], queryFn: ({ signal }) => api.openMatches.list({ club: slug }, { signal }), enabled: ready, staleTime: 15_000 });
}

export function useOpenMatch(id: number | null) {
  const { slug, ready, api, who } = usePollsApi();
  return useQuery({
    queryKey: ["open-match", slug, who, id],
    queryFn: ({ signal }) => api.openMatches.get({ club: slug, id: id as number }, { signal }),
    enabled: ready && id !== null,
    staleTime: 15_000,
    retry: (count, err) => count < 1 && (err as { status?: number } | null)?.status !== 404,
  });
}

export function useOpenMatchActions(id: number | null) {
  const { slug, api, who } = usePollsApi();
  const queryClient = useQueryClient();
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ["open-matches", slug, who] });
  const put = (data: ResponseOf<"openMatches.get">) => {
    queryClient.setQueryData(["open-match", slug, who, data.match.id], data);
    refresh();
  };
  // A refusal ("full", "cancelled") means the game changed under the person: read it again, so the page tells the truth.
  const reread = () => {
    if (id !== null) void queryClient.invalidateQueries({ queryKey: ["open-match", slug, who, id] });
    refresh();
  };
  const params = { club: slug, id: id as number };
  const join = useMutation({ mutationFn: () => api.openMatches.join(params, {}), onSuccess: put, onError: reread });
  const leave = useMutation({ mutationFn: () => api.openMatches.leave(params, {}), onSuccess: put, onError: reread });
  const cancel = useMutation({ mutationFn: () => api.openMatches.cancel(params, {}), onSuccess: put, onError: reread });
  const create = useMutation({ mutationFn: (body: BodyOf<"openMatches.create">) => api.openMatches.create({ club: slug }, body), onSuccess: put });
  return { join, leave, cancel, create };
}
