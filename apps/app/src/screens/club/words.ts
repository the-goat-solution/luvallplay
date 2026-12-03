// The club pages' own words (packages/i18n, the `club-page` namespace: loaded with these screens, not the first one).
import { useMemo } from "react";
import { format, type Vars } from "@luvallplay/i18n/format";
import { clubPage, type ClubPageKey } from "@luvallplay/i18n/club-page";
import { useLang } from "../../hooks.tsx";

export function useClubPageT(): (key: ClubPageKey, vars?: Vars) => string {
  const lang = useLang();
  return useMemo(() => (key: ClubPageKey, vars?: Vars) => format(clubPage[lang][key], vars, lang), [lang]);
}
