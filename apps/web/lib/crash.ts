// Crash reports from the website, admin and API (store plan Task 4.1).
//
// Off unless NEXT_PUBLIC_SENTRY_DSN is set (Vercel's Sentry integration sets
// it). Sentry is loaded on demand, so a deployment without a DSN never loads
// it, and nothing here imports it at start-up. What is sent has no person:
// packages/core crash-config (no setUser, no headers, cookies, bodies or
// query strings, emails/phones/tokens replaced, no tracing or replay).
//
// No server-only imports: the browser side (app/global-error.tsx) uses this too.
import { UNWANTED_INTEGRATIONS, crashOptions, safeRequestInfo, type CrashOptions } from "@luvallplay/core/crash-config";

type Env = Record<string, string | undefined>;

/** The commit this deployment was built from: Sentry's release, the same as the uploaded source maps'. */
export function crashRelease(env: Env): string {
  // next.config.ts copies the commit into NEXT_PUBLIC_CRASH_RELEASE, so the browser has it too.
  return env.NEXT_PUBLIC_CRASH_RELEASE || (env.VERCEL_GIT_COMMIT_SHA ?? "").slice(0, 12);
}

/**
 * This process's settings. Each is written out by name: the browser build
 * replaces `process.env.NEXT_PUBLIC_…` only when it is spelled like this.
 */
function currentEnv(): Env {
  return {
    NEXT_PUBLIC_SENTRY_DSN: process.env.NEXT_PUBLIC_SENTRY_DSN,
    NEXT_PUBLIC_CRASH_RELEASE: process.env.NEXT_PUBLIC_CRASH_RELEASE,
    VERCEL_GIT_COMMIT_SHA: process.env.VERCEL_GIT_COMMIT_SHA,
    VERCEL_ENV: process.env.VERCEL_ENV,
    NODE_ENV: process.env.NODE_ENV,
  };
}

export function webCrashOptions(env: Env): CrashOptions | null {
  return crashOptions({ dsn: env.NEXT_PUBLIC_SENTRY_DSN, release: crashRelease(env), environment: env.VERCEL_ENV || env.NODE_ENV });
}

/** The few parts of @sentry/nextjs used here (so tests can stand in for it). */
export type CrashSdk = {
  init(options: Record<string, unknown>): unknown;
  captureException(error: unknown): unknown;
  /** The server's HTTP integration (absent in the browser build). */
  httpIntegration?(options: { sessions: boolean; disableIncomingRequestSpans: boolean }): { name: string };
  captureRequestError(error: unknown, request: { path: string; method: string; headers: Record<string, never> }, context: Record<string, unknown>): unknown;
};
type Deps = { env?: Env; load?: () => Promise<CrashSdk> };

const loadSdk = () => import("@sentry/nextjs") as unknown as Promise<CrashSdk>;

function sdkOptions(options: CrashOptions, sdk: CrashSdk): Record<string, unknown> {
  return {
    ...options,
    integrations: (defaults: { name: string }[]) => {
      const wanted = defaults.filter((i) => !UNWANTED_INTEGRATIONS.has(i.name));
      // On the server, the HTTP integration counts each request as a session (a usage ping): off.
      return sdk.httpIntegration ? wanted.map((i) => (i.name === "Http" ? (sdk.httpIntegration as NonNullable<CrashSdk["httpIntegration"]>)({ sessions: false, disableIncomingRequestSpans: true }) : i)) : wanted;
    },
  };
}

const started = new Map<() => Promise<CrashSdk>, Promise<CrashSdk | null>>();

/** Starts Sentry once (a no-op without a DSN) and returns it; null if it can't. */
function start(deps: Deps): Promise<CrashSdk | null> {
  const options = webCrashOptions(deps.env ?? currentEnv());
  if (!options) return Promise.resolve(null);
  const load = deps.load ?? loadSdk;
  if (!started.has(load)) {
    started.set(
      load,
      load().then(
        (sdk) => (sdk.init(sdkOptions(options, sdk)), sdk),
        () => null,
      ),
    );
  }
  return started.get(load) as Promise<CrashSdk | null>;
}

/** Server start-up (instrumentation.ts register): starts Sentry when there is a DSN. */
export async function startCrashReporting(deps: Deps = {}): Promise<void> {
  await start(deps);
}

/**
 * Next's onRequestError: an error in a page, route handler or server action.
 * Only the path (no query) and the method go on; the request's headers and
 * cookies never do.
 */
export async function reportRequestError(
  error: unknown,
  request: { path: string; method: string; headers: unknown },
  context: Record<string, unknown>,
  deps: Deps = {},
): Promise<void> {
  try {
    const sdk = await start(deps);
    sdk?.captureRequestError(error, safeRequestInfo(request), context);
  } catch {
    // Reporting a crash never causes one.
  }
}

/** The error page (app/global-error.tsx): the browser's side. */
export async function reportClientCrash(error: unknown, deps: Deps = {}): Promise<void> {
  try {
    const sdk = await start(deps);
    sdk?.captureException(error);
  } catch {
    // Reporting a crash never causes one.
  }
}
