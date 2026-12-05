// A lazy screen's own namespace in the person's language (see ./ns-text.ts for te reo Maori's and Chinese's part).
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { format, type Messages, type Vars } from "@luvallplay/i18n/format";
import type { miNs } from "@luvallplay/i18n/app-mi";
import { useUiLang } from "../hooks.tsx";
import { loadNs, nsReady, nsText } from "./ns-text.ts";

export type Words<K extends string> = (key: K, vars?: Vars) => string;

/** The words of namespace `ns` in the person's language (drawn again when a partial language's words arrive). */
export function useNs<N extends keyof typeof miNs, K extends string>(ns: N, dict: { en: Messages<K>; vi: Messages<K> }): Words<K> {
  const lang = useUiLang();
  const ready = useSyncExternalStore(nsReady.subscribe, () => nsReady.ready(lang));
  useEffect(() => {
    if (!ready && (lang === "mi" || lang === "zh")) void loadNs(lang).catch(() => {});
  }, [ready, lang]);
  return useMemo(() => (key, vars) => format(nsText(ns, dict, lang, key), vars, lang), [ns, dict, lang, ready]); // eslint-disable-line react-hooks/exhaustive-deps
}
