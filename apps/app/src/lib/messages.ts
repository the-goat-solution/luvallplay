// The app's text: packages/i18n's "app" namespace, in the person's language,
// with the club's own words filled in. English comes with the app;
// Vietnamese, te reo Maori and Chinese (optional or still being translated, with gaps that read in English key by
// key: docs/i18n/te-reo-maori.md, docs/i18n/zh-chinese.md) are each their own file, fetched when
// it is the language shown (before the first screen, see main.tsx), so nobody
// downloads more than one.
import { en, type AppKey } from "@luvallplay/i18n/app-en";
import { format, setTerms, type Messages, type Terms, type Vars } from "@luvallplay/i18n/format";

/** The languages with complete text: what dates, money, club words and the account use. */
export type Lang = "en" | "vi";
/** The language the words are in: a Lang, te reo Maori ("mi"; its dates, money and club words are English's) or Chinese, Simplified script ("zh"; partial words, Chinese dates, English money and club words). */
export type UiLang = Lang | "mi" | "zh";
export type T = (key: AppKey, vars?: Vars) => string;

const loaded: Partial<Record<UiLang, Partial<Messages<AppKey>>>> = { en };
const listeners = new Set<() => void>();
let loading: Promise<void> | null = null;

/** Makes a language's text available. English always is. A failed fetch (no connection) is tried again next time. */
export function loadLang(lang: UiLang): Promise<void> {
  if (loaded[lang]) return Promise.resolve();
  loading ??= (lang === "mi" ? import("@luvallplay/i18n/app-mi").then((m) => m.mi) : lang === "zh" ? import("./zh-words.ts").then((m) => m.zh) : import("@luvallplay/i18n/app-vi").then((m) => m.vi))
    .then((words) => {
      loaded[lang] = words;
      for (const l of listeners) l();
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}

/** Whether a language's text is here yet (screens draw again when it arrives). */
export const langs = {
  ready: (lang: UiLang): boolean => !!loaded[lang],
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
};

/** A chosen language first, then the account's, then the device's, then English. (Te reo Maori is only ever chosen; Chinese is chosen or the account's, never guessed from the device.) */
export function pickLang(chosen: UiLang | null, account: string | null | undefined, device: string | null | undefined): UiLang {
  if (chosen) return chosen;
  if (account === "en" || account === "vi" || account === "zh") return account;
  return device?.toLowerCase().startsWith("vi") ? "vi" : "en";
}

/** A translator for `lang` using this club's terms (null: the platform's neutral words). English until the language's text is here, and for any key it has no words for. */
export function translator(lang: UiLang, terms: Terms | null): T {
  return (key, vars) => {
    setTerms(terms ?? { pointsName: "", visionName: "" });
    return format((loaded[lang] ?? en)[key] ?? en[key] ?? key, vars, lang);
  };
}
