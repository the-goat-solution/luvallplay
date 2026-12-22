// Host → club → region for this deployment (build plan §6.4 and §6.9;
// Phase 3 step 6). The rules are in @luvallplay/core/host-routing; this file
// supplies the lookup and the settings, and the proxy acts on the answer.
//
// TENANT_ROUTING chooses what happens:
//
//   off      (default) hosts aren't checked: the deployment serves its one
//            club on whatever host reaches it, as before.
//   shadow   every request's host is resolved and a host that would be
//            refused is put on the shadow record (lib/shadow-log.ts), but the
//            request is served.
//   enforce  a host that doesn't resolve to this deployment's club in this
//            region is refused: 404 unknown, 421 another region's club, 503
//            when the lookup can't answer.
//
// Any other value counts as "enforce": a typo must not open the door.
//
// The lookup: Edge Config when EDGE_CONFIG is set (one small read per host,
// cached for a minute), then the tenants table. A host neither knows is
// unknown. If neither can answer, nothing is served.
//
// One club per deployment (the default): a host that resolves to a different
// club in the same region is refused too. With MULTI_CLUB active (step 11;
// lib/tenant-settings.ts) such a host is served for the players' app API
// (/api/v1/app/…), where the club is named in the path and every request
// runs as that club (lib/app-api.ts), and for its home page ("/"), which the
// proxy rewrites to the club's own page from the club website templates
// (lib/club-website.ts: the club looked up again from the host, its rows read
// as it). The deployment's other pages, its admin, jobs and other APIs stay
// refused there: they are the deployment's club's (its Sanity content, its
// payment, calendar and bank integrations). A club's own API host
// (api.<custom domain>, listed in CLUB_API_HOSTS: lib/club-api-host.ts) is
// served for the players' app API only.
import { classifyHost, decideHost, hostKey, normalizeHost, refusalStatus, type HostDecision, type LookupResult, type RoutingOptions } from "@luvallplay/core/host-routing";
import { defaultTenantSlug } from "./tenant-members.ts";
import { multiClubActive } from "./tenant-settings.ts";
import { customDomainOfApiHost } from "./club-api-host.ts";

export type Db = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> };

export type RoutingMode = "off" | "shadow" | "enforce";

export function routingMode(): RoutingMode {
  const v = process.env.TENANT_ROUTING?.trim().toLowerCase();
  if (!v || v === "off") return "off";
  if (v === "shadow") return "shadow";
  return "enforce";
}

/** The region this deployment is. Sydney unless REGION says otherwise (the first region, §6.9). */
export function deploymentRegion(): string {
  return process.env.REGION?.trim().toLowerCase() || "syd";
}

const list = (v: string | undefined) => (v ?? "").split(",").map((s) => normalizeHost(s)).filter((s): s is string => Boolean(s));

/**
 * The deployment's own club's website host, from NEXT_PUBLIC_SITE_URL (the
 * address its emails link to), so the host most requests arrive on needs no
 * lookup at all (the compute diet: a crawler on the home page every two
 * minutes kept the database awake). Only a club's own domain, or the
 * deployment's own club's subdomain: never a platform host (the marketing
 * site, app, admin, api) or another club's subdomain, whatever the setting says.
 */
export function ownSiteHost(siteUrl: string | undefined, platformDomains: readonly string[], tenant: string): string | null {
  let host: string | null = null;
  try {
    host = siteUrl?.trim() ? normalizeHost(new URL(siteUrl.trim()).host) : null;
  } catch {
    return null;
  }
  if (!host) return null;
  const { kind, slug } = classifyHost(host, { platformDomains, deploymentHosts: [] });
  if (kind === "custom-domain") return host;
  if (kind === "club-subdomain" && slug === tenant) return host;
  return null;
}

export function routingOptions(): RoutingOptions {
  const listed = list(process.env.PLATFORM_DOMAINS);
  const platformDomains = listed.length ? listed : ["luvallplay.com", "luvallplay.org", "luvallplay.nz", "luvallplay.vn"];
  const deploymentTenant = defaultTenantSlug();
  const site = ownSiteHost(process.env.NEXT_PUBLIC_SITE_URL, platformDomains, deploymentTenant);
  // The hosting provider's own names for this deployment (Vercel sets these),
  // plus any named in DEPLOYMENT_HOSTS, plus the club's own website host,
  // plus localhost outside production.
  const deploymentHosts = [
    ...list(process.env.VERCEL_URL),
    ...list(process.env.VERCEL_BRANCH_URL),
    ...list(process.env.VERCEL_PROJECT_PRODUCTION_URL),
    ...list(process.env.DEPLOYMENT_HOSTS),
    ...(site ? [site] : []),
    ...(process.env.NODE_ENV === "production" ? [] : ["localhost", "127.0.0.1"]),
  ];
  return {
    region: deploymentRegion(),
    platformDomains,
    deploymentHosts,
    deploymentTenant,
  };
}

