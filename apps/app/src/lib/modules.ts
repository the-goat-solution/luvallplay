// Product rules on top of a club's own module switches, applied where the
// club's config arrives (hooks.tsx), so every tab, screen and card follows.
//
// - Vision (AI match tracking) is trained on badminton: it is offered only to
//   clubs that play badminton, whatever the club switched on. A club's own
//   name for it stays ("Wolf Vision" at Three Wolves).
// - The store app leaves out the modules the stores haven't reviewed yet, or
//   shows them only from the store version that was (STORE_HELD_MODULES),
//   whatever the server sends. Test builds and the browser keep them.
import { TEST_BUILD } from "./build.ts";
import { isNative } from "./native/platform.ts";

/**
 * Not in a production store build, even when a club's server lists them: their screens (/market/*, /family) must not
 * be reachable there until the stores have reviewed them. Each name says from which store version (the shell's own,
 * set at start by lib/native/shell-version.ts) it may show; null: in no store version yet.
 * - "marketplace": from 2.1.3, the version submitted to Apple and Google with the Marketplace's review notes
 *   (docs/plans/store/marketplace-review-notes.md). An older version keeps it hidden even after an update over the
 *   air, whose code is newer than what App Review saw in that version (Apple 2.3.1, "no hidden features").
 * - "juniors": in none yet (the stores' rules for children's data: the age rating and the data-safety forms).
 */
export const STORE_HELD_MODULES: Readonly<Record<string, string | null>> = { marketplace: "2.1.3", juniors: null };

let installed: string | null = null;

/** The store app's own version, set once at start by lib/native/shell-version.ts (which checks its form). */
export const setShellVersion = (v: string | null) => (installed = v);

/** Each part padded, so versions compare as text ("2.1.10" after "2.1.3"). */
const key = (v: string) => v.replace(/\d+/g, (n) => n.padStart(4, "0"));

/** Whether `version` ("2.1.10") is at least `min` ("2.1.3"); false without one. */
export const atLeast = (version: string | null, min: string) => key(version ?? "") >= key(min);

/** The modules a production store build shows: all of them in a browser and in a store test build. */
export function storeModules(modules: readonly string[], store: boolean = isNative() && !TEST_BUILD, version: string | null = installed): string[] {
  // A held module shows from its version on (undefined: not held; null: never).
  return store ? modules.filter((m) => STORE_HELD_MODULES[m] === undefined || atLeast(version, STORE_HELD_MODULES[m] ?? "~")) : [...modules];
}

/** Modules that need a sport, and the sports they work for. */
const NEEDS_SPORT: Record<string, readonly string[]> = { vision: ["badminton"] };

/** The club's modules as the app offers them. */
export function offeredModules(modules: readonly string[], sports: readonly string[]): string[] {
  const plays = new Set(sports.map((s) => s.trim().toLowerCase()));
  return modules.filter((m) => !NEEDS_SPORT[m] || NEEDS_SPORT[m].some((s) => plays.has(s)));
}

/** A club config with the product rules applied (the rest untouched). */
export function withProductRules<C extends { modules: string[]; club: { sports: string[] } }>(config: C): C {
  const modules = storeModules(offeredModules(config.modules, config.club.sports));
  return modules.length === config.modules.length ? config : { ...config, modules };
}
