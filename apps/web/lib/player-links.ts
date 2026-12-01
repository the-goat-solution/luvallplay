// Links in player emails (cutover gap B4, phase-4-cutover.md §3): to the
// players' app from the sunset plan's stage 3 (PLAYER_APP_URL set and
// PLAYER_APP_STAGE 3 or more, lib/app-cutover.ts), to the website's /profile
// pages as today until then. Before stage 3, every email is unchanged: a
// member still signed in on the website reaches the app signed in through
// /profile's redirect (stage 2), which a direct link to the app can't do.
import { cutoverStage, playerAppUrl } from "./app-cutover";
import { defaultTenantSlug } from "./tenant-members";

/**
 * The app's screen `appPath` from stage 3 (links), else
 * `websiteUrl`. With `club`, the screen is opened in this deployment's club
 * (`?club=<slug>`, for a person in several clubs).
 */
export function playerLink(appPath: string, websiteUrl: string, opts: { club?: boolean } = {}): string {
  const app = playerAppUrl();
  if (!app || !linksToApp()) return websiteUrl;
  if (!opts.club) return `${app}${appPath}`;
  const sep = appPath.includes("?") ? "&" : "?";
  return `${app}${appPath}${sep}club=${encodeURIComponent(defaultTenantSlug())}`;
}

/** Whether player emails go to the app (and the app's sign-in email leaves out the website's one-tap button). */
export const linksToApp = (): boolean => cutoverStage() >= 3;
