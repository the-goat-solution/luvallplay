// Joining a club's data (build sheet item 1.2): where the person stands with a club, the three things they do (join,
// ask, withdraw), and an owner's or admin's view (the level, the invite link, the requests) with its three actions.
// Who may do what is the server's (apps/web/lib/club-join); these only show what comes back. Loaded with the invite
// and the admin card, never on the first screen.
import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { BodyOf, ResponseOf } from "@luvallplay/api/contract";
import { format, type Vars } from "@luvallplay/i18n/format";
import { clubJoin, type ClubJoinKey } from "@luvallplay/i18n/club-join";
import { apiForClub } from "../../app.ts";
import { useLang, useWho } from "../../hooks.tsx";

export type JoinState = ResponseOf<"clubs.joinState">;
export type JoinAdmin = ResponseOf<"clubs.joinRequests">;
export type JoinT = (key: ClubJoinKey, vars?: Vars) => string;

/** The joining words in the person's language. */
export function useJoinT(): JoinT {
  const lang = useLang();
  return useMemo(() => (key, vars) => format(clubJoin[lang][key], vars, lang), [lang]);
}

/** Where the signed-in person stands with the club (`invite`: the code in the link they opened). */
export function useJoinState(slug: string | null, invite: string | undefined, apiBase?: string) {
  const who = useWho();
  const api = apiForClub(apiBase);
  return useQuery({
    queryKey: ["club-join", slug, who, invite ?? null],
    queryFn: ({ signal }) => api.clubs.joinState({ club: slug as string }, { invite }, { signal }),
    enabled: !!who && !!slug,
    staleTime: 15_000,
    retry: 1,
  });
}

export function useJoinActions(slug: string, invite: string | undefined, apiBase?: string) {
  const who = useWho();
  const api = apiForClub(apiBase);
  const queryClient = useQueryClient();
  const put = (data: JoinState) => {
    queryClient.setQueryData(["club-join", slug, who, invite ?? null], data);
    // In the club now: its place in the club list (and everything that follows from it) is fetched again.
    if (data.action === "member") void queryClient.invalidateQueries({ queryKey: ["clubs"] });
  };
  const params = { club: slug };
  const join = useMutation({ mutationFn: (body: BodyOf<"clubs.join">) => api.clubs.join(params, body), onSuccess: put });
  const withdraw = useMutation({ mutationFn: () => api.clubs.joinWithdraw(params), onSuccess: put });
  return { join, withdraw };
}

/** An owner's or admin's view of the club's joining. */
export function useJoinAdmin(slug: string, apiBase?: string, enabled = true) {
  const who = useWho();
  const api = apiForClub(apiBase);
  return useQuery({
    queryKey: ["club-join-admin", slug, who],
    queryFn: ({ signal }) => api.clubs.joinRequests({ club: slug }, { signal }),
    enabled: !!who && enabled,
    staleTime: 15_000,
  });
}

export function useJoinAdminActions(slug: string, apiBase?: string) {
  const who = useWho();
  const api = apiForClub(apiBase);
  const queryClient = useQueryClient();
  const put = (data: JoinAdmin) => queryClient.setQueryData(["club-join-admin", slug, who], data);
  const settings = useMutation({ mutationFn: (body: BodyOf<"clubs.joinSettings">) => api.clubs.joinSettings({ club: slug }, body), onSuccess: put });
  const decide = useMutation({
    mutationFn: (v: { id: number; decision: "approve" | "decline" }) => api.clubs.joinDecide({ club: slug, id: v.id }, { decision: v.decision }),
    onSuccess: put,
  });
  return { settings, decide };
}
