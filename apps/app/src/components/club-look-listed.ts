// The look of a club the person isn't in (components/club-look.ts dresses with it). Apart, so Home's first load carries
// none of it.
import { useQueries, useQuery } from "@tanstack/react-query";
import { apiForClub } from "../app.ts";
import type { ClubConfig } from "../hooks.tsx";
import { navV2Enabled } from "../lib/nav-flag.ts";

// A club the person isn't in: its look is public (an invite link shows it), and changes rarely.
const listedLook = (slug: string) => ({
  queryKey: ["club-look", slug],
  queryFn: ({ signal }: { signal: AbortSignal }) => apiForClub(undefined).clubs.config({ club: slug }, { signal }),
  staleTime: 10 * 60_000,
  retry: false,
});

/** The config of a club listed for anyone, for its look. Not read for `null` (the person's own: they have it). */
export function useListedClubConfig(slug: string | null): ClubConfig | null {
  return useQuery({ ...listedLook(slug ?? ""), enabled: !!slug && navV2Enabled() }).data ?? null;
}

/** The same for several, by slug. */
export function useListedClubConfigs(slugs: readonly string[]): Map<string, ClubConfig> {
  const results = useQueries({ queries: slugs.map((slug) => ({ ...listedLook(slug), enabled: navV2Enabled() })) });
  return new Map(slugs.flatMap((slug, i) => (results[i]?.data ? [[slug, results[i].data as ClubConfig] as const] : [])));
}
