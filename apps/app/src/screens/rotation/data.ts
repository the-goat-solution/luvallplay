// Rotating-partner nights' data (module `round-robin`, build sheet item 2.3): the
// club's nights that have started, and one night with its leaderboard, rounds
// and the person's own next match. All reads: an admin runs a night and enters
// every score in the admin console, so the screens never change anything. The
// table is computed by the server from the stored scores. Nothing is asked of
// the server while the module is off for the club. Loaded with the card (lazy),
// never on the first screen.
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ResponseOf } from "@luvallplay/api/contract";
import { format, type Vars } from "@luvallplay/i18n/format";
import { rotation, type RotationKey } from "@luvallplay/i18n/rotation";
import { apiForClub } from "../../app.ts";
import { useCurrentClub, useLang, useWho } from "../../hooks.tsx";

export type RotationList = ResponseOf<"rotation.list">;
export type RotationSummary = RotationList["events"][number];
export type RotationNight = ResponseOf<"rotation.get">["event"];
export type RotationT = (key: RotationKey, vars?: Vars) => string;

/** The rotating-partner words in the person's language. */
export function useRotationT(): RotationT {
  const lang = useLang();
  return useMemo(() => (key, vars) => format(rotation[lang][key], vars, lang), [lang]);
}

/** The club whose nights these are, and whether it has the module on (no request is made while it doesn't). */
export function useRotationApi() {
  const who = useWho();
  const { current, slug, config } = useCurrentClub();
  const on = !!config && config.modules.includes("round-robin");
  return { slug: slug as string, on, known: !!config, ready: !!who && !!slug && !!current && on, api: apiForClub(current?.apiBase), who };
}

/** A refusal (not a member, module off, no such night) is not asked twice. */
const retry = (count: number, err: unknown) => count < 1 && ![403, 404].includes((err as { status?: number } | null)?.status ?? 0);

export function useRotationList() {
  const { slug, ready, api, who } = useRotationApi();
  return useQuery({ queryKey: ["rotation", slug, who], queryFn: ({ signal }) => api.rotation.list({ club: slug }, { signal }), enabled: ready, staleTime: 15_000, retry });
}

/** One night. While it is live the table and "my next match" are read again every 20 seconds (and not while the app is in the background). */
export function useRotationNight(id: number | null, live: boolean) {
  const { slug, ready, api, who } = useRotationApi();
  return useQuery({
    queryKey: ["rotation", slug, who, id],
    queryFn: ({ signal }) => api.rotation.get({ club: slug, id: id as number }, { signal }),
    enabled: ready && id !== null,
    staleTime: 10_000,
    refetchInterval: live ? 20_000 : false,
    retry,
  });
}
