// A screen's own namespace (packages/i18n: compete, ratings, rotation, open-matches, signin-phone) in a PARTIAL language
// (te reo Maori, Chinese). English and Vietnamese come with the screen itself (a complete dictionary each). Te reo Maori
// and Chinese are partial: each one's words are in the same lazy file as the app's (packages/i18n/src/app-mi.ts,
// app-zh.ts), fetched once when it is chosen, and any key it has no words for reads in English. No React here
// (hooks: ./ns-words.ts). Imported by lazy screens only, never the first one.
import type { Messages } from "@luvallplay/i18n/format";
import type { miNs } from "@luvallplay/i18n/app-mi";
import type { zhNs } from "@luvallplay/i18n/app-zh";
import type { zhNsC } from "@luvallplay/i18n/zh-ns-c";
import type { UiLang } from "./messages.ts";

export type Ns = typeof miNs & typeof zhNs & typeof zhNsC;
type Partial3 = "mi" | "zh";

const here: Partial<Record<Partial3, Partial<Ns>>> = {}; // te reo Maori has no words for a namespace it has no slot for (Community, Marketplace: Chinese only so far)
const loading: Partial<Record<Partial3, Promise<void>>> = {};
const listeners = new Set<() => void>();

/** Fetches a partial language's screen words (once; a failed fetch is tried again next time). */
export function loadNs(lang: Partial3): Promise<void> {
  if (here[lang]) return Promise.resolve();
  loading[lang] ??= (lang === "mi" ? import("@luvallplay/i18n/app-mi").then((m) => m.miNs) : import("./zh-words.ts").then((m) => m.zhNs))
    .then((words) => {
      here[lang] = words;
      for (const l of listeners) l();
    })
    .finally(() => {
      delete loading[lang];
    });
  return loading[lang] as Promise<void>;
}

/** Whether `lang`'s screen words are here (always, except for a partial language until it has been fetched). */
export const nsReady = {
  ready: (lang: UiLang): boolean => (lang !== "mi" && lang !== "zh") || !!here[lang],
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
};

/** One string: the language's own; for te reo Maori and Chinese its own when it has one, English otherwise (and until its words are here). */
export function nsText<N extends keyof Ns, K extends string>(ns: N, dict: { en: Messages<K>; vi: Messages<K> }, lang: UiLang, key: K): string {
  if (lang !== "mi" && lang !== "zh") return dict[lang][key];
  return (here[lang]?.[ns] as Partial<Messages<K>> | undefined)?.[key] ?? dict.en[key];
}
