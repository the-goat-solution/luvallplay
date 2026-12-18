// A club's own website address, for links in what is sent on its behalf
// (emails, the app's "club website" button), when one deployment serves
// several clubs (MULTI_CLUB, Phase 3 step 11; onboarding plan O-1).
//
// One club per deployment: NEXT_PUBLIC_SITE_URL is the club's address
// (lib/email-layout.ts getSiteUrl), as before. Work running as another club
// (otherClubInContext) links to THAT club's address instead: its custom
// domain when it has one, else <slug>.<the platform's first domain>
// (https://<slug>.luvallplay.com, the address the onboarding plan gives every
// club). Never the deployment's own address, which is another club's.
//
// Pure and synchronous (getSiteUrl is), so the custom domain is remembered
// per club when the work enters the club (lib/club-context.ts).
import { normalizeHost } from "@luvallplay/core/host-routing";
import { otherClubInContext } from "./tenant-settings.ts";

type Env = Record<string, string | undefined>;

/** The domain clubs' subdomains live under: the first of PLATFORM_DOMAINS, else luvallplay.com (as lib/tenant-routing.ts). */
export function clubsDomain(env: Env = process.env): string {
  const first = (env.PLATFORM_DOMAINS ?? "").split(",").map((s) => normalizeHost(s)).find(Boolean);
  return first ?? "luvallplay.com";
}

/** The club's website: https://<custom domain>, else https://<slug>.<clubs domain>. */
export function clubSiteUrl(slug: string, customDomain: string | null | undefined, env: Env = process.env): string {
  const custom = normalizeHost(customDomain);
  if (custom) return `https://${custom}`;
  // A slug is [a-z0-9-] (tenants); anything else is not put into an address.
  const safe = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(slug) ? slug : null;
  return safe ? `https://${safe}.${clubsDomain(env)}` : `https://${clubsDomain(env)}`;
}

const remembered = new Map<string, string>();

/** Remembers a club's address (its custom domain read from tenants), for work running as it. */
export function rememberClubSite(slug: string, customDomain: string | null | undefined): void {
  if (remembered.size >= 1000) remembered.clear();
  remembered.set(slug, clubSiteUrl(slug, customDomain));
}

/** For tests. */
export function forgetClubSites(): void {
  remembered.clear();
}

/** The address of the club the work runs as, when that isn't the deployment's own club; null otherwise. */
export function otherClubSiteUrl(): string | null {
  const other = otherClubInContext();
  if (!other) return null;
  return remembered.get(other) ?? clubSiteUrl(other, null);
}
