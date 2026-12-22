// The website's cached pages and a database that can't be had (the compute
// diet: the home page is regenerated a few times a day, not every minute).
//
// A page regenerated while the database is unavailable would be built from
// fallbacks (no prices, every module on, built-in settings) and then served
// for hours. Throwing instead keeps the last good copy: Next.js serves it and
// tries again on a later request (lib/db-breaker.ts makes that try cheap).
// Not at build time, where there is no earlier copy to keep (a build must not
// fail because the database is asleep or over its quota), and not in
// development.
import { databaseFailedSince } from "./db-breaker.ts";

export class DatabaseUnavailableDuringRender extends Error {
  constructor() {
    super("The database was unavailable while this page was built: the last good copy stays.");
    this.name = "DatabaseUnavailableDuringRender";
  }
}

/** Starts watching a render: call the answer's `check()` once the page's data is read. */
export function watchRender(env: Record<string, string | undefined> = process.env): { check: () => void } {
  const since = Date.now();
  return { check: () => keepLastGoodPage(since, env) };
}

export function keepLastGoodPage(since: number, env: Record<string, string | undefined> = process.env): void {
  if (env.NODE_ENV !== "production" || env.NEXT_PHASE === "phase-production-build") return;
  if (databaseFailedSince(since)) throw new DatabaseUnavailableDuringRender();
}

/**
 * A read that may fall back to its default while the site is being BUILT without a database (asleep, over its quota),
 * so a deploy never depends on the database being up. At run time the error stands: Next.js keeps the last good copy
 * of a cached page whose regeneration throws.
 */
export async function orFallbackAtBuild<T>(read: Promise<T>, fallback: T, env: Record<string, string | undefined> = process.env): Promise<T> {
  try {
    return await read;
  } catch (err) {
    if (env.NEXT_PHASE === "phase-production-build") return fallback;
    throw err;
  }
}
