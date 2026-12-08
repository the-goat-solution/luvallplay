// Page metadata: canonical, hreflang, Open Graph and the noindex rule.
import type { Metadata } from "next";
import { indexingAllowed, originFor } from "./site";
import { appStoreId } from "./store";
import { htmlLang, type Content, type Lang } from "./types";
import { zhComplete } from "./zh";

/** The Open Graph locale of each language. */
const OG_LOCALE: Record<Lang, string> = { en: "en_NZ", vi: "vi_VN", zh: "zh_CN" };

/**
 * The languages a page may be offered in (hreflang, sitemap): English and
 * Vietnamese always, Chinese only once the page is complete in Chinese
 * (lib/zh.ts). Keys are BCP-47 tags: en, vi, zh-Hans.
 */
export function alternateLangs(content: Content, path: string): Lang[] {
  return zhComplete(content, path) ? ["en", "vi", "zh"] : ["en", "vi"];
}

/**
 * Whether search engines may index this page in this language. Off everywhere
 * until go-live (Site settings, "Search indexing"). A Chinese page that is not
 * yet complete is never indexed, though its links are followed.
 */
export function robotsFor(lang: Lang, path: string, content: Content): { index: boolean; follow: boolean } {
  if (!indexingAllowed(content.settings)) return { index: false, follow: false };
  if (lang === "zh" && !zhComplete(content, path)) return { index: false, follow: true };
  return { index: true, follow: true };
}

export function pageMeta(lang: Lang, path: string, title: string, description: string, content: Content): Metadata {
  const url = (l: Lang) => `${originFor(l)}/${l}${path}`;
  const offered = alternateLangs(content, path);
  return {
    title,
    description,
    alternates: {
      canonical: url(lang),
      languages: { ...Object.fromEntries(offered.map((l) => [htmlLang(l), url(l)])), "x-default": url("en") },
    },
    robots: robotsFor(lang, path, content),
    openGraph: {
      title,
      description,
      url: url(lang),
      siteName: "Luvallplay",
      locale: OG_LOCALE[lang],
      alternateLocale: offered.filter((l) => l !== lang).map((l) => OG_LOCALE[l]),
      type: "website",
      images: [{ url: `${originFor(lang)}/${lang}/opengraph-image`, width: 1200, height: 630, alt: "Luvallplay. Love all, play." }],
    },
    ...(appStoreId(content.settings) ? { itunes: { appId: appStoreId(content.settings) as string } } : {}),
    twitter: { card: "summary_large_image", title, description },
  };
}

export function jsonLd(data: unknown): { __html: string } {
  return { __html: JSON.stringify(data).replace(/</g, "\\u003c") };
}
