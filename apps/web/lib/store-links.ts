// Where the club website points to the Luvallplay app in the stores. Unit U17
// (store launch 8.3). Everything built from this is hidden until the owner sets
// the env names below, because the app is not in the stores yet:
//
//   NEXT_PUBLIC_APP_STORE_URL   https://apps.apple.com/…/id<digits>
//   NEXT_PUBLIC_PLAY_STORE_URL  https://play.google.com/store/apps/details?id=com.luvallplay.app
//   NEXT_PUBLIC_APPLE_APP_ID    the digits of the App Store id (Smart App Banner)
//
// A value that is blank, not https, or on another host counts as not set, so a
// typo never puts a stray link in members' emails.

export type StoreLinks = { appStore: string | null; playStore: string | null; any: boolean };

const APPLE_HOSTS = new Set(["apps.apple.com", "itunes.apple.com"]);
const PLAY_HOSTS = new Set(["play.google.com"]);

function clean(raw: string | undefined, hosts: Set<string>): string | null {
  const v = raw?.trim();
  if (!v) return null;
  try {
    const u = new URL(v);
    return u.protocol === "https:" && hosts.has(u.hostname) ? v : null;
  } catch {
    return null;
  }
}

// Spelled as process.env.NEXT_PUBLIC_… so Next also inlines them in client code.
export function storeLinks(): StoreLinks {
  const appStore = clean(process.env.NEXT_PUBLIC_APP_STORE_URL, APPLE_HOSTS);
  const playStore = clean(process.env.NEXT_PUBLIC_PLAY_STORE_URL, PLAY_HOSTS);
  return { appStore, playStore, any: Boolean(appStore || playStore) };
}

/** The App Store's numeric id, or null when unset or not digits. */
export function appleAppId(): string | null {
  const v = process.env.NEXT_PUBLIC_APPLE_APP_ID?.trim();
  return v && /^\d{6,}$/.test(v) ? v : null;
}

/** Next.js `metadata.other` for the Smart App Banner, or undefined while the id is not set. */
export function smartAppBannerMeta(): Record<string, string> | undefined {
  const id = appleAppId();
  return id ? { "apple-itunes-app": `app-id=${id}` } : undefined;
}

/**
 * The official store badge files, per language, under public/. Both are null
 * until the owner downloads the artwork from Apple ("Download on the App
 * Store" marketing guidelines) and Google ("Get it on Google Play" badge
 * guidelines) and drops it in public/badges/; then set the paths here.
 * Until then the site shows a plain text button, never a lookalike badge.
 */
export const STORE_BADGES: {
  appStore: { en: string; vi: string } | null;
  playStore: { en: string; vi: string } | null;
} = {
  appStore: null,
  playStore: null,
};

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * The shared email footer line (lib/email-layout.ts, lib/welcome-email-template.ts,
 * lib/wolf-vision-email.ts). Empty while no store URL is set, so every email is
 * byte-identical to before the launch.
 */
export function emailStoreLinksHtml(linkColor = "inherit"): string {
  const { appStore, playStore } = storeLinks();
  const links = [appStore && ["App Store", appStore], playStore && ["Google Play", playStore]].filter(Boolean) as [string, string][];
  if (!links.length) return "";
  const anchors = links.map(([label, href]) => `<a href="${esc(href)}" style="color:${linkColor};text-decoration:underline">${label}</a>`).join(" · ");
  return `<br />Get the app: ${anchors}`;
}

export function emailStoreLinksText(): string {
  const { appStore, playStore } = storeLinks();
  const lines = [appStore && `App Store: ${appStore}`, playStore && `Google Play: ${playStore}`].filter(Boolean) as string[];
  return lines.length ? `Get the app. ${lines.join(" | ")}` : "";
}
