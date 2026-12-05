// The Marketplace's own words (packages/i18n, the `market` namespace), and
// the person's way of writing dates.
import { useMemo } from "react";
import { market } from "@luvallplay/i18n/market";
import { useLang, useUiLang } from "../../hooks.tsx";
import { deviceCountry, localeOf } from "../../lib/format.ts";
import { useNs } from "../../lib/ns-words.ts";
import type { MarketT } from "./logic.ts";

export type { MarketT };

export function useMarketT(): { t: MarketT; lang: "en" | "vi"; locale: string } {
  const lang = useLang();
  const dateLang = useUiLang();
  const t: MarketT = useNs("market", market); // Chinese and te reo Maori read their own words here, English for a key they lack
  return useMemo(() => ({ t, lang, locale: localeOf(dateLang, deviceCountry()) }), [t, lang, dateLang]);
}
