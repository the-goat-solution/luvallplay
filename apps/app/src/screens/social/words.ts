// Social's own words (packages/i18n, the `social` namespace), and the
// person's way of writing dates and times.
import { useMemo } from "react";
import { social } from "@luvallplay/i18n/social";
import { socialTags, type SocialTagsKey } from "@luvallplay/i18n/social-tags";
import { socialThreads, type SocialThreadsKey } from "@luvallplay/i18n/social-threads";
import { socialSafety, type SocialSafetyKey } from "@luvallplay/i18n/social-safety";
import { LADDER, rankName } from "@luvallplay/core/ranks";
import { useLang, useUiLang } from "../../hooks.tsx";
import { deviceCountry, localeOf } from "../../lib/format.ts";
import { useNs } from "../../lib/ns-words.ts";
import type { SocialT } from "./logic.ts";

export type { SocialT };

export function useSocialT(): { t: SocialT; lang: "en" | "vi"; locale: string; rank: (index: number) => string } {
  const lang = useLang();
  const dateLang = useUiLang();
  const t: SocialT = useNs("social", social); // Chinese and te reo Maori read their own words here, English for a key they lack
  return useMemo(() => {
    const rank = (index: number) => rankName(LADDER[Math.max(0, Math.min(LADDER.length - 1, index))], lang);
    return { t, lang, locale: localeOf(dateLang, deviceCountry()), rank };
  }, [t, lang, dateLang]);
}

/** The words for tagging people (the `social-tags` namespace, its own file so the app's word lists don't grow). */
export function useTagsT(): (key: SocialTagsKey, vars?: Record<string, string | number>) => string {
  return useNs("socialTags", socialTags);
}

/** The words for replies and editing (the `social-threads` namespace, its own file so the app's word lists don't grow). */
export function useThreadsT(): (key: SocialThreadsKey, vars?: Record<string, string | number>) => string {
  return useNs("socialThreads", socialThreads);
}

/** The words for reporting a tag or a cover and a moderator's take-down (the `social-safety` namespace, build sheet C7). */
export function useSafetyT(): (key: SocialSafetyKey, vars?: Record<string, string | number>) => string {
  return useNs("socialSafety", socialSafety);
}
