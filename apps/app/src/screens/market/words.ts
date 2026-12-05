// The Marketplace's own words (packages/i18n, the `market` namespace), and
// the person's way of writing dates.
import { useMemo } from "react";
import { format } from "@luvallplay/i18n/format";
import { market } from "@luvallplay/i18n/market";
import { useLang, useUiLang } from "../../hooks.tsx";
import { deviceCountry, localeOf } from "../../lib/format.ts";
import type { MarketT } from "./logic.ts";

export type { MarketT };

export function useMarketT(): { t: MarketT; lang: "en" | "vi"; locale: string } {
  const lang = useLang();
  const dateLang = useUiLang();
  return useMemo(() => {
    const t: MarketT = (key, vars) => format(market[lang][key], vars, lang);
    return { t, lang, locale: localeOf(dateLang, deviceCountry()) };
  }, [lang, dateLang]);
}
