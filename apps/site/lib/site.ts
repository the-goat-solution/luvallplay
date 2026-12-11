// Where the site lives, its routes, and where each call to action leads.
import { appStoreUrl, playStoreUrl } from "./store.ts";
import type { Kind } from "./forms-shared.ts";
import type { Availability, AvailabilityItem, Lang, SiteSettings } from "./types";

type Env = Record<string, string | undefined>;

/** The public origin of the English site (and the default for everything). */
export function siteOrigin(env: Env = process.env): string {
  if (env.SITE_ORIGIN) return env.SITE_ORIGIN.replace(/\/$/, "");
  if (env.VERCEL_ENV === "production" && env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${env.VERCEL_PROJECT_PRODUCTION_URL}`;
  if (env.VERCEL_URL) return `https://${env.VERCEL_URL}`;
  return "http://localhost:3100";
}

/** The origin of the Vietnamese home (luvallplay.vn once its DNS is live). */
export function originFor(lang: Lang, env: Env = process.env): string {
  if (lang === "vi" && env.SITE_VI_ORIGIN) return env.SITE_VI_ORIGIN.replace(/\/$/, "");
  return siteOrigin(env);
}

export function isProductionDeployment(env: Env = process.env): boolean {
  return env.VERCEL_ENV === "production";
}

/**
 * Search engines may index only the production deployment, and only once
 * someone has switched "search indexing" on in the Studio (go-live).
 */
export function indexingAllowed(settings: Pick<SiteSettings, "searchIndexing">, env: Env = process.env): boolean {
  return isProductionDeployment(env) && settings.searchIndexing === true;
}

/** Every static page, as a path without the language prefix. "" is home. */
export const STATIC_PATHS = [
  "",
  "/availability",
  "/vision",
  "/for-clubs",
  "/find-a-club",
  "/pricing",
  "/about",
  "/security",
  "/help",
  "/contact",
  "/waitlist",
  "/walkthrough",
  "/invite-a-club",
  "/get-the-app",
  "/privacy",
  "/terms",
  "/safety/child-safety",
] as const;

/**
 * Pages whose words live in lib/messages.ts, not in the Studio: the support
 * page and the account-deletion page the stores link to, "What you can do" and
 * the club setup kit (lib/guides.ts), the how-to guides (lib/seo-guides.ts) and the NZ badminton club directory (lib/nz-clubs.ts). Also in the sitemap.
 */
export const FIXED_PATHS = ["/support", "/whats-new", "/delete-account", "/what-you-can-do", "/club-setup", "/guides", "/guides/rotating-partner-night", "/guides/club-league", "/guides/social-tournament", "/nz-badminton-clubs"] as const;

/** Where people write for help, and for a safety concern (the stores' listings use the same addresses). */
export const SUPPORT_EMAIL = "hello@luvallplay.com";
export const SAFETY_EMAIL = "safety@luvallplay.com";

/** The pages that are a form, by their path without the slash: which form each is. */
export const FORM_PAGES: Record<string, Kind> = { contact: "contact", waitlist: "waitlist", walkthrough: "walkthrough", "invite-a-club": "invite", "get-the-app": "app" };

/** The help articles shown beside each form (components/Pages.tsx FormPage). */
export const FORM_ASIDE: Record<Kind, string[]> = {
  waitlist: ["start-your-club-waitlist", "choose-how-your-club-charges", "what-is-luvallplay"],
  walkthrough: ["what-is-luvallplay", "modules-pick-what-you-need"],
  invite: ["find-a-club-and-try-a-session"],
  app: ["signing-in-with-an-email-code", "vision-film-your-game"],
  contact: ["your-data-and-privacy"],
};

/** The notices kept in content/legal, one file per language. */
export const LEGAL_SLUGS = ["privacy", "terms", "child-safety"] as const;
export type LegalSlug = (typeof LEGAL_SLUGS)[number];

/** Where a notice lives. The child-safety standards have the address the stores are given. */
export function legalPath(slug: LegalSlug): string {
  return slug === "child-safety" ? "/safety/child-safety" : `/${slug}`;
}

const ONE_ADDRESS = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

/**
 * The address for child-safety concerns: SAFETY_CONTACT_EMAIL (the setting
 * the app's Help screen also shows) when it holds one address, else the
 * site's own safety address (Site settings), else the site's general
 * contact. Undefined when there is none: the page then points at the
 * contact form.
 */
export function safetyContact(settings: Pick<SiteSettings, "contactEmail" | "safetyEmail">, env: Env = process.env): string | undefined {
  const own = (env.SAFETY_CONTACT_EMAIL ?? "").trim();
  if (ONE_ADDRESS.test(own)) return own;
  const site = (settings.safetyEmail ?? "").trim();
  if (ONE_ADDRESS.test(site)) return site;
  return settings.contactEmail || undefined;
}

/**
 * The players' web app (Vercel project luvallplay-app): where "Log in / Sign up"
 * leads. NEXT_PUBLIC_APP_URL overrides it (read when the page is built). The app
 * takes no language or return parameter, so the link is the bare address.
 */
export const DEFAULT_APP_URL = "https://app.luvallplay.com";
export function appUrl(env: Env = process.env): string {
  try {
    const u = new URL((env.NEXT_PUBLIC_APP_URL ?? "").trim());
    if (u.protocol === "https:" || u.hostname === "localhost") return u.origin + u.pathname.replace(/\/+$/, "");
  } catch {
    // not an address: use the default
  }
  return DEFAULT_APP_URL;
}

/**
 * The platform's public "Start your club" application (apps/web /start on the
 * platform host), from NEXT_PUBLIC_START_URL (read when the page is built):
 * an https address, else null. While it is unset every "Start your club"
 * button keeps leading where the launch mode says (the waitlist, or the
 * Studio's wizard address).
 */
export function startUrl(env: Env = { NEXT_PUBLIC_START_URL: process.env.NEXT_PUBLIC_START_URL }): string | null {
  try {
    const u = new URL((env.NEXT_PUBLIC_START_URL ?? "").trim());
    if (u.protocol === "https:" || u.hostname === "localhost") return u.toString();
  } catch {
    // not an address
  }
  return null;
}

export function href(lang: Lang, path: string): string {
  if (/^(https?:|mailto:|#)/.test(path)) return path;
  return `/${lang}${path === "/" ? "" : path.replace(/^\/#/, "#")}`;
}

export type CtaKind = "startClub" | "getApp" | "appStore" | "playStore" | "walkthrough";
export type CtaTarget = { href: string; external: boolean; soon: boolean };

/**
 * Where a call to action leads. In `coming-soon` mode everything goes to the
 * waitlist forms; flipping launchMode to `live` in the Studio sends people to
 * the setup wizard and the stores, with no redeploy. "Start your club" goes to
 * the platform's application when NEXT_PUBLIC_START_URL is set (startUrl).
 */
export function ctaTarget(kind: CtaKind, lang: Lang, s: SiteSettings, env?: Env): CtaTarget {
  const live = s.launchMode === "live";
  const internal = (path: string, soon = false): CtaTarget => ({ href: href(lang, path), external: false, soon });
  const external = (url: string): CtaTarget => ({ href: url, external: true, soon: false });
  switch (kind) {
    case "startClub": {
      // The public application, once its address is set (startUrl), whatever the launch mode.
      const start = startUrl(env);
      if (start) return external(start);
      return live && s.wizardUrl ? external(s.wizardUrl) : internal("/waitlist");
    }
    case "getApp":
      return internal("/get-the-app", !(appStoreUrl(s) || playStoreUrl(s)));
    case "appStore":
      // The App Store is live: its link works whatever the launch mode (that mode governs the club wizard).
      return appStoreUrl(s) ? external(appStoreUrl(s) as string) : internal("/get-the-app", true);
    case "playStore":
      // Google Play is live too: its link works whatever the launch mode.
      return playStoreUrl(s) ? external(playStoreUrl(s) as string) : internal("/get-the-app", true);
    case "walkthrough":
      return s.bookingUrl ? external(s.bookingUrl) : internal("/walkthrough");
  }
}

/** The current state of one feature (content/availability.ts, or Sanity). */
export function availabilityOf(content: { availability: Availability }, key: string): AvailabilityItem | undefined {
  return content.availability.items.find((i) => i.key === key);
}
/** True unless the feature is fully live. An unknown key counts as not yet available. */
export function notYetLive(content: { availability: Availability }, key: string): boolean {
  return availabilityOf(content, key)?.status !== "live";
}

/** Accent-insensitive, case-insensitive text for search (Vietnamese aware). */
export function fold(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .trim();
}

/** A club logo: sized by Sanity's CDN when it lives there, as is when local. */
export function logoSrc(url: string, width = 160): string {
  return url.startsWith("https://cdn.sanity.io/") ? `${url}?w=${width}&fit=max&auto=format` : url;
}
