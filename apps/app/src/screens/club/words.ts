// The club pages' own words (packages/i18n, the `club-page` namespace: loaded with these screens, not the first one).
import type { Vars } from "@luvallplay/i18n/format";
import { clubPage, type ClubPageKey } from "@luvallplay/i18n/club-page";
import { useNs } from "../../lib/ns-words.ts";

export function useClubPageT(): (key: ClubPageKey, vars?: Vars) => string {
  return useNs("clubPage", clubPage);
}
