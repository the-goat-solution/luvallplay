// Compete's board's own words (packages/i18n, the `compete` namespace: loaded with this screen, not the first one).
import { useMemo } from "react";
import { format, type Vars } from "@luvallplay/i18n/format";
import { compete, type CompeteKey } from "@luvallplay/i18n/compete";
import { useLang } from "../../hooks.tsx";

export function useCompeteT(): (key: CompeteKey, vars?: Vars) => string {
  const lang = useLang();
  return useMemo(() => (key: CompeteKey, vars?: Vars) => format(compete[lang][key], vars, lang), [lang]);
}
