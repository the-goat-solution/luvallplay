// The pairs ladder's data (module `polls`, build sheet item 2.8): the ladder as the
// server draws it for this person (their pair, the pairs, challenges going, the last
// results) and the few things a player does: ask a partner, answer, leave, challenge,
// answer a challenge, take one back, pause for a holiday and end the pause. Every change answers with the ladder as it
// stands, which replaces what the card shows. Nothing is asked of the server while the
// module is off. Loaded with the card (lazy), never on the first screen.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ResponseOf } from "@luvallplay/api/contract";
import type { Vars } from "@luvallplay/i18n/format";
import { ladder, type LadderKey } from "@luvallplay/i18n/ladder";
import { apiForClub } from "../../app.ts";
import { useCurrentClub, useWho } from "../../hooks.tsx";
import { useNs } from "../../lib/ns-words.ts";

export type Ladder = ResponseOf<"ladder.get">;
export type LadderPair = Ladder["pairs"][number];
export type LadderChallenge = Ladder["open"][number];
export type LadderMe = NonNullable<Ladder["me"]>;
export type LadderT = (key: LadderKey, vars?: Vars) => string;

/** The ladder words in the person's language. */
export function useLadderT(): LadderT {
  return useNs("ladder", ladder);
}

/** The club whose ladder this is, and whether it has the module on (no request is made while it doesn't). */
export function useLadderApi() {
  const who = useWho();
  const { current, slug, config } = useCurrentClub();
  const on = !!config && config.modules.includes("polls");
  return { slug: slug as string, on, ready: !!who && !!slug && !!current && on, api: apiForClub(current?.apiBase), who };
}

/** A refusal (not a member, module off) is not asked twice. */
const retry = (count: number, err: unknown) => count < 1 && ![403, 404].includes((err as { status?: number } | null)?.status ?? 0);

export function useLadder() {
  const { slug, ready, api, who } = useLadderApi();
  return useQuery({ queryKey: ["ladder", slug, who], queryFn: ({ signal }) => api.ladder.get({ club: slug }, { signal }), enabled: ready, staleTime: 15_000, retry });
}

/** Members to pair up with, found by name (a few at a time). */
export function usePartners(q: string, enabled: boolean) {
  const { slug, ready, api, who } = useLadderApi();
  return useQuery({ queryKey: ["ladder-partners", slug, who, q], queryFn: ({ signal }) => api.ladder.partners({ club: slug }, q ? { q } : {}, { signal }), enabled: ready && enabled, staleTime: 30_000, retry });
}

export function useLadderActions() {
  const { slug, api, who } = useLadderApi();
  const client = useQueryClient();
  const put = (data: Ladder) => {
    client.setQueryData(["ladder", slug, who], data);
    void client.invalidateQueries({ queryKey: ["ladder-partners", slug, who] });
  };
  // A refusal ("already answered", "not on the ladder any more") means the ladder changed under the person: read it again.
  const reread = () => void client.invalidateQueries({ queryKey: ["ladder", slug, who] });
  const opts = { onSuccess: put, onError: reread };
  const club = { club: slug };
  return {
    pair: useMutation({ mutationFn: (b: { partnerId: number; name: string | null }) => api.ladder.pairCreate(club, b), ...opts }),
    answerPair: useMutation({ mutationFn: (v: { id: number; accept: boolean }) => api.ladder.pairAnswer({ ...club, id: v.id }, { accept: v.accept }), ...opts }),
    leave: useMutation({ mutationFn: (id: number) => api.ladder.pairLeave({ ...club, id }, {}), ...opts }),
    challenge: useMutation({ mutationFn: (defenderPairId: number) => api.ladder.challengeCreate(club, { defenderPairId }), ...opts }),
    answerChallenge: useMutation({ mutationFn: (v: { id: number; accept: boolean }) => api.ladder.challengeAnswer({ ...club, id: v.id }, { accept: v.accept }), ...opts }),
    cancel: useMutation({ mutationFn: (id: number) => api.ladder.challengeCancel({ ...club, id }, {}), ...opts }),
    pauseStart: useMutation({ mutationFn: (v: { id: number; days: number; confirmCancel: boolean }) => api.ladder.pause({ ...club, id: v.id }, { days: v.days, confirmCancel: v.confirmCancel }), ...opts }),
    pauseEnd: useMutation({ mutationFn: (id: number) => api.ladder.pause({ ...club, id }, { days: 0 }), ...opts }),
  };
}
