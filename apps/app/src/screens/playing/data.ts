// How the person plays (build sheet item 1.1): what the server holds for them, and the one save. Private to the
// person: the server answers with their own rows only (apps/web/lib/player-profile). Loaded with the Welcome step and
// the My profile card, never on the first screen.
import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { BodyOf, ResponseOf } from "@luvallplay/api/contract";
import { format, type Vars } from "@luvallplay/i18n/format";
import { playerProfile, type PlayerProfileKey } from "@luvallplay/i18n/player-profile";
import { api } from "../../app.ts";
import { useLang, useWho } from "../../hooks.tsx";

export type Playing = ResponseOf<"account.playing">;
export type PlayingProfile = Playing["profiles"][number];
export type PlayT = (key: PlayerProfileKey, vars?: Vars) => string;

/** The words for this step and card, in the person's language. */
export function usePlayT(): PlayT {
  const lang = useLang();
  return useMemo(() => (key, vars) => format(playerProfile[lang][key], vars, lang), [lang]);
}

const playingKey = (who: unknown) => ["playing", who] as const;

export function usePlaying() {
  const who = useWho();
  return useQuery({ queryKey: playingKey(who), queryFn: ({ signal }) => api.account.playing({ signal }), enabled: !!who, staleTime: 30_000, retry: 1 });
}

/** Saves one sport's answers (a missing one is cleared); the list the server answers with replaces the stored one. */
export function useSavePlaying() {
  const who = useWho();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: BodyOf<"account.savePlaying">) => api.account.savePlaying(body),
    onSuccess: (data) => queryClient.setQueryData<Playing>(playingKey(who), data),
  });
}
