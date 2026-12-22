// The players' app API (/api/v1/app/..., build plan §4.1): one wrapper every
// route handler goes through, so each route is validated at the edge,
// rate-limited, authenticated the same way and answers in the contract's
// shape (packages/api).
//
// - Who is calling: `Authorization: Bearer <session token>` (the app) or the
//   web's session cookie. Both are rows in player_sessions.
// - CORS: an allow-list (the app's host, the Capacitor web view origins, the
//   public site's two hosts), never "*". The app's origins get credentials; the
//   public site gets none and cannot make a cookie-authenticated write (bearer only).
// - Bad input is always a 400 with a stable code, never a 500.
// - An endpoint can have an `access` check (Social, Moderation): asked right
//   after the session, before the limiter and before anything sent is read.
// - The answer is parsed with the contract's schema, which also drops any
//   field the contract doesn't name.
import { NextResponse } from "next/server";
import { ENDPOINTS, type BodyOf, type Endpoint, type EndpointId, type ParamsOf, type QueryOf, type ResponseOf } from "@luvallplay/api/contract";
import { clubConfig } from "./club";
import { loadClubConfigFromDb, type ClubConfig } from "./club-config";
import { enterOtherClub } from "./club-context.ts";
import { enabledModules } from "./club-modules";
import { clubOpenTo } from "./club-join/guard.ts";
import { mayUseClub } from "./club-join/store.ts";
import { sql } from "./database";
import { databaseFailedSince, isUnavailableError, retryAfterSeconds } from "./db-breaker.ts";
import { runAsClub } from "./tenant-context.ts";
import { deploymentSlugSetting, multiClubActive, multiClubSetting } from "./tenant-settings.ts";
import { PLAYER_COOKIE, PLAYER_SESSION_DAYS, sessionForToken, sha256 } from "./player-auth";
import type { Player } from "./player-db";
import { slideSession } from "./repos/sessions";
import { checkRateLimit, getClientIp, rateLimit } from "./security";
import { defaultTenantSlug } from "./tenant-members";
import { deploymentRegion } from "./tenant-routing";
import { CLUB_TIME_ZONE } from "./constants";
import { recordSurfaceLater, surfaceForOrigin } from "./surface-seen";

const SESSION_REFRESH_AFTER_MS = 60 * 60 * 1000;

// ── CORS ────────────────────────────────────────────────────────────────────

// The public site's two hosts: its delete-account page signs in and deletes
// through this API from the browser (bearer only: no credentials, no cookie writes).
export const SITE_ORIGINS = ["https://luvallplay.com", "https://www.luvallplay.com"];
const FIXED_ORIGINS = ["https://app.luvallplay.com", "capacitor://localhost", "https://localhost", ...SITE_ORIGINS];
const DEV_ORIGINS = ["http://localhost:5173", "http://localhost:4173", "http://127.0.0.1:5173", "http://127.0.0.1:4173"];

/** The origins allowed to call the API from a browser or web view. APP_ORIGINS adds more (comma-separated). */
export function allowedOrigins(env: Record<string, string | undefined> = process.env): string[] {
  const extra = (env.APP_ORIGINS ?? "").split(",").map((s) => s.trim().replace(/\/+$/, "")).filter((s) => /^(https?|capacitor):\/\/[^\s/]+$/.test(s));
  return [...FIXED_ORIGINS, ...(env.NODE_ENV === "production" ? [] : DEV_ORIGINS), ...extra];
}

/** The players' app's one public address: what a page outside the app (Stripe) comes back to from the store app. */
export const PUBLIC_APP_ORIGIN = "https://app.luvallplay.com";
// The store app's web view (apps/native): its own origin means nothing to a page outside it.
const STORE_APP_ORIGINS = ["https://localhost", "capacitor://localhost"];

/**
 * Where a page outside the app (Stripe's billing page, Checkout) sends the
 * person back to, for a call from this origin: the origin itself for the app
 * in a browser; the app's public address for the store app's web view (the
 * phone opens that address in the app); null for anything not allowed, which
 * goes back to the website as before.
 */
export function appReturnOrigin(origin: string | null, env: Record<string, string | undefined> = process.env): string | null {
  // The public site may call the API but is not a place a payment comes back to.
  if (!origin || SITE_ORIGINS.includes(origin) || !allowedOrigins(env).includes(origin)) return null;
  return STORE_APP_ORIGINS.includes(origin) ? PUBLIC_APP_ORIGIN : origin;
}

