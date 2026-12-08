// The Arena's data: the board, refreshed every 5 seconds while the tab is
// on screen (as on the website; TanStack pauses it in the background and
// refreshes on return), and one action at a time, which answers with the
// fresh board. A refused action fetches the board again.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { BodyOf, ResponseOf } from "@luvallplay/api/contract";
import { apiForClub } from "../../app.ts";
import { useCurrentClub, useWho } from "../../hooks.tsx";
import { pollEvery } from "./poll.ts";

export type ArenaState = ResponseOf<"arena.state">;
export type Challenge = ArenaState["live"][number];
export type Pair = Challenge["posting"];
export type Chip = Pair["players"][number];
export type ArenaAction = BodyOf<"arena.action">;

function useArenaApi() {
  const who = useWho();
  const { current, slug, config } = useCurrentClub();
  // Only for a club with the Arena on (switching to one without it leaves this screen).
  const on = !!config && config.modules.includes("arena");
  return { key: ["arena", slug, who] as const, slug: slug as string, ready: !!who && !!slug && !!current && on, api: apiForClub(current?.apiBase) };
}

export function useArena() {
  const { key, slug, ready, api } = useArenaApi();
  return useQuery({ queryKey: key, queryFn: ({ signal }) => api.arena.state({ club: slug }, { signal }), enabled: ready, refetchInterval: (query) => pollEvery(query.state), staleTime: 2_000 });
}

export function useArenaAction() {
  const { key, slug, api } = useArenaApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (action: ArenaAction) => api.arena.action({ club: slug }, action),
    onSuccess: (r) => {
      queryClient.setQueryData(key, r.state);
      // An answer given in the Arena changes what someone's profile offers.
      void queryClient.invalidateQueries({ queryKey: ["arena-person"] });
    },
    onError: () => void queryClient.invalidateQueries({ queryKey: key }),
  });
}

/** The error code of a refused action (the Arena's own, e.g. bad_code), for err_<code>. */
export function errorCode(err: unknown): string {
  const e = err as { code?: string; status?: number; offline?: boolean } | null;
  if (e?.offline) return "offline";
  if (e?.status === 401) return "signed_out";
  return e?.code ?? "generic";
}

/** A side's people, each once: two in doubles, one in singles (whose side names its one player twice). */
export const faces = <P extends { id: number }>(players: readonly P[]): P[] => players.filter((p, i) => players.findIndex((x) => x.id === p.id) === i);

/** Whether a challenge is singles (one against one). Older servers send no format: doubles. */
export const isSingles = (c: { format?: "doubles" | "singles" }) => c.format === "singles";

export const pairTitle = (p: Pair) => p.name || faces(p.players).map((x) => x.name).join(" & ");

export type ArenaPerson = ResponseOf<"arena.person">["person"];

/**
 * Where you stand with one person (their profile or rank card): a singles challenge or team-up request waiting
 * between you, and whether you may send one. `who` is their account id or Social public id. Null (404) when they
 * aren't in this club or can't be reached (blocked, suspended): no buttons then.
 */
export function useArenaPerson(who: string | null) {
  const { slug, ready, api, key } = useArenaApi();
  return useQuery({
    queryKey: ["arena-person", slug, key[2], who],
    queryFn: async ({ signal }) => {
      try {
        return (await api.arena.person({ club: slug, who: who as string }, { signal })).person;
      } catch (e) {
        if ((e as { status?: number }).status === 404) return null;
        throw e;
      }
    },
    enabled: ready && !!who,
    staleTime: 5_000,
    retry: false,
  });
}

/** One Arena action from someone's profile: the board updates, and so does where you stand with them. */
export function usePersonAction() {
  const action = useArenaAction();
  const queryClient = useQueryClient();
  return {
    isPending: action.isPending,
    run: (a: ArenaAction, opts: { onSuccess?: () => void; onError?: (code: string) => void } = {}) =>
      action.mutate(a, {
        onSuccess: () => {
          void queryClient.invalidateQueries({ queryKey: ["arena-person"] });
          opts.onSuccess?.();
        },
        onError: (e) => {
          void queryClient.invalidateQueries({ queryKey: ["arena-person"] });
          opts.onError?.(errorCode(e));
        },
      }),
  };
}

/** A game's tracked stats (opened from the feed). */
export function useMatchStats(id: number) {
  const { slug, ready, api } = useArenaApi();
  return useQuery({ queryKey: ["arena-stats", slug, id], queryFn: ({ signal }) => api.arena.matchStats({ club: slug, id }, { signal }), enabled: ready, retry: false, staleTime: 60_000 });
}
