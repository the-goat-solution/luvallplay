// Server only (reads public/): kept apart from lib/store.ts, which client code may import.
import { existsSync } from "node:fs";
import path from "node:path";
import type { Lang } from "./types";

/**
 * Apple's official "Download on the App Store" artwork, saved by the owner in
 * public/badges/ as app-store-en.svg and app-store-vi.svg (Apple's artwork is
 * per language; the English file stands in when there is no Vietnamese one).
 * Null until a file is there: the site then shows a plain text button, never a
 * lookalike badge.
 */
export function appStoreBadge(lang: Lang): { src: string; width: number; height: number } | null {
  for (const l of lang === "vi" ? ["vi", "en"] : ["en"]) {
    const file = `app-store-${l}.svg`;
    if (existsSync(path.join(process.cwd(), "public", "badges", file))) return { src: `/badges/${file}`, width: 120, height: 40 };
  }
  return null;
}