export function corsHeaders(request: Request): Record<string, string> {
  const headers: Record<string, string> = { "Cache-Control": "no-store", Vary: "Origin" };
  const origin = request.headers.get("origin");
  if (origin && allowedOrigins().includes(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    if (!SITE_ORIGINS.includes(origin)) headers["Access-Control-Allow-Credentials"] = "true";
    headers["Access-Control-Allow-Methods"] = "GET, POST, PUT, PATCH, DELETE, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Authorization, Content-Type";
    headers["Access-Control-Max-Age"] = "600";
  }
  return headers;
}

// ── Errors ──────────────────────────────────────────────────────────────────

/** Thrown (or returned with `fail`) by a handler to answer with a contract error. */
export class AppApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly extra?: Record<string, unknown>;
  constructor(status: number, code: string, extra?: Record<string, unknown>) {
    super(code);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}
export const fail = (status: number, code: string, extra?: Record<string, unknown>) => new AppApiError(status, code, extra);

// ── Who is calling ──────────────────────────────────────────────────────────

function cookieValue(request: Request, name: string): string | undefined {
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const eq = part.indexOf("=");
    if (eq !== -1 && part.slice(0, eq).trim() === name) {
      try {
        return decodeURIComponent(part.slice(eq + 1).trim());
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

export type SessionToken = { token: string; via: "bearer" | "cookie" };

/** The session token on a request: the bearer header first, then the web's cookie. */
export function sessionTokenFrom(request: Request): SessionToken | null {
  const header = request.headers.get("authorization") ?? "";
  const m = /^Bearer\s+(\S+)$/i.exec(header.trim());
  // "tw_…" is a personal access key (the integrations API), not a session.
  if (m && !m[1].startsWith("tw_")) return { token: m[1], via: "bearer" };
  const cookie = cookieValue(request, PLAYER_COOKIE);
  return cookie ? { token: cookie, via: "cookie" } : null;
}

export type AppSession = { player: Player; signedInAt: Date; token: string; via: "bearer" | "cookie" };

export async function sessionFrom(request: Request): Promise<AppSession | null> {
  const found = sessionTokenFrom(request);
  if (!found) return null;
  const session = await sessionForToken(found.token);
  if (!session) return null;
  // Keep the session alive while it is used, like the web does.
  try {
    await slideSession(sha256(found.token), PLAYER_SESSION_DAYS, SESSION_REFRESH_AFTER_MS);
  } catch (err) {
    console.error("[app-api] could not slide the session:", err);
  }
  return { ...session, ...found };
}

/**
 * A cookie is sent by the browser on its own, so a request that changes
 * something and is authenticated by cookie must come from a page we trust
 * (same host, or the allow-list). A bearer token is only ever sent on purpose.
 */
export function cookieWriteAllowed(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return request.headers.get("sec-fetch-site") !== "cross-site";
  try {
    if (new URL(origin).host === (request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? new URL(request.url).host)) return true;
  } catch {
    return false;
  }
  // The public site only ever sends a bearer token: a cookie write from it is refused.
  return !SITE_ORIGINS.includes(origin) && allowedOrigins().includes(origin);
}

// ── Clubs ───────────────────────────────────────────────────────────────────

/** Where a region's API lives. Only Sydney exists today (build plan §6.9). */
export function apiBaseForRegion(region: string, request: Request): string | null {
  const configured = process.env[`API_BASE_${region.toUpperCase().replace(/[^A-Z0-9]/g, "_")}`]?.trim().replace(/\/+$/, "");
  if (configured) return `${configured}/api/v1/app`;
  if (region !== deploymentRegion()) return null;
  return `${requestOrigin(request)}/api/v1/app`;
}

/** The address the caller reached this deployment by. */
export function requestOrigin(request: Request): string {
  const proto = request.headers.get("x-forwarded-proto") ?? new URL(request.url).protocol.replace(":", "");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? new URL(request.url).host;
  return `${proto}://${host}`;
}

// Clubs' stored settings, a minute each, BY SLUG: one club's settings are
// never answered for another (several clubs per process with MULTI_CLUB).
const storedClubs = new Map<string, { at: number; config: ClubConfig }>();
const STORED_TTL_MS = 60_000;

/** For tests. */
export function forgetStoredClubs(): void {
  storedClubs.clear();
}

async function storedClub(slug: string, now: number): Promise<ClubConfig | null> {
  const hit = storedClubs.get(slug);
  if (hit && now - hit.at < STORED_TTL_MS) return hit.config;
  const stored = await loadClubConfigFromDb(sql, slug);
  if (!stored) return null;
  if (storedClubs.size >= 1000) storedClubs.clear();
  storedClubs.set(slug, { at: now, config: stored.config });
  return stored.config;
}

/**
 * The club this deployment serves, by its slug (TENANT_SLUG), or null when
 * it has no row yet. For the club the app's settings were written for, the
 * app's own settings source answers (lib/club.ts), so the API and the web
 * pages can never disagree. Any other club's settings come from its rows.
 */
export async function deploymentClub(now = Date.now()): Promise<ClubConfig | null> {
  const slug = defaultTenantSlug();
  const config = await clubConfig();
  if (config.slug === slug) return config;
  return storedClub(slug, now);
}

let saidWhyOneClub = "";

/**
 * The club a "club" endpoint's path names, or null when this deployment
 * doesn't serve it (the wrapper answers 404 club_not_found, the same body
 * whatever the reason, so nothing about another club is told).
 *
 * - The deployment's own club: always, exactly as before.
 * - Any other club: only with MULTI_CLUB active (lib/tenant-settings.ts:
 *   "on", and row-level security enforced). Then a club of THIS region whose
 *   status is `active`, or `setup` for someone who is already its member, holds
 *   a role in it, or is a platform admin (onboarding plan R4: a club being
 *   set up is open to its own people, not to the public). Suspended, closed,
 *   unknown and other regions' clubs: null.
 *
 * The slug is the only thing taken from the request; the club's id and
 * settings come from the tenants table.
 */
export async function clubForPath(slug: string, playerId: number | null, now = Date.now()): Promise<ClubConfig | null> {
  const here = await deploymentClub(now);
  if (here && slug === here.slug) return here;
  const multi = multiClubSetting();
  if (!multi.active) {
    if (multi.requested && saidWhyOneClub !== multi.reason) {
      saidWhyOneClub = multi.reason;
      console.warn(`[app-api] serving one club per deployment: ${multi.reason}`);
    }
    return null;
  }
  const row = (await sql.query(`SELECT id, status, region FROM tenants WHERE slug = $1`, [slug])).rows[0] as { id: number; status: string; region: string } | undefined;
  if (!row || row.region !== deploymentRegion()) return null;
  if (row.status !== "active") {
    if (row.status !== "setup" || playerId === null) return null;
    if (!(await runAsClub(slug, () => mayUseClub(sql, Number(row.id), playerId)))) return null;
  }
  // The club's settings are club-owned rows (tenant_modules): read as that club.
  const config = await runAsClub(slug, () => storedClub(slug, now));
  return config && config.slug === slug ? config : null;
}

// ── The wrapper ─────────────────────────────────────────────────────────────

export type Ctx<K extends EndpointId, A = undefined> = {
  request: Request;
  ip: string;
  params: ParamsOf<K>;
  query: QueryOf<K>;
  body: BodyOf<K>;
  /** Present when the endpoint needs a session; may be present on public ones too. */
  session: AppSession | null;
  /** The signed-in person (never null on a "session" endpoint). */
  player: Player;
  /** The club in the path (scope "club" endpoints). */
  club: ClubConfig;
  /** What the route's `access` check answered (undefined for a route without one). */
  access: A;
};

/** Who an `access` check is asked about: always a signed-in person on a "session" endpoint. */
export type AccessAsk = { request: Request; session: AppSession; player: Player };

type Handler<K extends EndpointId, A> = (ctx: Ctx<K, A>) => Promise<ResponseOf<K> | AppApiError>;
type RouteArgs = { params?: Promise<Record<string, string | string[] | undefined>> };
type Options<A> = {
  /**
   * Whether this endpoint is there at all for the person asking, for
   * endpoints the club's module switch can't answer for (an account-scoped
   * module such as Social: `module` is only checked on club endpoints).
   * Asked after the session check and BEFORE the rate limiter, the path, the
   * query and the body: answer an error (`fail(404, "module_off")`) and
   * nothing that was sent is looked at or counted. Anything else it answers
   * is handed to the handler as `access`. Only for "session" endpoints.
   */
  access?: (who: AccessAsk) => Promise<A | AppApiError>;
  /** The status of a good answer (default 200; 201 for something made). */
  status?: number;
  /** The rate-limit bucket, when it should be shared with another surface (e.g. the web's sign-in or message routes). */
  rateKey?: (ip: string, session: AppSession | null) => string;
  /** The error code for a body that doesn't validate (default "bad_request"). */
  badRequestCode?: string;
  /**
   * Where the shared count is kept, in place of the app's own database
   * connection. For tests, which stand up two "server instances" as two
   * pools on one database; routes don't set it.
   */
  rateLimitStore?: Parameters<typeof rateLimit>[3];
};

// ── Body size ───────────────────────────────────────────────────────────────

/** The most a JSON body may be, unless the endpoint's contract needs more. Photos go to Blob directly, not through here. */
export const DEFAULT_BODY_LIMIT = 256 * 1024;

// The few bodies whose contract is bigger than that: the profile picture is a
// data URL of up to 2.9 MB (schemas/account.ts photoRequest); hand-marked
// hits (up to 10,000) and the tracker's model weights (unbounded arrays) are
// numbers only, a few hundred KB.
const BODY_LIMITS: Partial<Record<EndpointId, number>> = {
  "account.photo": 3 * 1024 * 1024,
  "vision.labels": 1024 * 1024,
  "vision.train": 1024 * 1024,
};

export function bodyLimitFor(id: EndpointId): number {
  return BODY_LIMITS[id] ?? DEFAULT_BODY_LIMIT;
}

/** The request's body as text, or null when it is over `limit` bytes (refused by its length header, or counted as it arrives). */
export async function readBodyText(request: Request, limit: number): Promise<string | null> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > limit) return null;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

export function appRoute<K extends EndpointId, A = undefined>(id: K, handler: Handler<K, A>, options: Options<A> = {}) {
  const endpoint = ENDPOINTS[id] as (typeof ENDPOINTS)[EndpointId] & { params?: import("zod").ZodType; query?: import("zod").ZodType; body?: import("zod").ZodType; module?: string };

  const answer = (request: Request, data: unknown, status = 200) => NextResponse.json(data, { status, headers: corsHeaders(request) });
  const error = (request: Request, e: AppApiError) => answer(request, { error: e.code, ...e.extra }, e.status);
  // The database can't be had (lib/db-breaker.ts): a plain 503 the app shows as "temporarily unavailable", with when
  // to ask again, never a fallback (built-in settings, an empty list) passed off as the real answer.
  const unavailable = (request: Request, err?: unknown) => {
    const response = error(request, fail(503, "unavailable"));
    response.headers.set("Retry-After", String(retryAfterSeconds(err)));
    return response;
  };

  async function handle(request: Request, args: RouteArgs = {}): Promise<Response> {
    const started = Date.now();
    // Any refusal while the database is failing (a session or a club that couldn't be read) is the 503 instead.
    const refuse = (e: AppApiError) => (e.status !== 503 && databaseFailedSince(started) ? unavailable(request) : error(request, e));
    try {
      const ip = getClientIp(request);
      if (!process.env.POSTGRES_URL) return refuse(fail(503, "unavailable"));

      const session = endpoint.auth === "session" || sessionTokenFrom(request) ? await sessionFrom(request) : null;
      if (endpoint.auth === "session" && !session) return refuse(fail(401, "unauthorized"));
      if (session?.via === "cookie" && endpoint.method !== "GET" && !cookieWriteAllowed(request)) return refuse(fail(403, "bad_origin"));

      // Is the endpoint there for this person? Before anything they sent is
      // read, and before the request is counted.
      let access: A | undefined;
      if (options.access) {
        if (!session) return refuse(fail(401, "unauthorized"));
        const allowed = await options.access({ request, session, player: session.player });
        if (allowed instanceof AppApiError) return refuse(allowed);
        access = allowed;
      }

      // The path's club. With MULTI_CLUB it is found BEFORE the request is
      // counted, so the count and the "where used" record are that club's
      // (per club: one club's use never spends another's allowance); an
      // unknown club costs one lookup, as a counted request costs one write.
      // Without MULTI_CLUB, after the limiter, exactly as before.
      const bad = fail(400, options.badRequestCode ?? "bad_request");
      let params: unknown;
      let club: ClubConfig | undefined;
      const findClub = async (): Promise<AppApiError | null> => {
        if (endpoint.params) {
          const parsed = endpoint.params.safeParse(await args.params);
          if (!parsed.success) return fail(404, "not_found");
          params = parsed.data;
        }
        if (endpoint.scope === "club") {
          // The deployment's own club; with MULTI_CLUB, any club of the region
          // this person may open (clubForPath). Any other slug doesn't exist
          // here, whoever asks.
          const slug = (params as { club?: unknown } | undefined)?.club;
          const found = typeof slug === "string" ? await clubForPath(slug, session?.player.id ?? null) : null;
          if (!found) return fail(404, "club_not_found");
          club = found;
        }
        return null;
      };
      const clubFirst = endpoint.scope === "club" && multiClubActive();
      if (clubFirst) {
        const missing = await findClub();
        if (missing) return refuse(missing);
      }
      // Another club than the deployment's (only ever with MULTI_CLUB): its own count and its own day.
      const otherClub = club && club.slug !== deploymentSlugSetting() ? club : undefined;

      const limits: Endpoint["rateLimit"] = endpoint.rateLimit;
      const { limit, windowMs } = limits;
      const baseKey = options.rateKey ? options.rateKey(ip, session) : `app:${id}:${session ? `p${session.player.id}` : ip}`;
      // The deployment's own club keeps the key it always had; another club's requests count apart.
      const key = otherClub ? `${baseKey}:club:${otherClub.slug}` : baseKey;
      // Every write (anything but a GET, signed in or not) is counted where
      // RATE_LIMIT_STORE says: with "database", one count for every server
      // instance; without it, this instance's own count, as before. A GET
      // counts on its own instance unless its endpoint says `shared`.
      // `failClosed`: when that store can't answer, refuse rather than count
      // on one instance.
      const shared = endpoint.method !== "GET" || limits.shared === true;
      const within = shared ? await rateLimit(key, limit, windowMs, options.rateLimitStore, { failClosed: limits.failClosed === true }) : checkRateLimit(key, limit, windowMs);
      if (within === "unavailable") return refuse(fail(503, "rate_limit_unavailable"));
      if (within !== true) return refuse(fail(429, "rate_limited"));
      // Where members use their account, once a day (lib/surface-seen.ts; the cutover's 60%): only a call that got past the access and rate-limit checks, recorded after the answer.
      if (session) {
        const surface = surfaceForOrigin(request.headers.get("origin"), allowedOrigins());
        if (surface) {
          if (otherClub) recordSurfaceLater(session.player.id, surface, otherClub.timezone, otherClub.slug);
          else recordSurfaceLater(session.player.id, surface, CLUB_TIME_ZONE);
        }
      }

      if (!clubFirst) {
        const missing = await findClub();
        if (missing) return refuse(missing);
      }

      // The rest runs AS the path's club when it is another club than the
      // deployment's own (MULTI_CLUB): every statement through row-level
      // security for that club, and its modules, roles, brand and names.
      const served = club;
      const rest = async (): Promise<Response> => {
        if (served) {
          await enterOtherClub(sql, served);
          // Before the query and body are looked at: with its module off, an
          // endpoint isn't there, whatever is sent to it.
          if (endpoint.module && !(await enabledModules(sql)).has(endpoint.module)) return refuse(fail(404, "module_off"));
          // A request-to-join or private club is its members' (lib/club-join/guard.ts); a public one, as every club is
          // until its owner or admin changes it, is open as before.
          if (endpoint.auth === "session" && session && !(await clubOpenTo(sql, id, served.slug, session.player.id))) return refuse(fail(403, "not_member"));
        }

        let query: unknown;
        if (endpoint.query) {
          const parsed = endpoint.query.safeParse(Object.fromEntries(new URL(request.url).searchParams));
          if (!parsed.success) return refuse(bad);
          query = parsed.data;
        }
        let body: unknown;
        if (endpoint.body) {
          // Capped before it is parsed: a huge body is never held whole or handed to zod.
          const text = await readBodyText(request, bodyLimitFor(id));
          if (text === null) return refuse(fail(413, "payload_too_large"));
          let raw: unknown;
          try {
            raw = text.trim() ? JSON.parse(text) : {};
          } catch {
            return refuse(bad);
          }
          const parsed = endpoint.body.safeParse(raw);
          if (!parsed.success) return refuse(bad);
          body = parsed.data;
        }

        const result = await handler({ request, ip, params, query, body, session, player: session?.player as Player, club: served as ClubConfig, access } as Ctx<K, A>);
        // A read that fell back while the database was unavailable (the club's settings answer built-in values then).
        if (databaseFailedSince(started)) return unavailable(request);
        if (result instanceof AppApiError) return refuse(result);
        const checked = endpoint.response.safeParse(result);
        if (!checked.success) {
          console.error(`[app-api] ${id} answer doesn't match the contract:`, checked.error.issues.slice(0, 5));
          return refuse(fail(500, "contract"));
        }
        return answer(request, checked.data, options.status ?? 200);
      };
      if (served && served.slug !== deploymentSlugSetting()) return await runAsClub(served.slug, rest);
      return await rest();
    } catch (err) {
      if (err instanceof AppApiError) return refuse(err);
      if (isUnavailableError(err) || databaseFailedSince(started)) {
        console.warn(`[app-api] ${id}: the database is unavailable`);
        return unavailable(request, err);
      }
      console.error(`[app-api] ${id} failed:`, err);
      return refuse(fail(500, "failed"));
    }
  }

  /** CORS preflight. */
  function preflight(request: Request): Response {
    return new NextResponse(null, { status: 204, headers: corsHeaders(request) });
  }

  return { handle, preflight };
}