// ── The lookup ──────────────────────────────────────────────────────────────

type Fetch = (url: string, init?: { signal?: AbortSignal }) => Promise<{ status: number; json: () => Promise<unknown> }>;

/** Reads one host from Edge Config. null = no such key; undefined = couldn't answer. */
export async function edgeConfigLookup(connection: string, host: string, fetchImpl: Fetch = fetch): Promise<LookupResult> {
  try {
    const url = new URL(connection);
    const token = url.searchParams.get("token");
    const id = url.pathname.replace(/^\/+|\/+$/g, "");
    if (!token || !id) return undefined;
    const res = await fetchImpl(`${url.origin}/${id}/item/${hostKey(host)}?token=${encodeURIComponent(token)}`, { signal: AbortSignal.timeout(1500) });
    if (res.status === 404) return null;
    if (res.status !== 200) return undefined;
    const v = (await res.json()) as { tenant?: unknown; region?: unknown } | null;
    if (!v || typeof v.tenant !== "string" || typeof v.region !== "string") return undefined;
    return { tenant: v.tenant, region: v.region };
  } catch {
    return undefined;
  }
}

/** Reads one host from the tenants table (the source of truth the Edge Config copy is made from). */
export async function databaseLookup(db: Db, host: string, options: Pick<RoutingOptions, "platformDomains" | "deploymentHosts">): Promise<LookupResult> {
  try {
    const { kind, slug } = classifyHost(host, options);
    let { rows } =
      kind === "club-subdomain"
        ? await db.query(`SELECT slug, region FROM tenants WHERE slug = $1 LIMIT 1`, [slug])
        : await db.query(`SELECT slug, region FROM tenants WHERE custom_domain = $1 LIMIT 1`, [host]);
    // A club's own API host (api.<custom domain>), only when CLUB_API_HOSTS lists it and MULTI_CLUB is on (lib/club-api-host.ts).
    const apiOf = kind === "custom-domain" && rows.length === 0 ? customDomainOfApiHost(host) : null;
    if (apiOf) ({ rows } = await db.query(`SELECT slug, region FROM tenants WHERE custom_domain = $1 LIMIT 1`, [apiOf]));
    if (rows.length === 0) return null;
    return { tenant: rows[0].slug as string, region: rows[0].region as string };
  } catch {
    return undefined;
  }
}

// Kept half an hour (was a minute: with a request every few minutes, every one
// asked the database). A club's hosts change rarely, and a change made on an
// instance clears that instance's copy (resetRoutingCache). When the lookup
// can't answer, the last answer for the host stands for up to a day.
export const ROUTING_TTL_MS = 30 * 60_000;
const STALE_OK_MS = 24 * 3600_000;
const cache = new Map<string, { at: number; entry: LookupResult }>();

/** For tests, and after a club's hosts change. */
export function resetRoutingCache(): void {
  cache.clear();
  shadowSeen.clear();
}

/** The lookup this deployment uses: Edge Config, then the database; answers are kept for a minute. */
export function hostLookup(db: Db, options: RoutingOptions, now: () => number = Date.now, fetchImpl: Fetch = fetch): (host: string) => Promise<LookupResult> {
  return async (host) => {
    const hit = cache.get(host);
    if (hit && now() - hit.at < ROUTING_TTL_MS) return hit.entry;
    const connection = process.env.EDGE_CONFIG?.trim();
    let entry: LookupResult = connection ? await edgeConfigLookup(connection, host, fetchImpl) : undefined;
    // Not in the copy, or the copy can't answer: ask the source.
    if (!entry) {
      const fromDb = await databaseLookup(db, host, options);
      entry = fromDb === undefined ? (entry === null ? null : undefined) : fromDb;
    }
    // "Couldn't answer" is never remembered: the next request asks again. Meanwhile the last answer stands.
    if (entry === undefined) return hit && now() - hit.at < STALE_OK_MS ? hit.entry : undefined;
    if (cache.size > 500) cache.clear();
    cache.set(host, { at: now(), entry });
    return entry;
  };
}

// ── The decision for a request ──────────────────────────────────────────────

