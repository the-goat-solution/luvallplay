// The sitemap's entries. A Chinese URL is listed only for a page that is complete in Chinese (lib/zh.ts), so while the
// translation is partial Chinese is reachable by link but invisible to search engines.
import type { MetadataRoute } from "next";
import { alternateLangs } from "./meta";
import { FIXED_PATHS, originFor, STATIC_PATHS } from "./site";
import { htmlLang, type Content } from "./types";

export function sitemapEntries(content: Content): MetadataRoute.Sitemap {
  const paths = [...STATIC_PATHS, ...FIXED_PATHS, ...content.help.map((h) => `/help/${h.slug}`)];
  return paths.flatMap((path) => {
    const langs = alternateLangs(content, path);
    return langs.map((lang) => ({
      url: `${originFor(lang)}/${lang}${path}`,
      changeFrequency: "weekly" as const,
      priority: path === "" ? 1 : 0.7,
      alternates: { languages: Object.fromEntries(langs.map((l) => [htmlLang(l), `${originFor(l)}/${l}${path}`])) },
    }));
  });
}
