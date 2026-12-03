// The achievement sheet's translator (achievement-copy.ts has the words).
import { useCallback } from "react";
import { format, type Vars } from "@luvallplay/i18n/format";
import { useLang } from "../../hooks.tsx";
import { ACH_COPY, type AchKey } from "./achievement-copy.ts";

export function useAchT() {
  const lang = useLang();
  const t = useCallback((key: AchKey, vars?: Vars) => format(ACH_COPY[lang][key] ?? ACH_COPY.en[key], vars, lang), [lang]);
  return { t, lang };
}