export type RouteVerdict =
  /**
   * `appApiOnly`: served for the players' app API only (MULTI_CLUB): another club of this region, or a club's own API
   * host (`apiHost`, lib/club-api-host.ts). `otherClub`: the host is another club's than the deployment's own.
   */
  | { serve: true; decision: HostDecision; appApiOnly?: true; otherClub?: true; apiHost?: true }
  | { serve: false; decision: HostDecision; status: number; reason: string };

/** The players' app API, where a request names its club in the path and runs as it (lib/app-api.ts). */
export const APP_API_PREFIX = "/api/v1/app/";

/**
 * The verdict for one path: another club's host (MULTI_CLUB) is served for
 * the players' app API only; its pages and every other route are refused,
 * as one club per deployment refuses them.
 */
export function verdictForPath(verdict: RouteVerdict, path: string): RouteVerdict {
  if (verdict.serve && verdict.appApiOnly && !path.startsWith(APP_API_PREFIX)) return { serve: false, decision: verdict.decision, status: 404, reason: "another-club" };
  return verdict;
}

/**
 * Whether this request is another club's home page, served from the club
 * website templates (MULTI_CLUB, owner's decision 1; lib/club-website.ts):
 * a GET or HEAD of "/" on the host of another club of this region (not a
 * club's API host). The request proxy rewrites it to that page; every other
 * page of another club's host is still refused (verdictForPath).
 */
export function isOtherClubHome(verdict: RouteVerdict, path: string, method: string): boolean {
  return verdict.serve && verdict.otherClub === true && !verdict.apiHost && path === "/" && (method === "GET" || method === "HEAD");
}

/** Whether this deployment serves the host, and if not, with which status. */
export async function routeHost(
  db: Db,
  rawHost: string | null | undefined,
  options: RoutingOptions = routingOptions(),
  lookup = hostLookup(db, options),
  multiClub = multiClubActive(),
): Promise<RouteVerdict> {
  const decision = await decideHost(rawHost, lookup, options);
  if (decision.action === "serve") {
    // A club's own API host is for the players' app API only, whichever club it is (no website, admin or jobs on it).
    const host = normalizeHost(rawHost);
    const apiHost = multiClub && host !== null && customDomainOfApiHost(host) !== null;
    if (decision.tenant !== options.deploymentTenant) {
      // decideHost has already refused another region's club (421): this is one of ours.
      if (multiClub) return { serve: true, decision, appApiOnly: true, otherClub: true, ...(apiHost ? { apiHost: true as const } : {}) };
      // One club per deployment.
      return { serve: false, decision, status: 404, reason: "another-club" };
    }
    return apiHost ? { serve: true, decision, appApiOnly: true, apiHost: true } : { serve: true, decision };
  }
  if (decision.action === "platform") {
    // The platform's own sites (marketing, app, admin, api: §6.4) aren't part of this deployment yet.
    return { serve: false, decision, status: 404, reason: `platform-${decision.kind}` };
  }
  const status = refusalStatus(decision) ?? 404;
  return { serve: false, decision, status, reason: decision.action === "wrong-region" ? "wrong-region" : decision.reason };
}

// A refused host goes on the shadow record once per server instance (and at
// most 50 distinct hosts, so a scanner can't fill the log).
const shadowSeen = new Set<string>();
export function firstRefusalOf(host: string): boolean {
  if (shadowSeen.has(host) || shadowSeen.size >= 50) return false;
  shadowSeen.add(host);
  return true;
}

/**
 * The hosts the club should answer on, checked through the same lookup the
 * requests use: the daily shadow heartbeat's routing check. Empty = clean.
 */
export async function routingSelfCheck(db: Db, options: RoutingOptions = routingOptions()): Promise<{ checked: string[]; differences: string[] }> {
  const { rows } = await db.query(`SELECT slug, custom_domain FROM tenants WHERE slug = $1`, [options.deploymentTenant]);
  const differences: string[] = [];
  const checked: string[] = [];
  if (rows.length === 0) return { checked, differences: [`no club "${options.deploymentTenant}" in tenants`] };
  const custom = normalizeHost(rows[0].custom_domain as string | null);
  const hosts = [`${options.deploymentTenant}.${options.platformDomains[0]}`, ...(custom ? [custom, `www.${custom}`] : [])];
  const lookup = hostLookup(db, options);
  for (const host of hosts) {
    checked.push(host);
    const verdict = await routeHost(db, host, options, lookup);
    if (!verdict.serve) differences.push(`${host}: ${verdict.reason} (${verdict.status})`);
  }
  return { checked, differences };
}
