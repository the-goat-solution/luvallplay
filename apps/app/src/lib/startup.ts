// Whether the app may keep showing its splash while it opens, or must say
// it couldn't. The splash (Frame.tsx's Splash) waits for the person's clubs
// and their club's look; if those can't be had, it must never wait for ever:
// a server that's down, unreachable or refusing in a way the app doesn't
// expect would otherwise leave the phone on the mark with nothing to tap
// (TestFlight build 13, 30 Nov 2026).

/** How long the splash may show before the app says it couldn't open. */
export const STARTUP_LIMIT_MS = 15_000;

export type StartupView = "splash" | "error" | "ready";

/**
 * Whether the server said it is temporarily unavailable (503: its database
 * can't be had, lib/db-breaker.ts on the server). Then the error says so,
 * not "we couldn't reach your club", and asking again at once is pointless.
 */
export function serverUnavailable(...errors: unknown[]): boolean {
  return errors.some((e) => (e as { status?: unknown } | null)?.status === 503);
}

/** Statuses a query never asks again for: a refused token or a missing club won't get better, and a 503 means "later". */
export const NO_RETRY_STATUSES: readonly number[] = [401, 403, 404, 503];

/**
 * `waiting`: what the screen needs isn't there yet. `failed`: a request for it
 * has failed and nothing saved can stand in. `waitedMs`: how long it has
 * been waiting.
 */
export function startupView({ waiting, failed, waitedMs }: { waiting: boolean; failed: boolean; waitedMs: number }, limitMs = STARTUP_LIMIT_MS): StartupView {
  if (!waiting) return "ready";
  if (failed || waitedMs >= limitMs) return "error";
  return "splash";
}
