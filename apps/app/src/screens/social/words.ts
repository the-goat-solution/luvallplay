// Social's own words (packages/i18n, the `social` namespace), and the
// person's way of writing dates and times.
import { useMemo } from "react";
import { format } from "@luvallplay/i18n/format";
import { social } from "@luvallplay/i18n/social";
import { st, type SocialTagsKey } from "@luvallplay/i18n/social-tags";
import { sth, type SocialThreadsKey } from "@luvallplay/i18n/social-threads";
import { sst, type SocialSafetyKey } from "@luvallplay/i18n/social-safety";
import { LADDER, rankName } from "@luvallplay/core/ranks";
import { useLang, useUiLang } from "../../hooks.tsx";
import { deviceCountry, localeOf } from "../../lib/format.ts";
import type { SocialT } from "./logic.ts";

export type { SocialT };

export function useSocialT(): { t: SocialT; lang: "en" | "vi"; locale: string; rank: (index: number) => string } {
  const lang = useLang();
  const dateLang = useUiLang();
  return useMemo(() => {
    const t: SocialT = (key, vars) => format(social[lang][key], vars, lang);
    const rank = (index: number) => rankName(LADDER[Math.max(0, Math.min(LADDER.length - 1, index))], lang);
    return { t, lang, locale: localeOf(dateLang, deviceCountry()), rank };
  }, [lang, dateLang]);
}

/** The words for tagging people (the `social-tags` namespace, its own file so the app's word lists don't grow). */
export function useTagsT(): (key: SocialTagsKey, vars?: Record<string, string | number>) => string {
  const lang = useLang();
  return useMemo(() => (key, vars) => st(lang, key, vars), [lang]);
}

/** The words for replies and editing (the `social-threads` namespace, its own file so the app's word lists don't grow). */
export function useThreadsT(): (key: SocialThreadsKey, vars?: Record<string, string | number>) => string {
  const lang = useLang();
  return useMemo(() => (key, vars) => sth(lang, key, vars), [lang]);
}

/** The words for reporting a tag or a cover and a moderator's take-down (the `social-safety` namespace, build sheet C7). */
export function useSafetyT(): (key: SocialSafetyKey, vars?: Record<string, string | number>) => string {
  const lang = useLang();
  return useMemo(() => (key, vars) => sst(lang, key, vars), [lang]);
}
