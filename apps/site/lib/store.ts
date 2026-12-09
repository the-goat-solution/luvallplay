// The store links and the App Store badge. Each link is the Studio's "App Store
// URL" / "Google Play URL" (Site settings), or NEXT_PUBLIC_APP_STORE_URL /
// NEXT_PUBLIC_PLAY_STORE_URL when the Studio has none. Only https links on the
// store's own hosts count, so a typo never becomes a stray link.
import type { SiteSettings } from "./types";

type Env = Record<string, string | undefined>;

const APPLE_HOSTS = new Set(["apps.apple.com", "itunes.apple.com"]);
const PLAY_HOSTS = new Set(["play.google.com"]);

function cleanStoreUrl(raw: string | undefined, hosts: Set<string>): string | null {
  const v = raw?.trim();
  if (!v) return null;
  try {
    const u = new URL(v);
    return u.protocol === "https:" && hosts.has(u.hostname) ? u.toString() : null;
  } catch {
    return null;
  }
}
const cleanAppleUrl = (raw: string | undefined) => cleanStoreUrl(raw, APPLE_HOSTS);

/** Where the iPhone app lives on the App Store, or null while no valid link is set. */
export function appStoreUrl(settings: Pick<SiteSettings, "appStoreUrl">, env: Env = process.env): string | null {
  return cleanAppleUrl(settings.appStoreUrl) ?? cleanAppleUrl(env.NEXT_PUBLIC_APP_STORE_URL);
}

/** Where the Android app lives on Google Play, or null while no valid link is set. */
export function playStoreUrl(settings: Pick<SiteSettings, "playStoreUrl">, env: Env = process.env): string | null {
  return cleanStoreUrl(settings.playStoreUrl, PLAY_HOSTS) ?? cleanStoreUrl(env.NEXT_PUBLIC_PLAY_STORE_URL, PLAY_HOSTS);
}

/** The numeric App Store id (…/id1234567890), for the Smart App Banner. */
export function appStoreId(settings: Pick<SiteSettings, "appStoreUrl">, env: Env = process.env): string | null {
  const fromEnv = env.NEXT_PUBLIC_APPLE_APP_ID?.trim();
  if (fromEnv && /^\d{6,}$/.test(fromEnv)) return fromEnv;
  return /\/id(\d{6,})/.exec(appStoreUrl(settings, env) ?? "")?.[1] ?? null;
}

/**
 * Google's official "Get it on Google Play" artwork (public/badges/), one file
 * per language, exactly as Google supplies it (black, with its own colours).
 * Google supplies no light version, so on a dark ground the page adds a thin
 * light outline around the unaltered badge (.store-badge-play in globals.css).
 */
export function playStoreBadge(lang: "en" | "vi" | "zh"): { src: string; width: number; height: number } {
  return { src: `/badges/google-play-${lang}.svg`, width: 239, height: 71 };
}

/**
 * Apple's official "Download on the App Store" artwork (public/badges/), one
 * file per language and per colour, exactly as Apple supplies it. Apple allows
 * only its black or white version, unaltered, so the brand fit is picking the
 * one that suits the ground: black on light, white on dark.
 */
export function appStoreBadge(lang: "en" | "vi" | "zh"): { black: string; white: string; width: number; height: number } {
  // No Chinese badge file is supplied yet (Apple provides one: add it to public/badges, then drop this line).
  const badgeLang = lang === "vi" ? "vi" : "en";
  return { black: `/badges/app-store-${badgeLang}-black.svg`, white: `/badges/app-store-${badgeLang}-white.svg`, width: 120, height: 40 };
}
