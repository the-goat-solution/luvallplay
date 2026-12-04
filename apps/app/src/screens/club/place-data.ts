// Where the club plays (the club page's "Where", About.tsx): its members read it; its owners and admins set it, clear
// it and look an address up. Who may do what is the server's (apps/web/lib/app-club-place.ts): `canEdit` comes back
// with the place, and every write and lookup is checked there again. The lookup goes through our server (never from
// the phone to the geocoder) and is asked only once the typing settles.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ResponseOf } from "@luvallplay/api/contract";
import { apiForClub } from "../../app.ts";
import { useWho } from "../../hooks.tsx";

export type ClubPlace = NonNullable<ResponseOf<"clubs.place">["place"]>;

const key = (slug: string, who: unknown) => ["club-place", slug, who] as const;

export function useClubPlace(slug: string | null, apiBase?: string) {
  const who = useWho();
  const api = apiForClub(apiBase);
  return useQuery({
    queryKey: key(slug ?? "", who),
    queryFn: ({ signal }) => api.clubs.place({ club: slug as string }, { signal }),
    enabled: !!who && !!slug,
    staleTime: 5 * 60_000,
    retry: 1,
  });
}

/** Address lookup (owners and admins): `words` are the settled typing; fewer than 3 letters asks nothing. */
export function usePlaceSearch(slug: string, words: string, apiBase?: string) {
  const who = useWho();
  const api = apiForClub(apiBase);
  const q = words.trim();
  return useQuery({
    queryKey: ["club-place-search", slug, q],
    queryFn: ({ signal }) => api.clubs.placeSearch({ club: slug }, { q }, { signal }),
    enabled: !!who && q.length >= 3,
    staleTime: 60 * 60_000,
    retry: false,
  });
}

export function useSetPlace(slug: string, apiBase?: string) {
  const who = useWho();
  const api = apiForClub(apiBase);
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (place: ClubPlace | null) => api.clubs.placeSet({ club: slug }, { place }),
    onSuccess: (data) => queryClient.setQueryData(key(slug, who), data),
  });
}

/** The words for the maps app to search: the address, else the position. */
export function placeQuery(place: ClubPlace): string {
  return place.address.trim() || `${place.latitude},${place.longitude}`;
}
