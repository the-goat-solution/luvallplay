// A club's own API address (MULTI_CLUB, Phase 3 step 11, owner's decision 6):
// the players' app reaches a club with its own domain at
// https://api.<custom domain>/api/v1/app, rather than the region's one host,
// but only when that host is VERIFIED to be served here. A wrong host would
// break the app for that club, so this is conservative:
//
//   1. MULTI_CLUB is active (flag off: the region's host, exactly as before);
//   2. the club has a custom domain (tenants.custom_domain) and is of this
//      deployment's region;
//   3. `api.<custom domain>` is listed in CLUB_API_HOSTS: the operator's
//      statement that the host is attached to this deployment (DNS and TLS
//      done). Nothing is guessed from DNS at request time.
//
// Anything else: the region's host (lib/app-api.ts apiBaseForRegion). The
// app still only sends a session to a host its build trusts (apps/app
// lib/api-host.ts), and falls back to its home host otherwise.
//
// Routing (lib/tenant-routing.ts) knows a listed host as its club's, for the
// players' app API only, so requests to it are served as that club.
import { normalizeHost } from "@luvallplay/core/host-routing";
import { deploymentRegion } from "./tenant-routing.ts";
import { multiClubActive } from "./tenant-settings.ts";

type Env = Record<string, string | undefined>;
type Db = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> };

/** The hosts CLUB_API_HOSTS lists (normalised; only `api.` hosts count). */
export function verifiedClubApiHosts(env: Env = process.env): Set<string> {
  const out = new Set<string>();
  for (const raw of (env.CLUB_API_HOSTS ?? "").split(",")) {
    const host = normalizeHost(raw);
    if (host && host.startsWith("api.") && host.split(".").length >= 3) out.add(host);
  }
  return out;
}

/** The API host a club with this custom domain would have: api.<domain>; null without a usable domain. */
export function clubApiHostOf(customDomain: string | null | undefined): string | null {
  const domain = normalizeHost(customDomain);
  if (!domain || domain.startsWith("api.")) return null;
  return normalizeHost(`api.${domain}`);
}

/** The club's own API base when it is verified to be served here (rules 1–3 above), else null. */
export function verifiedClubApiBase(club: { region: string; customDomain: string | null | undefined }, env: Env = process.env): string | null {
  if (!multiClubActive(env) || club.region !== deploymentRegion()) return null;
  const host = clubApiHostOf(club.customDomain);
  return host && verifiedClubApiHosts(env).has(host) ? `https://${host}/api/v1/app` : null;
}

/**
 * The verified API base of each named club that has one (slug → base), in one
 * read of tenants (a platform table). Empty, with no read at all, when no
 * host is listed or MULTI_CLUB is off: the usual case.
 */
export async function verifiedClubApiBases(db: Db, slugs: readonly string[], env: Env = process.env): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (slugs.length === 0 || !multiClubActive(env) || verifiedClubApiHosts(env).size === 0) return out;
  const { rows } = await db.query(`SELECT slug, region, custom_domain FROM tenants WHERE slug = ANY($1::text[]) AND custom_domain IS NOT NULL`, [[...new Set(slugs)]]);
  for (const r of rows) {
    const base = verifiedClubApiBase({ region: String(r.region), customDomain: r.custom_domain as string | null }, env);
    if (base) out.set(String(r.slug), base);
  }
  return out;
}

/** For a listed club API host (api.<custom domain>), the custom domain it stands for; null otherwise. */
export function customDomainOfApiHost(host: string, env: Env = process.env): string | null {
  if (!multiClubActive(env) || !verifiedClubApiHosts(env).has(host)) return null;
  return host.slice("api.".length);
}
