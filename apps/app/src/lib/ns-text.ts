// A screen's own namespace (packages/i18n: compete, ratings, rotation, open-matches, signin-phone) in te reo Maori.
// English and Vietnamese come with the screen itself (a complete dictionary each). Te reo Maori is a partial,
// optional third: its words are in the same lazy file as the app's (packages/i18n/src/app-mi.ts), fetched once when
// it is chosen, and any key it has no words for reads in English. No React here (hooks: ./ns-words.ts).
// Imported by lazy screens only, never the first one.
import type { Messages } from "@luvallplay/i18n/format";
import type { miNs } from "@luvallplay/i18n/app-mi";
import type { UiLang } from "./messages.ts";

type MiNs = typeof miNs;

let here: MiNs | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

/** Fetches te reo Maori's screen words (once; a failed fetch is tried again next time). */
export function loadMiNs(): Promise<void> {
  if (here) return Promise.resolve();
  loading ??= import("@luvallplay/i18n/app-mi")
    .then((m) => {
      here = m.miNs;
      for (const l of listeners) l();
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}

/** Whether `lang`'s screen words are here (always, except for te reo Maori until it has been fetched). */
export const miNsReady = {
  ready: (lang: UiLang): boolean => lang !== "mi" || !!here,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
};

/** One string: the language's own; for te reo Maori its own when it has one, English otherwise (and until its words are here). */
export function nsText<N extends keyof MiNs, K extends string>(ns: N, dict: { en: Messages<K>; vi: Messages<K> }, lang: UiLang, key: K): string {
  if (lang !== "mi") return dict[lang][key];
  return (here?.[ns] as Partial<Messages<K>> | undefined)?.[key] ?? dict.en[key];
}
