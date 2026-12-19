// Phase 3 step 11: several clubs per deployment (MULTI_CLUB), with tenant
// isolation enforced. Design note: docs/superpowers/plans/2026-12-18-step-11-multi-club.md.
//
// Two parts:
//
// 1. Pure rules (no database): when MULTI_CLUB takes effect (only "on", only
//    with row-level security enforced, only with the app's own login on
//    production), host routing with and without it, the scheduled jobs whose
//    module gate moves into their loop, and the per-club brand, names and site
//    address with the flag on and off.
//
// 2. Over HTTP, through the real route files and the real wrapper
//    (lib/app-api.ts), on a real Postgres under TENANT_SCOPE=enforce with two
//    clubs of one region on one deployment: Three Wolves (the deployment's
//    club, id 1) and a synthetic "Kea Shuttlers". Proves that a request for
//    one club can't read or write the other's members, polls, join requests,
//    config or roles; that the flag off is exactly the old behaviour; that an
//    unknown, suspended, other-region or (for the public) set-up club is a
//    404 with the same body as before; that caches are per club; and that
//    migration 0071 (player_clubs_of) is additive and narrow.
//
// Needs Postgres (DATA_GUARD_TEST_URL's server) for part 2. CI sets
// DATA_GUARD_REQUIRE_DB=1, so it can't be skipped silently. Made-up people
// only (the golden seed): 1 Olivia (Three Wolves owner, platform admin), 2 Adam
// (Three Wolves admin), 3 Mia (Three Wolves member); 901+ are made here.
import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import pg from "pg";
import { ENDPOINTS, type Endpoint } from "@luvallplay/api/contract";
import type { LookupResult, RoutingOptions } from "@luvallplay/core/host-routing";
import { migrate } from "../scripts/db/migrate.mjs";
import { clubMarkerKey, multiClubActive, multiClubSetting, otherClubInContext } from "../lib/tenant-settings.ts";
import { APP_API_PREFIX, databaseLookup, isOtherClubHome, resetRoutingCache, routeHost, verdictForPath } from "../lib/tenant-routing.ts";
import { clubApiHostOf, verifiedClubApiBase, verifiedClubApiHosts } from "../lib/club-api-host.ts";
import { forgetSurfaceMemo, recordSurface } from "../lib/surface-seen.ts";
import { runAsClub } from "../lib/tenant-context.ts";
import { LOOPED_CRONS } from "../lib/looped-crons.ts";
import { applyClubBrand, BUILT_IN_BRAND, clubShortName, currentClubBrand } from "../lib/club-brand.ts";
import { applyClubTerms, applyOtherClubWords, pointsName } from "../lib/club-terms.ts";
import { clubSiteUrl, forgetClubSites, rememberClubSite } from "../lib/club-site-url.ts";
import { format } from "@luvallplay/i18n";

const BASE_URL = process.env.DATA_GUARD_TEST_URL;
const REQUIRE_DB = process.env.DATA_GUARD_REQUIRE_DB === "1";
const NAME = `multi_club_${process.pid}`;
const SEED = fs.readFileSync(new URL("./fixtures/golden/seed.sql", import.meta.url), "utf8");
const APP_DIR = new URL("../app/api/v1/app", import.meta.url).pathname;
const CRON_DIR = new URL("../app/api/cron", import.meta.url).pathname;
const routeFile = (e: Endpoint) => `${APP_DIR}${e.path.replace(/\{(\w+)\}/g, "[$1]")}/route.ts`;

/** Runs `fn` with these environment settings, then puts every one back. */
function withEnv<T>(vars: Record<string, string | undefined>, fn: () => T): T {
  const saved = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  const restore = () => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  };
  for (const [k, v] of Object.entries(vars)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    const out = fn();
    if (out instanceof Promise) return out.finally(restore) as T;
    restore();
    return out;
  } catch (err) {
    restore();
    throw err;
  }
}

// ── 1. Pure rules ───────────────────────────────────────────────────────────

describe("MULTI_CLUB: when it takes effect", () => {
  test("only the exact word \"on\" asks for it; off, unset or a typo is one club per deployment", () => {
    for (const v of [undefined, "", "off", "true", "1", "yes", "onn", "o n"]) {
      const s = multiClubSetting({ MULTI_CLUB: v, TENANT_SCOPE: "enforce" });
      assert.equal(s.active, false, String(v));
      assert.equal(!s.active && s.requested, false, `${String(v)} is not a request`);
    }
    assert.equal(multiClubActive({ MULTI_CLUB: " ON ", TENANT_SCOPE: "enforce" }), true, "case and spaces don't matter");
  });

  test("it needs row-level security enforced: off or shadow keep one club, and say why", () => {
    for (const scope of [undefined, "off", "shadow", "SHADOW"]) {
      const s = multiClubSetting({ MULTI_CLUB: "on", TENANT_SCOPE: scope });
      assert.equal(s.active, false, String(scope));
      assert.equal(!s.active && s.requested, true);
      assert.match(!s.active ? s.reason : "", /TENANT_SCOPE=enforce/);
    }
    assert.equal(multiClubActive({ MULTI_CLUB: "on", TENANT_SCOPE: "enforce" }), true);
    assert.equal(multiClubActive({ MULTI_CLUB: "on", TENANT_SCOPE: "enforec" }), true, "an unknown scope enforces (lib/database.ts), so it counts");
    assert.equal(multiClubActive({ MULTI_CLUB: "on", TENANT_SCOPE: "off", APP_DATABASE_URL: "postgres://app@db/x" }), true, "the app's own login always enforces");
  });

  test("on production it also needs the app's own login (stepElevenLive)", () => {
    const prod = { VERCEL_ENV: "production", TENANT_SLUG: "three-wolves", MULTI_CLUB: "on", TENANT_SCOPE: "enforce" };
    const s = multiClubSetting(prod);
    assert.equal(s.active, false);
    assert.match(!s.active ? s.reason : "", /APP_DATABASE_URL/);
    assert.equal(multiClubActive({ ...prod, APP_DATABASE_URL: "postgres://app@db/x" }), true);
    assert.equal(multiClubActive({ ...prod, APP_DATABASE_URL: "undefined" }), false, "the string Vercel writes for a missing value isn't a login");
  });

  test("otherClubInContext: null outside a club's run, for the deployment's own club, and with the flag off", async () => {
    await withEnv({ TENANT_SLUG: "three-wolves", MULTI_CLUB: "on", TENANT_SCOPE: "enforce", VERCEL_ENV: undefined }, async () => {
      assert.equal(otherClubInContext(), null);
      assert.equal(await runAsClub("three-wolves", async () => otherClubInContext()), null);
      assert.equal(await runAsClub("kea-shuttlers", async () => otherClubInContext()), "kea-shuttlers");
    });
    await withEnv({ TENANT_SLUG: "three-wolves", MULTI_CLUB: undefined, TENANT_SCOPE: "enforce" }, async () => {
      assert.equal(await runAsClub("kea-shuttlers", async () => otherClubInContext()), null, "flag off: the process's one club, as before");
    });
  });
});

