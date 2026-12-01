// Where the website offers the players' app (the sunset plan's T1.1 and T1.2),
// by the cutover stage (lib/app-cutover.ts): the banner on the members' pages
// and the link in the club site's header. No imports beyond the path mapping
// and no server-only code: the banner and the header are client components.
import { appScreenFor, handoverHref, type CutoverStage } from "./app-cutover.ts";

/** This device's "Not today" on the banner: the day it was pressed (localStorage). */
export const BANNER_DISMISSED_KEY = "tw-app-banner-dismissed";

/** The device's calendar day, YYYY-MM-DD. */
export function localDay(now: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

/**
 * The banner shows from stage 1 (from stage 2 the pages forward to the app, so
 * nobody stays to see it), unless it was put away on this device today. It
 * comes back the next day: it is never hidden for good.
 */
export function bannerShown(stage: CutoverStage, dismissedOn: string | null, today: string): boolean {
  return stage >= 1 && dismissedOn !== today;
}

/**
 * The website's address the banner's "Open in the app" goes to: the handover
 * to the app's screen for the page the member is on. The part after # isn't
 * sent to the server, so only here can /profile#shop become the app's Shop.
 */
export function bannerHref(pathname: string, search: string, hash: string): string {
  const page = pathname.replace(/\/+$/, "");
  if (page === "/profile" && hash === "#shop") return handoverHref("/shop");
  return handoverHref(appScreenFor(pathname, search));
}

export type HeaderAppLink = { href: string; label: "getapp_label" | "nav_open_app" };

/**
 * The header's link to the app: none before stage 1; "Get the app" (the home
 * page's store buttons) at stage 1 when a store link is set; "Open the app"
 * (the handover to Home: signed in through it, or the app's sign-in) from stage 2,
 * or at stage 1 without a store link.
 */
export function headerAppLink(stage: CutoverStage, hasStoreLink: boolean): HeaderAppLink | null {
  if (stage < 1) return null;
  if (stage === 1 && hasStoreLink) return { href: "/#get-the-app", label: "getapp_label" };
  return { href: handoverHref("/home"), label: "nav_open_app" };
}