describe("MULTI_CLUB: host routing", () => {
  const OPTIONS: RoutingOptions = { region: "syd", platformDomains: ["luvallplay.com"], deploymentHosts: ["club-abc123.vercel.app"], deploymentTenant: "three-wolves" };
  const TABLE: Record<string, LookupResult> = {
    "three-wolves.luvallplay.com": { tenant: "three-wolves", region: "syd" },
    "kea-shuttlers.luvallplay.com": { tenant: "kea-shuttlers", region: "syd" },
    "keashuttlers.example": { tenant: "kea-shuttlers", region: "syd" },
    "hanoi-smash.luvallplay.com": { tenant: "hanoi-smash", region: "han" },
  };
  const lookup = async (host: string) => (host in TABLE ? TABLE[host] : null);
  const db = { query: async () => ({ rows: [] }) };
  const route = (host: string, multi: boolean) => routeHost(db, host, OPTIONS, lookup, multi);

  test("flag off: another club of the region is refused (404 another-club), exactly as before", async () => {
    for (const host of ["kea-shuttlers.luvallplay.com", "keashuttlers.example"]) {
      const v = await route(host, false);
      assert.deepEqual(v.serve ? null : [v.status, v.reason], [404, "another-club"], host);
    }
    assert.equal((await route("three-wolves.luvallplay.com", false)).serve, true);
    assert.equal((await route("club-abc123.vercel.app", false)).serve, true, "the deployment's own names serve its club");
  });

  test("flag on: another club of the region is served for the players' app API only", async () => {
    const v = await route("kea-shuttlers.luvallplay.com", true);
    assert.deepEqual(v.serve && v.appApiOnly, true);
    assert.equal(verdictForPath(v, `${APP_API_PREFIX}clubs/kea-shuttlers/config`).serve, true);
    for (const path of ["/", "/login", "/admin", "/api/admin/players", "/api/v1/integrations", "/api/cron/send-roster", "/api/v1/app"]) {
      const p = verdictForPath(v, path);
      assert.deepEqual(p.serve ? null : [p.status, p.reason], [404, "another-club"], path);
    }
    // The deployment's own club is unchanged; another region and unknown hosts are still refused.
    const own = await route("three-wolves.luvallplay.com", true);
    assert.equal(own.serve && !own.appApiOnly, true);
    assert.equal(verdictForPath(own, "/admin").serve, true);
    const han = await route("hanoi-smash.luvallplay.com", true);
    assert.deepEqual(han.serve ? null : han.status, 421);
    const unknown = await route("nobody.luvallplay.com", true);
    assert.deepEqual(unknown.serve ? null : unknown.status, 404);
  });
});

test("MULTI_CLUB: each job whose module gate moves into the loop does loop over the clubs", () => {
  assert.ok(LOOPED_CRONS.size >= 10);
  for (const path of LOOPED_CRONS) {
    const file = `${CRON_DIR}${path.slice("/api/cron".length)}/route.ts`;
    assert.ok(fs.existsSync(file), `${path}: no route file`);
    assert.match(fs.readFileSync(file, "utf8"), /forEachClub\(/, `${path} must run per club (lib/tenant-context.ts forEachClub)`);
  }
  // Jobs that don't loop keep the proxy's gate.
  for (const notLooped of ["/api/cron/market-expire", "/api/cron/moderation-deadlines", "/api/cron/app-cutover"]) assert.equal(LOOPED_CRONS.has(notLooped), false, notLooped);
});

describe("MULTI_CLUB: the brand, names and site address follow the club the work runs as", () => {
  const ENV = { TENANT_SLUG: "three-wolves", TENANT_SCOPE: "enforce", NEXT_PUBLIC_SITE_URL: "https://www.threewolvesbadminton.org", PLATFORM_DOMAINS: undefined, VERCEL_ENV: undefined };
  const kea = { ...BUILT_IN_BRAND, slug: "kea-shuttlers", name: "Kea Shuttlers Club", shortName: "Kea", contactEmail: "hello@kea.example", bankAccountName: "KEA", bankAccountNumber: "00-0000-0000000-00" };
  beforeEach(() => forgetClubSites());

  test("flag on: another club's work says its own name, terms and address; never the deployment's", async () => {
    const { getSiteUrl } = await import("../lib/email-layout.ts");
    await withEnv({ ...ENV, MULTI_CLUB: "on" }, async () => {
      const own = currentClubBrand();
      const ownPoints = pointsName();
      await runAsClub("kea-shuttlers", async () => {
        // Before anything is applied: neutral, never Three Wolves'.
        assert.equal(clubShortName(), "kea-shuttlers");
        assert.equal(currentClubBrand().bankAccountNumber, "", "no other club's bank account");
        assert.equal(currentClubBrand().contactEmail, "", "no other club's inbox");
        assert.equal(pointsName(), "Points");
        assert.equal(getSiteUrl(), "https://kea-shuttlers.luvallplay.com");
        // Another club's brand can't be put under this one's name.
        applyClubBrand({ ...BUILT_IN_BRAND });
        assert.equal(clubShortName(), "kea-shuttlers");
        applyClubBrand(kea);
        applyClubTerms({ pointsName: "Kea Points", visionName: "Kea Vision" });
        applyOtherClubWords({ clubName: "Kea", city: "Napier" });
        rememberClubSite("kea-shuttlers", "KeaShuttlers.example");
        assert.equal(clubShortName(), "Kea");
        assert.equal(pointsName(), "Kea Points");
        assert.equal(format("{clubName} in {city}: {pointsName}"), "Kea in Napier: Kea Points");
        assert.equal(getSiteUrl(), "https://keashuttlers.example");
      });
      // The deployment's own club is untouched by all of that.
      assert.deepEqual(currentClubBrand(), own);
      assert.equal(pointsName(), ownPoints);
      assert.equal(getSiteUrl(), "https://www.threewolvesbadminton.org");
      assert.equal(await runAsClub("three-wolves", async () => getSiteUrl()), "https://www.threewolvesbadminton.org");
    });
  });

  test("flag off: exactly as before: one brand, one set of names, NEXT_PUBLIC_SITE_URL, whatever club a job runs as", async () => {
    const { getSiteUrl } = await import("../lib/email-layout.ts");
    await withEnv({ ...ENV, MULTI_CLUB: undefined }, async () => {
      const own = currentClubBrand();
      await runAsClub("kea-shuttlers", async () => {
        assert.deepEqual(currentClubBrand(), own);
        assert.equal(getSiteUrl(), "https://www.threewolvesbadminton.org");
      });
    });
  });

  test("a club's address: its custom domain, else <slug>.<first platform domain>; nothing else goes into it", () => {
    assert.equal(clubSiteUrl("kea-shuttlers", null, {}), "https://kea-shuttlers.luvallplay.com");
    assert.equal(clubSiteUrl("kea-shuttlers", "WWW.Kea.Example", {}), "https://kea.example");
    assert.equal(clubSiteUrl("kea-shuttlers", null, { PLATFORM_DOMAINS: "luvallplay.vn, luvallplay.com" }), "https://kea-shuttlers.luvallplay.vn");
    assert.equal(clubSiteUrl("evil.com/x", null, {}), "https://luvallplay.com", "a slug that isn't one isn't put in an address");
    assert.equal(clubSiteUrl("kea", "javascript:alert(1)", {}), "https://kea.luvallplay.com", "a custom domain that isn't a host is ignored");
  });
});

describe("MULTI_CLUB: per-club markers, rate limits' memos and the club's own API host", () => {
  const ENV = { TENANT_SLUG: "three-wolves", TENANT_SCOPE: "enforce", VERCEL_ENV: undefined, CLUB_API_HOSTS: undefined, REGION: undefined };

  test("stats and points markers: the deployment's club keeps its key; another club's run gets its own (flag off: one key)", async () => {
    await withEnv({ ...ENV, MULTI_CLUB: "on" }, async () => {
      assert.equal(clubMarkerKey("stats_history_backfilled_at"), "stats_history_backfilled_at");
      assert.equal(await runAsClub("three-wolves", async () => clubMarkerKey("stats_history_backfilled_at")), "stats_history_backfilled_at");
      assert.equal(await runAsClub("kea-shuttlers", async () => clubMarkerKey("stats_history_backfilled_at")), "stats_history_backfilled_at@kea-shuttlers");
    });
    await withEnv({ ...ENV, MULTI_CLUB: undefined }, async () => {
      assert.equal(await runAsClub("kea-shuttlers", async () => clubMarkerKey("points_recalc_x")), "points_recalc_x", "flag off: exactly as before");
    });
  });

  test("where members use their account: one memo per club, each in its own day", async () => {
    forgetSurfaceMemo();
    const written: unknown[][] = [];
    const db = { query: async (_text: string, params?: unknown[]) => (written.push(params ?? []), { rows: [], rowCount: 1 }) };
    const now = new Date("2026-12-19T10:00:00Z");
    assert.equal(await recordSurface(db, 7, "app_ios", { timeZone: "Pacific/Auckland", now }), true);
    assert.equal(await recordSurface(db, 7, "app_ios", { timeZone: "Pacific/Auckland", now }), false, "once a day for the deployment's club");
    assert.equal(await recordSurface(db, 7, "app_ios", { timeZone: "Asia/Ho_Chi_Minh", now, club: "hanoi-friends" }), true, "another club counts its own day");
    assert.equal(await recordSurface(db, 7, "app_ios", { timeZone: "Asia/Ho_Chi_Minh", now, club: "hanoi-friends" }), false);
    assert.equal(await recordSurface(db, 7, "app_ios", { timeZone: "Pacific/Auckland", now }), false, "and doesn't wipe the deployment's memo");
    assert.equal(written.length, 2);
    assert.equal(written[1][4], "Asia/Ho_Chi_Minh", "the day is counted in that club's time zone");
    forgetSurfaceMemo();
  });

  test("a club's own API host: only api.<custom domain>, only when listed in CLUB_API_HOSTS, only with the flag, only in this region", () => {
    assert.deepEqual([...verifiedClubApiHosts({ CLUB_API_HOSTS: " API.Kea.Example , kea.example, api.x, junk host, api.three.example" })], ["api.kea.example", "api.three.example"], "api.<domain> hosts only");
    assert.equal(clubApiHostOf("WWW.Kea.Example"), "api.kea.example");
    assert.equal(clubApiHostOf("api.kea.example"), null, "a domain that is already an API host isn't nested");
    assert.equal(clubApiHostOf(null), null);
    const kea = { region: "syd", customDomain: "kea.example" };
    const on = { ...ENV, MULTI_CLUB: "on", CLUB_API_HOSTS: "api.kea.example" };
    assert.equal(verifiedClubApiBase(kea, on), "https://api.kea.example/api/v1/app");
    assert.equal(verifiedClubApiBase(kea, { ...on, MULTI_CLUB: undefined }), null, "flag off: the region's host, as before");
    assert.equal(verifiedClubApiBase(kea, { ...on, CLUB_API_HOSTS: "api.other.example" }), null, "not listed: never guessed");
    assert.equal(verifiedClubApiBase({ ...kea, customDomain: null }, on), null, "no custom domain: the region's host");
    assert.equal(withEnv({ REGION: "syd" }, () => verifiedClubApiBase({ ...kea, region: "han" }, on)), null, "another region's club: not here");
  });

  test("routing: a listed club API host is its club's, for the app API only; unlisted or flag off, unknown as before", async () => {
    const OPTIONS: RoutingOptions = { region: "syd", platformDomains: ["luvallplay.com"], deploymentHosts: ["club-abc123.vercel.app"], deploymentTenant: "three-wolves" };
    const domains: Record<string, { slug: string; region: string }> = { "kea.example": { slug: "kea-shuttlers", region: "syd" }, "threewolves.example": { slug: "three-wolves", region: "syd" } };
    const db = { query: async (_text: string, params?: unknown[]) => ({ rows: domains[String(params?.[0])] ? [domains[String(params?.[0])]] : [] }) };
    const lookup = (host: string) => databaseLookup(db, host, OPTIONS);
    await withEnv({ ...ENV, MULTI_CLUB: "on", CLUB_API_HOSTS: "api.kea.example,api.threewolves.example" }, async () => {
      const kea = await routeHost(db, "api.kea.example", OPTIONS, lookup, true);
      assert.deepEqual(kea.serve && [kea.appApiOnly, kea.otherClub, kea.apiHost, kea.decision.action === "serve" && kea.decision.tenant], [true, true, true, "kea-shuttlers"]);
      assert.equal(verdictForPath(kea, `${APP_API_PREFIX}clubs/kea-shuttlers/config`).serve, true);
      assert.equal(verdictForPath(kea, "/").serve, false, "no website on an API host");
      assert.equal(isOtherClubHome(kea, "/", "GET"), false);
      const own = await routeHost(db, "api.threewolves.example", OPTIONS, lookup, true);
      assert.deepEqual(own.serve && [own.appApiOnly, own.otherClub, own.apiHost], [true, undefined, true], "the deployment's club's API host: the app API only too");
      assert.equal(verdictForPath(own, "/admin").serve, false);
      const unlisted = await routeHost(db, "api.other.example", OPTIONS, lookup, true);
      assert.deepEqual(unlisted.serve ? null : unlisted.status, 404);
    });
    await withEnv({ ...ENV, MULTI_CLUB: undefined, CLUB_API_HOSTS: "api.kea.example" }, async () => {
      const off = await routeHost(db, "api.kea.example", OPTIONS, lookup, false);
      assert.deepEqual(off.serve ? null : [off.status, off.reason], [404, "unknown-host"], "flag off: as before");
    });
  });

  test("another club's home page: GET or HEAD of / on another club's host only", async () => {
    const OPTIONS: RoutingOptions = { region: "syd", platformDomains: ["luvallplay.com"], deploymentHosts: ["club-abc123.vercel.app"], deploymentTenant: "three-wolves" };
    const TABLE: Record<string, LookupResult> = { "kea-shuttlers.luvallplay.com": { tenant: "kea-shuttlers", region: "syd" }, "three-wolves.luvallplay.com": { tenant: "three-wolves", region: "syd" } };
    const lookup = async (host: string) => (host in TABLE ? TABLE[host] : null);
    const db = { query: async () => ({ rows: [] }) };
    const kea = await routeHost(db, "kea-shuttlers.luvallplay.com", OPTIONS, lookup, true);
    assert.equal(isOtherClubHome(kea, "/", "GET"), true);
    assert.equal(isOtherClubHome(kea, "/", "HEAD"), true);
    for (const [path, method] of [["/", "POST"], ["/login", "GET"], ["/admin", "GET"], ["/gallery", "GET"], ["/club-website", "GET"]]) assert.equal(isOtherClubHome(kea, path, method), false, `${method} ${path}`);
    assert.equal(isOtherClubHome(await routeHost(db, "three-wolves.luvallplay.com", OPTIONS, lookup, true), "/", "GET"), false, "the deployment's own club: its own pages");
    assert.equal(isOtherClubHome(await routeHost(db, "kea-shuttlers.luvallplay.com", OPTIONS, lookup, false), "/", "GET"), false, "flag off: refused as before");
  });
});

// ── 2. Over HTTP, two clubs on one deployment, row-level security enforced ──

type Json = Record<string, unknown> & { error?: string; action?: string };

describe("two clubs, one deployment, TENANT_SCOPE=enforce", { skip: !BASE_URL && !REQUIRE_DB ? "set DATA_GUARD_TEST_URL" : false }, () => {
  const urlFor = (db: string) => {
    const u = new URL(BASE_URL!);
    u.pathname = `/${db}`;
    return u.toString();
  };
  const saved = { ...process.env };
  let admin: pg.Client;
  let database: typeof import("../lib/database.ts");
  const sha = (s: string) => createHash("sha256").update(s).digest("hex");
  const tokens = new Map<number, string>();
  const [OLIVIA, ADAM, MIA] = [1, 2, 3];
  const [KEA_OWNER, KEA_MEMBER, BOTH, NOBODY, SETUP_MEMBER, ASKER] = [901, 902, 903, 904, 905, 906];
  let KEA = 0;
  let SETUP = 0;

  type Handler = (request: Request, args: { params: Promise<Record<string, string>> }) => Promise<Response>;
  async function call(id: string, playerId: number | null, o: { club?: string; id?: number | string; body?: unknown; query?: string } = {}) {
    const e = (ENDPOINTS as Record<string, Endpoint>)[id];
    const mod = (await import(routeFile(e))) as Record<string, Handler>;
    const params: Record<string, string> = { ...(e.path.includes("{club}") ? { club: o.club ?? "three-wolves" } : {}), ...(e.path.includes("{id}") ? { id: String(o.id ?? 1) } : {}) };
    const path = e.path.replace(/\{(\w+)\}/g, (_, k: string) => encodeURIComponent(params[k]));
    const hasBody = e.method !== "GET" && e.method !== "DELETE";
    const headers: Record<string, string> = { "content-type": "application/json", host: "club-abc123.vercel.app" };
    if (playerId !== null) headers.authorization = `Bearer ${tokens.get(playerId)}`;
    const r = await mod[e.method](
      new Request(`https://club-abc123.vercel.app/api/v1/app${path}${o.query ?? ""}`, { method: e.method, headers, ...(hasBody ? { body: JSON.stringify(o.body ?? {}) } : {}) }),
      { params: Promise.resolve(params) },
    );
    return { status: r.status, json: (await r.json()) as Json };
  }
  // Not this club's admin: 403, "forbidden" (a member without the role) or "not_member" (not in the club at all).
  const REFUSED = /^403 (forbidden|not_member)$/;
  const said = (r: { status: number; json: Json }) => `${r.status} ${r.json.error ?? r.json.action ?? ""}`.trim();
  async function person(id: number, first: string) {
    await admin.query(`INSERT INTO players (id, email, first_name, last_name, created_via) VALUES ($1, $2, $3, 'Golden', 'signup')`, [id, `multi${id}@golden.test`, first]);
    const token = `multi-club-${process.pid}-${id}`;
    tokens.set(id, token);
    await admin.query(`INSERT INTO player_sessions (player_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 day')`, [id, sha(token)]);
  }
  /** A club copied from Three Wolves' row with its own slug, name, region, status and terms, and Three Wolves' module rows. */
  async function club(slug: string, name: string, o: { region?: string; status?: string; privacy?: string; listed?: boolean; points?: string } = {}) {
    const id = (
      await admin.query(
        `INSERT INTO tenants (slug, name, status, country, region, timezone, currency, languages, sports, payment_mode, incorporated, stripe_status, bank_details, theme, terms)
         SELECT $1, $2, $3, 'NZ', $4, timezone, currency, languages, sports, payment_mode, 'no', 'none', '{}'::jsonb,
                jsonb_build_object('directory', jsonb_build_object('listed', $5::boolean, 'city', 'Napier')),
                jsonb_set(terms, '{points_name}', to_jsonb($6::text))
         FROM tenants WHERE slug = 'three-wolves' RETURNING id`,
        [slug, name, o.status ?? "active", o.region ?? "syd", o.listed ?? true, o.points ?? `${name} Points`],
      )
    ).rows[0].id as number;
    if (o.privacy) await admin.query(`UPDATE tenants SET privacy = $2 WHERE id = $1`, [id, o.privacy]);
    await admin.query(`INSERT INTO tenant_modules (tenant_id, module_id, enabled, settings, locked, lock_reason) SELECT $1, module_id, enabled, settings, locked, lock_reason FROM tenant_modules WHERE tenant_id = 1`, [id]);
    await admin.query(`INSERT INTO club_plans (tenant_id, plan_id) VALUES ($1, 'nz-badminton-free')`, [id]);
    return id;
  }
  const member = (tenant: number, user: number, role = "member") => admin.query(`INSERT INTO club_members (tenant_id, user_id, role, status) VALUES ($1, $2, $3, 'active') ON CONFLICT (tenant_id, user_id) DO UPDATE SET role = $3`, [tenant, user, role]);
  const env = (vars: Record<string, string | undefined>) => {
    for (const [k, v] of Object.entries(vars)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  };
  const ON = { MULTI_CLUB: "on", TENANT_SCOPE: "enforce" };
  const OFF = { MULTI_CLUB: undefined, TENANT_SCOPE: "enforce" };
  const forget = async () => {
    await admin.query(`DELETE FROM rate_limits`);
    (await import("../lib/club-join/guard.ts")).forgetPrivacy();
    (await import("../lib/club-config.ts")).resetClubConfigCache();
    (await import("../lib/club-modules.ts")).resetClubModulesCache();
    (await import("../lib/app-api.ts")).forgetStoredClubs();
    (await import("../lib/club-context.ts")).forgetEnteredClubs();
  };
  const kea = { club: "kea-shuttlers" };

  before(async () => {
    assert.ok(BASE_URL, "DATA_GUARD_TEST_URL must be set (DATA_GUARD_REQUIRE_DB=1)");
    const root = new pg.Client({ connectionString: urlFor("postgres") });
    await root.connect();
    await root.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await root.query(`CREATE DATABASE ${NAME}`);
    await root.end();
    admin = new pg.Client({ connectionString: urlFor(NAME) });
    await admin.connect();
    await migrate(admin, { log: () => {} });
    await admin.query(SEED);
    for (const id of [OLIVIA, ADAM, MIA]) {
      const token = `multi-club-${process.pid}-${id}`;
      tokens.set(id, token);
      await admin.query(`INSERT INTO player_sessions (player_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 day')`, [id, sha(token)]);
    }
    await admin.query(`INSERT INTO tenant_modules (tenant_id, module_id, enabled) VALUES (1, 'polls', TRUE) ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = TRUE`);
    await person(KEA_OWNER, "Kara");
    await person(KEA_MEMBER, "Kiri");
    await person(BOTH, "Bo");
    await person(NOBODY, "Nia");
    await person(SETUP_MEMBER, "Sam");
    await person(ASKER, "Ari");
    KEA = await club("kea-shuttlers", "Kea Shuttlers", { points: "Kea Points" });
    SETUP = await club("new-club", "New Club", { status: "setup" });
    await club("hanoi-smash", "Hanoi Smash", { region: "han" });
    await club("gone-club", "Gone Club", { status: "suspended" });
    await club("secret-club", "Secret Club", { privacy: "private" });
    await admin.query(`INSERT INTO club_roles (tenant_id, player_id, role) VALUES ($1, $2, 'owner')`, [KEA, KEA_OWNER]);
    await member(KEA, KEA_OWNER, "owner");
    await member(KEA, KEA_MEMBER);
    await member(KEA, BOTH);
    await member(1, BOTH);
    await member(SETUP, SETUP_MEMBER);
    process.env.POSTGRES_URL = urlFor(NAME);
    process.env.DATABASE_DRIVER = "postgres";
    process.env.RATE_LIMIT_STORE = "database";
    process.env.TENANT_SLUG = "three-wolves";
    process.env.MODULES_CACHE_MS = "0";
    process.env.POLLS_AVAILABILITY = "available";
    process.env.NEXT_PUBLIC_SITE_URL = "https://www.threewolvesbadminton.org";
    for (const k of ["APP_DATABASE_URL", "VERCEL_ENV", "POLLS_PILOT_TENANTS", "PLATFORM_DOMAINS", "API_BASE_SYD", "REGION"]) delete process.env[k];
    env(ON);
    database = await import("../lib/database.ts");
  });
  after(async () => {
    await database?.closeDatabase();
    process.env = saved;
    await admin?.end();
    const root = new pg.Client({ connectionString: urlFor("postgres") });
    await root.connect();
    await root.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await root.end();
  });
  beforeEach(async () => {
    env(ON);
    await forget();
  });

  test("flag off is the old behaviour: another club is 404 club_not_found, whoever asks, and the club list is this club's", async () => {
    env(OFF);
    const before = await call("clubs.config", null, kea);
    assert.deepEqual([before.status, before.json], [404, { error: "club_not_found" }]);
    for (const who of [KEA_OWNER, KEA_MEMBER, OLIVIA]) {
      assert.equal(said(await call("clubs.joinState", who, kea)), "404 club_not_found");
      assert.equal(said(await call("me.home", who, kea)), "404 club_not_found");
    }
    assert.equal((await call("clubs.config", null)).status, 200, "the deployment's own club, as before");
    const list = await call("clubs.list", KEA_MEMBER);
    assert.deepEqual((list.json.clubs as { slug: string }[]).map((c) => c.slug), ["three-wolves"], "only this deployment's club (it is public)");
    // Asked for, but with row-level security not enforced: still one club (fails closed).
    env({ MULTI_CLUB: "on", TENANT_SCOPE: "shadow" });
    assert.equal(said(await call("clubs.config", null, kea)), "404 club_not_found");
  });

  test("flag on: another club of the region opens: its own config, modules, names and website", async () => {
    // A module off in Kea only: its config says so, and Three Wolves' doesn't change.
    await admin.query(`UPDATE tenant_modules SET enabled = false WHERE tenant_id = $1 AND module_id = 'polls'`, [KEA]);
    try {
    const k = await call("clubs.config", null, kea);
    assert.equal(k.status, 200, JSON.stringify(k.json));
    const kc = k.json.club as { slug: string; name: string; webUrl: string };
    assert.deepEqual([kc.slug, kc.name, kc.webUrl], ["kea-shuttlers", "Kea Shuttlers", "https://kea-shuttlers.luvallplay.com"]);
    assert.equal((k.json.terms as { pointsName: string }).pointsName, "Kea Points");
    assert.equal((k.json.modules as string[]).includes("polls"), false);
    assert.equal(k.json.apiBase, "https://club-abc123.vercel.app/api/v1/app");
    const t = await call("clubs.config", null);
    assert.deepEqual([(t.json.club as { slug: string }).slug, (t.json.club as { webUrl: string }).webUrl], ["three-wolves", "https://www.threewolvesbadminton.org"]);
    assert.equal((t.json.modules as string[]).includes("polls"), true, "Three Wolves' switch is its own");
    // And back again: each club's cached settings are its own.
    assert.equal(((await call("clubs.config", null, kea)).json.club as { name: string }).name, "Kea Shuttlers");
    assert.equal(((await call("clubs.config", null)).json.club as { name: string }).name, "Three Wolves Badminton Club");
    // A module that is off in Kea is off for Kea's endpoints, whatever Three Wolves has.
    assert.equal(said(await call("polls.list", KEA_MEMBER, kea)), "404 module_off");
    assert.equal((await call("polls.list", MIA)).status, 200);
    } finally {
      await admin.query(`UPDATE tenant_modules SET enabled = true WHERE tenant_id = $1 AND module_id = 'polls'`, [KEA]);
    }
  });

  test("flag on: unknown, suspended, another region's and (for the public) a set-up club are 404 with the same body", async () => {
    for (const slug of ["nobody-here", "gone-club", "hanoi-smash", "new-club"]) {
      const r = await call("clubs.config", null, { club: slug });
      assert.deepEqual([r.status, r.json], [404, { error: "club_not_found" }], slug);
      assert.equal(said(await call("clubs.joinState", NOBODY, { club: slug })), "404 club_not_found", slug);
    }
    // A club being set up is open to its own people (onboarding plan R4), never to the public.
    assert.equal((await call("clubs.config", SETUP_MEMBER, { club: "new-club" })).status, 200);
    assert.equal(said(await call("me.home", NOBODY, { club: "new-club" })), "404 club_not_found");
    assert.equal((await call("me.home", OLIVIA, { club: "new-club" })).status, 200, "a platform admin may look at a club being set up");
  });

  test("a not-yet-member of another club sees where they stand and joins it; the row is that club's only", async () => {
    assert.equal(said(await call("clubs.joinState", NOBODY, kea)), "200 join");
    assert.equal(said(await call("clubs.join", NOBODY, kea)), "200 member");
    const rows = (await admin.query(`SELECT tenant_id, role, status FROM club_members WHERE user_id = $1 ORDER BY tenant_id`, [NOBODY])).rows;
    assert.deepEqual(rows, [{ tenant_id: KEA, role: "member", status: "active" }], "a member of Kea, not of Three Wolves");
    assert.equal((await call("me.home", NOBODY, kea)).status, 200);
    // The club list now has Kea, with the API that serves it, and no admin button there.
    const list = (await call("clubs.list", NOBODY)).json.clubs as { slug: string; apiBase: string; canOpenAdmin: boolean; role: string }[];
    const k = list.find((c) => c.slug === "kea-shuttlers");
    assert.deepEqual(k && [k.apiBase, k.canOpenAdmin, k.role], ["https://club-abc123.vercel.app/api/v1/app", false, "member"]);
  });

  test("a private club stays its members': a non-member reads only where they stand", async () => {
    await admin.query(`UPDATE tenants SET privacy = 'private' WHERE id = $1`, [KEA]);
    await forget();
    assert.equal(said(await call("me.home", MIA, kea)), "403 not_member");
    assert.equal(said(await call("polls.list", MIA, kea)), "403 not_member");
    assert.equal(said(await call("clubs.joinState", MIA, kea)), "200 invite_only");
    assert.equal((await call("clubs.config", MIA, kea)).status, 200, "config is public: the look, never a person");
    assert.equal((await call("me.home", KEA_MEMBER, kea)).status, 200);
    // Kea's privacy is Kea's: Three Wolves is still public to Kea's members.
    assert.equal((await call("me.home", KEA_MEMBER)).status, 200);
    await admin.query(`UPDATE tenants SET privacy = 'public' WHERE id = $1`, [KEA]);
  });

  test("roles are per club: an admin of one club is nobody in the other", async () => {
    // Kea's owner manages Kea, not Three Wolves.
    assert.equal((await call("clubs.joinRequests", KEA_OWNER, kea)).status, 200);
    assert.match(said(await call("clubs.joinRequests", KEA_OWNER)), REFUSED);
    assert.match(said(await call("clubs.joinSettings", KEA_OWNER, { body: { privacy: "private" } })), REFUSED);
    // Three Wolves' admin manages Three Wolves, not Kea.
    assert.equal((await call("clubs.joinRequests", ADAM)).status, 200);
    assert.match(said(await call("clubs.joinRequests", ADAM, kea)), REFUSED);
    assert.match(said(await call("clubs.joinSettings", ADAM, { ...kea, body: { privacy: "private" } })), REFUSED);
    assert.match(said(await call("polls.create", ADAM, { ...kea, body: { title: "x", options: [{ startsAt: new Date(Date.UTC(2030, 0, 10, 7)).toISOString() }, { startsAt: new Date(Date.UTC(2030, 0, 11, 7)).toISOString() }], closesAt: new Date(Date.UTC(2030, 0, 9, 7)).toISOString() } })), REFUSED);
    assert.equal((await admin.query(`SELECT privacy FROM tenants WHERE id IN (1, $1) ORDER BY id`, [KEA])).rows.map((r) => r.privacy).join(","), "public,public", "nothing changed");
    // joinState's "may manage" is per club too.
    assert.equal((await call("clubs.joinState", KEA_OWNER, kea)).json.canManage, true);
    assert.equal((await call("clubs.joinState", KEA_OWNER)).json.canManage, false);
    assert.equal((await call("clubs.joinState", ADAM, kea)).json.canManage, false);
    // The club list: each club's own role and admin tools (owner's decision 3); the web admin only for this deployment's club.
    type Row = { slug: string; role: string; canOpenAdmin: boolean; webAdmin?: boolean };
    const list = (await call("clubs.list", KEA_OWNER)).json.clubs as Row[];
    const pick = (rows: Row[], slug: string) => {
      const c = rows.find((r) => r.slug === slug);
      return c && [c.role, c.canOpenAdmin, c.webAdmin];
    };
    assert.deepEqual(pick(list, "kea-shuttlers"), ["owner", true, false], "Kea's owner runs Kea in the app; the web admin here isn't Kea's");
    assert.deepEqual(pick(list, "three-wolves"), ["member", false, false], "and is nobody in Three Wolves");
    const adams = (await call("clubs.list", ADAM)).json.clubs as Row[];
    assert.deepEqual(pick(adams, "three-wolves"), ["admin", true, true], "the deployment's club: its web admin, as before");
    assert.equal(adams.some((r) => r.slug === "kea-shuttlers"), false);
    // Flag off: exactly the old answer (no webAdmin field, never another club's admin).
    env(OFF);
    const offList = (await call("clubs.list", ADAM)).json.clubs as Row[];
    assert.deepEqual(offList.map((r) => [r.slug, r.canOpenAdmin, "webAdmin" in r]), [["three-wolves", true, false]]);
  });

  test("join requests: one club's are invisible to and undecidable by the other's admins", async () => {
    assert.equal((await call("clubs.joinSettings", KEA_OWNER, { ...kea, body: { privacy: "request" } })).status, 200);
    await forget();
    assert.equal(said(await call("clubs.join", ASKER, { ...kea, body: { message: "Kea please" } })), "200 pending");
    const req = (await admin.query(`SELECT id, tenant_id FROM club_join_requests WHERE player_id = $1`, [ASKER])).rows[0];
    assert.equal(req.tenant_id, KEA);
    // Three Wolves' admin: not in their list, can't decide it from either club's path.
    assert.equal(((await call("clubs.joinRequests", ADAM)).json.requests as unknown[]).length, 0);
    assert.equal(said(await call("clubs.joinDecide", ADAM, { id: req.id, body: { decision: "approve" } })), "404 not_found");
    assert.match(said(await call("clubs.joinDecide", ADAM, { ...kea, id: req.id, body: { decision: "approve" } })), REFUSED);
    assert.equal((await admin.query(`SELECT status FROM club_join_requests WHERE id = $1`, [req.id])).rows[0].status, "pending");
    // Kea's owner sees and approves it: a member of Kea, and still not of Three Wolves.
    const view = (await call("clubs.joinRequests", KEA_OWNER, kea)).json.requests as { id: number; message: string }[];
    assert.deepEqual(view.map((r) => [r.id, r.message]), [[req.id, "Kea please"]]);
    assert.equal((await call("clubs.joinDecide", KEA_OWNER, { ...kea, id: req.id, body: { decision: "approve" } })).status, 200);
    assert.deepEqual((await admin.query(`SELECT tenant_id FROM club_members WHERE user_id = $1`, [ASKER])).rows, [{ tenant_id: KEA }]);
    assert.equal((await call("clubs.joinSettings", KEA_OWNER, { ...kea, body: { privacy: "public" } })).status, 200);
  });

  test("polls: written to the club in the path, read only there", async () => {
    const day = (n: number) => new Date(Date.UTC(2030, 0, n, 7)).toISOString();
    const made = await call("polls.create", KEA_OWNER, { ...kea, body: { title: "Kea night?", options: [{ startsAt: day(10) }, { startsAt: day(11) }], closesAt: day(9) } });
    assert.equal(made.status, 201, JSON.stringify(made.json));
    const pollId = (made.json.poll as { id: number }).id;
    assert.equal((await admin.query(`SELECT tenant_id FROM polls WHERE id = $1`, [pollId])).rows[0].tenant_id, KEA);
    const titles = async (who: number, where = {}) => (((await call("polls.list", who, where)).json.polls ?? []) as { title: string }[]).map((p) => p.title);
    assert.ok((await titles(KEA_MEMBER, kea)).includes("Kea night?"));
    assert.equal((await titles(MIA)).includes("Kea night?"), false, "never in Three Wolves' list");
    assert.equal((await titles(BOTH)).includes("Kea night?"), false, "not even for someone in both clubs, through Three Wolves");
    // By id, through the other club's path: as if it didn't exist.
    assert.equal((await call("polls.get", MIA, { id: pollId })).status, 404);
    assert.equal((await call("polls.vote", BOTH, { id: pollId, body: { optionIds: [] } })).status >= 400, true);
    assert.equal((await admin.query(`SELECT count(*)::int AS n FROM poll_votes WHERE poll_id = $1`, [pollId])).rows[0].n, 0);
  });

  test("the directory: private clubs never; each club with the API that serves it only when it is served here", async () => {
    const dir = async () => (await call("clubs.directory", NOBODY)).json.clubs as { slug: string; apiBase?: string | null }[];
    const on = await dir();
    assert.equal(on.some((c) => c.slug === "secret-club"), false, "a private club is never listed");
    assert.equal(on.some((c) => c.slug === "gone-club" || c.slug === "new-club"), false, "only active clubs");
    const base = (list: typeof on, slug: string) => list.find((c) => c.slug === slug)?.apiBase;
    assert.equal(base(on, "kea-shuttlers"), "https://club-abc123.vercel.app/api/v1/app");
    assert.equal(base(on, "hanoi-smash"), null, "another region's club: this deployment can't say where");
    env(OFF);
    const off = await dir();
    assert.equal(base(off, "kea-shuttlers"), null, "flag off: the app asks its own host, which says 404, and shows the club's website");
  });

  test("the club list across clubs (migration 0071): each club the person is in, nobody else's", async () => {
    const slugs = async (who: number) => ((await call("clubs.list", who)).json.clubs as { slug: string }[]).map((c) => c.slug).sort();
    assert.deepEqual(await slugs(BOTH), ["kea-shuttlers", "three-wolves"]);
    assert.deepEqual(await slugs(KEA_MEMBER), ["kea-shuttlers", "three-wolves"], "Kea, plus Three Wolves which is public (as before)");
    assert.deepEqual(await slugs(SETUP_MEMBER), ["new-club", "three-wolves"], "a club being set up is in its own people's list (owner's decision 2)");
    assert.equal((await slugs(NOBODY)).includes("new-club"), false, "never in anyone else's");
    assert.equal((await slugs(OLIVIA)).includes("new-club"), false, "a platform admin reaches it directly; it isn't listed for them");
    // Without the function (a database before 0071): the old list, never an error.
    await admin.query(`ALTER FUNCTION player_clubs_of(integer) RENAME TO player_clubs_of_hidden`);
    try {
      assert.deepEqual(await slugs(BOTH), ["three-wolves"]);
    } finally {
      await admin.query(`ALTER FUNCTION player_clubs_of_hidden(integer) RENAME TO player_clubs_of`);
    }
  });

  test("a club being set up is in its owner's list once their owner invite is applied, with its admin tools; flag off: never", async () => {
    const OWNER = 907;
    await person(OWNER, "Sol");
    await admin.query(`INSERT INTO admin_invites (tenant_id, email, role) VALUES ($1, $2, 'owner')`, [SETUP, `multi${OWNER}@golden.test`]);
    env(OFF);
    assert.equal(((await call("clubs.list", OWNER)).json.clubs as { slug: string }[]).some((c) => c.slug === "new-club"), false, "flag off: as before");
    env(ON);
    const list = (await call("clubs.list", OWNER)).json.clubs as { slug: string; role: string; canOpenAdmin: boolean; webAdmin?: boolean; status: string }[];
    const c = list.find((r) => r.slug === "new-club");
    assert.deepEqual(c && [c.role, c.canOpenAdmin, c.webAdmin, c.status], ["owner", true, false, "active"]);
    assert.deepEqual((await admin.query(`SELECT tenant_id, role FROM club_roles WHERE player_id = $1`, [OWNER])).rows, [{ tenant_id: SETUP, role: "owner" }], "the invite became a role in that club only");
    // Their club opens for them, and still not for the public.
    assert.equal((await call("me.home", OWNER, { club: "new-club" })).status, 200);
    assert.equal(said(await call("clubs.config", null, { club: "new-club" })), "404 club_not_found");
  });

  test("rate limits are per club: another club's requests count apart; the deployment's club keeps its key", async () => {
    const WHO = 908;
    await person(WHO, "Rae");
    const hashes = async () => new Set((await admin.query(`SELECT key_hash FROM rate_limits`)).rows.map((r) => r.key_hash as string));
    // Withdrawing a request (none here) is a counted write with a small allowance: 10 in 10 minutes.
    for (let i = 0; i < 10; i++) assert.notEqual((await call("clubs.joinWithdraw", WHO, kea)).status, 429, `withdraw ${i}`);
    assert.equal(said(await call("clubs.joinWithdraw", WHO, kea)), "429 rate_limited", "Kea's allowance is spent");
    assert.notEqual((await call("clubs.joinWithdraw", WHO)).status, 429, "Three Wolves' isn't");
    const h = await hashes();
    assert.ok(h.has(sha(`app:clubs.joinWithdraw:p${WHO}:club:kea-shuttlers`)), "Kea's count has Kea's key");
    assert.ok(h.has(sha(`app:clubs.joinWithdraw:p${WHO}`)), "the deployment's club keeps the key it always had");
    // Flag off: one key, as before.
    await admin.query(`DELETE FROM rate_limits`);
    env(OFF);
    assert.notEqual((await call("clubs.joinWithdraw", WHO)).status, 429);
    assert.deepEqual([...(await hashes())], [sha(`app:clubs.joinWithdraw:p${WHO}`)]);
  });

  test("stats and points markers are per club: Kea's backfill runs for Kea, and Three Wolves' marker stays its own", async () => {
    const { syncRosterAttendance } = await import("../lib/stats-db.ts");
    const keys = async () => (await admin.query(`SELECT key FROM player_settings WHERE key LIKE 'stats_history_backfilled_at%' ORDER BY key`)).rows.map((r) => r.key as string);
    await admin.query(`DELETE FROM player_settings WHERE key LIKE 'stats_history_backfilled_at%'`);
    try {
      await runAsClub("three-wolves", () => syncRosterAttendance(true));
      assert.deepEqual(await keys(), ["stats_history_backfilled_at"]);
      await runAsClub("kea-shuttlers", () => syncRosterAttendance(true));
      assert.deepEqual(await keys(), ["stats_history_backfilled_at", "stats_history_backfilled_at@kea-shuttlers"], "Kea's own marker: its backfill isn't skipped because Three Wolves had one");
    } finally {
      await admin.query(`DELETE FROM player_settings WHERE key LIKE 'stats_history_backfilled_at%'`);
    }
  });

  test("a club's own API host is its apiBase only when verified (listed, flag on); else the region's host", async () => {
    const { forgetClubSites } = await import("../lib/club-site-url.ts");
    await admin.query(`UPDATE tenants SET custom_domain = 'kea.example' WHERE id = $1`, [KEA]);
    const REGION_BASE = "https://club-abc123.vercel.app/api/v1/app";
    const bases = async () => {
      await forget();
      const config = (await call("clubs.config", null, kea)).json.apiBase;
      const list = ((await call("clubs.list", KEA_MEMBER)).json.clubs as { slug: string; apiBase: string }[]).find((c) => c.slug === "kea-shuttlers")?.apiBase;
      const dir = ((await call("clubs.directory", KEA_MEMBER)).json.clubs as { slug: string; apiBase: string | null }[]).find((c) => c.slug === "kea-shuttlers")?.apiBase;
      const tw = ((await call("clubs.list", KEA_MEMBER)).json.clubs as { slug: string; apiBase: string }[]).find((c) => c.slug === "three-wolves")?.apiBase;
      return { config, list, dir, tw };
    };
    try {
      assert.deepEqual(await bases(), { config: REGION_BASE, list: REGION_BASE, dir: REGION_BASE, tw: REGION_BASE }, "not listed: the region's host");
      process.env.CLUB_API_HOSTS = "api.kea.example";
      const KEA_BASE = "https://api.kea.example/api/v1/app";
      assert.deepEqual(await bases(), { config: KEA_BASE, list: KEA_BASE, dir: KEA_BASE, tw: REGION_BASE }, "listed: Kea's own host; Three Wolves (not listed) the region's");
      // The host itself routes to Kea, for the app API only.
      resetRoutingCache();
      const v = await routeHost(database.sql, "api.kea.example");
      assert.deepEqual(v.serve && [v.decision.action === "serve" && v.decision.tenant, v.apiHost, v.appApiOnly], ["kea-shuttlers", true, true]);
      env(OFF);
      const off = await bases();
      assert.deepEqual([off.config, off.tw], [undefined, REGION_BASE], "flag off: Kea isn't served; Three Wolves has the region's host, as before");
      resetRoutingCache();
      const offRoute = await routeHost(database.sql, "api.kea.example");
      assert.equal(offRoute.serve, false, "flag off: the API host isn't known, as before");
    } finally {
      delete process.env.CLUB_API_HOSTS;
      await admin.query(`UPDATE tenants SET custom_domain = NULL WHERE id = $1`, [KEA]);
      resetRoutingCache();
      forgetClubSites();
    }
  });

  test("another club's website: its own page from its own rows, on its own host only; nothing of the deployment's club", async () => {
    const { GET } = (await import("../app/club-website/route.ts")) as { GET: (r: Request) => Promise<Response> };
    const { forgetClubWebsites } = await import("../lib/club-website.ts");
    const page = async (host: string, query = "") => {
      forgetClubWebsites();
      resetRoutingCache();
      const r = await GET(new Request(`https://${host}/club-website${query}`, { headers: { host } }));
      return { status: r.status, html: await r.text(), cache: r.headers.get("cache-control") };
    };
    await admin.query(`INSERT INTO sessions (tenant_id, date, max_spots, booked_spots, event_start_time) VALUES ($1, '2031-03-14', 20, 0, '2031-03-14 07:00:00+00')`, [KEA]);
    await admin.query(`INSERT INTO sessions (tenant_id, date, max_spots, booked_spots, event_start_time) VALUES (1, '2031-03-13', 20, 0, '2031-03-13 07:00:00+00') ON CONFLICT DO NOTHING`);
    try {
      const k = await page("kea-shuttlers.luvallplay.com");
      assert.equal(k.status, 200, k.html.slice(0, 200));
      assert.equal(k.cache, "no-store");
      assert.match(k.html, /<h1>Kea Shuttlers<\/h1>/);
      assert.match(k.html, /\/c\/kea-shuttlers"/, "join in the app, at Kea");
      assert.match(k.html, /14 Mar/, "Kea's own play day");
      assert.doesNotMatch(k.html, /13 Mar/, "never Three Wolves' play days");
      assert.doesNotMatch(k.html, /Three Wolves|three-wolves|Wolf/i, "nothing of the deployment's club");
      assert.match(k.html, /hreflang="vi"/, "both of the club's languages");
      assert.match((await page("kea-shuttlers.luvallplay.com", "?lang=vi")).html, /<html lang="vi">/);
      // Only another active club of this region, by its host.
      for (const host of ["three-wolves.luvallplay.com", "club-abc123.vercel.app", "localhost", "new-club.luvallplay.com", "gone-club.luvallplay.com", "hanoi-smash.luvallplay.com", "nobody.luvallplay.com", "threewolvesbadminton.org"]) {
        assert.equal((await page(host)).status, 404, host);
      }
      env(OFF);
      assert.equal((await page("kea-shuttlers.luvallplay.com")).status, 404, "flag off: no other club's page");
    } finally {
      await admin.query(`DELETE FROM sessions WHERE date IN ('2031-03-14', '2031-03-13')`);
    }
  });

  test("scheduled jobs: each club of the region in turn, as itself, with its own name and address", async () => {
    const { forEachClub } = await import("../lib/tenant-context.ts");
    const { getSiteUrl } = await import("../lib/email-layout.ts");
    const { enabledModules } = await import("../lib/club-modules.ts");
    const runs = await forEachClub(database.sql, "/api/cron/send-roster", async (slug) => ({
      slug,
      name: clubShortName(),
      site: getSiteUrl(),
      points: pointsName(),
      // Statements run as the club: club_members shows that club's rows only.
      members: (await database.sql.query(`SELECT DISTINCT tenant_id FROM club_members`)).rows.map((r) => r.tenant_id),
      modules: (await enabledModules(database.sql)).size > 0,
    }));
    const by = Object.fromEntries(runs.map((r) => [r.club, r.ran ? r.result : r]));
    assert.deepEqual(Object.keys(by).sort(), ["kea-shuttlers", "secret-club", "three-wolves"], "the active clubs of this region");
    assert.deepEqual(by["kea-shuttlers"], { slug: "kea-shuttlers", name: "Kea Shuttlers", site: "https://kea-shuttlers.luvallplay.com", points: "Kea Points", members: [KEA], modules: true });
    const tw = by["three-wolves"] as { site: string; members: number[]; name: string };
    assert.deepEqual([tw.site, tw.members, tw.name], ["https://www.threewolvesbadminton.org", [1], "Three Wolves"]);
  });

  test("the database: a scoped statement can't reach the other club's rows, whatever it names", async () => {
    // Explicitly naming the other club's id is not a way in: row-level security filters it out, and refuses the write.
    const { runAsClub: asClub } = await import("../lib/tenant-context.ts");
    const owners = async () => (await admin.query(`SELECT count(*)::int AS n FROM club_members WHERE tenant_id = 1 AND role = 'owner'`)).rows[0].n as number;
    const ownersBefore = await owners();
    await asClub("kea-shuttlers", async () => {
      assert.equal((await database.sql.query(`SELECT count(*)::int AS n FROM club_members WHERE tenant_id = 1`)).rows[0].n, 0);
      await assert.rejects(database.sql.query(`INSERT INTO club_members (tenant_id, user_id, role, status) VALUES (1, $1, 'admin', 'active')`, [NOBODY]), /row-level security/);
      assert.equal((await database.sql.query(`UPDATE club_members SET role = 'owner' WHERE tenant_id = 1`)).rowCount, 0);
    });
    assert.equal(await owners(), ownersBefore);
    assert.equal((await admin.query(`SELECT count(*)::int AS n FROM club_members WHERE tenant_id = 1 AND user_id = $1`, [NOBODY])).rows[0].n, 0);
  });

  test("migration 0071 is narrow: one function, its owner's rights, the app's role only, one account's clubs", async () => {
    const fn = (await admin.query(`SELECT prosecdef, proacl::text AS acl, provolatile FROM pg_proc WHERE proname = 'player_clubs_of'`)).rows;
    assert.equal(fn.length, 1);
    assert.equal(fn[0].prosecdef, true);
    assert.equal(fn[0].provolatile, "s");
    assert.doesNotMatch(fn[0].acl, /(^|[{,])=X/, "PUBLIC can't run it");
    assert.match(fn[0].acl, /luvallplay_app=X/);
    // As the app's role with no club named: club_members is empty, the function answers this one account's clubs.
    await admin.query("BEGIN");
    try {
      await admin.query("SET LOCAL ROLE luvallplay_app");
      assert.equal((await admin.query(`SELECT count(*)::int AS n FROM club_members`)).rows[0].n, 0);
      assert.deepEqual((await admin.query(`SELECT club_id, role, status FROM player_clubs_of($1)`, [BOTH])).rows, [
        { club_id: 1, role: "member", status: "active" },
        { club_id: KEA, role: "member", status: "active" },
      ]);
      assert.deepEqual((await admin.query(`SELECT club_id FROM player_clubs_of($1)`, [SETUP_MEMBER])).rows, [], "a club being set up isn't listed");
    } finally {
      await admin.query("ROLLBACK");
    }
    // A deleted account has no clubs.
    await admin.query("BEGIN");
    try {
      await admin.query(`UPDATE players SET deleted_at = now() WHERE id = $1`, [KEA_MEMBER]);
      assert.deepEqual((await admin.query(`SELECT club_id FROM player_clubs_of($1)`, [KEA_MEMBER])).rows, []);
    } finally {
      await admin.query("ROLLBACK");
    }
  });

  test("migration 0071 changes no row (rehearsal on a seeded copy)", async () => {
    const name = `${NAME}_r`;
    const root = new pg.Client({ connectionString: urlFor("postgres") });
    await root.connect();
    await root.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await root.query(`CREATE DATABASE ${name}`);
    await root.end();
    const c = new pg.Client({ connectionString: urlFor(name) });
    await c.connect();
    try {
      await migrate(c, { log: () => {}, to: "0070_self_serve_clubs" });
      await c.query(SEED);
      const snapshot = async () => {
        const tables = (await c.query(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY 1`)).rows.map((r) => r.tablename as string);
        const out: Record<string, string> = {};
        for (const t of tables) if (t !== "schema_migrations" && t !== "__drizzle_migrations") out[t] = (await c.query(`SELECT md5(coalesce(string_agg(x::text, '|' ORDER BY x::text), '')) AS h FROM "${t}" x`)).rows[0].h;
        return out;
      };
      const before = await snapshot();
      const applied = await migrate(c, { log: () => {} });
      assert.deepEqual(applied, ["0071_player_clubs_of"]);
      assert.deepEqual(await snapshot(), before, "every table's rows are exactly as they were");
    } finally {
      await c.end();
      const r2 = new pg.Client({ connectionString: urlFor("postgres") });
      await r2.connect();
      await r2.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await r2.end();
    }
  });
});
