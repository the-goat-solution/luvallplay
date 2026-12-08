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
import { atLeast, shellVersion } from "./native/shell-version.ts";

/**
 * Not in a production store build, even when a club's server lists them: their screens (/market/*, /family) must not
 * be reachable there until the stores have reviewed them. Each name says from which store version (the shell's own,
 * lib/native/shell-version.ts) it may show; null: in no store version yet.
 * - "marketplace": from 2.1.3, the version submitted to Apple and Google with the Marketplace's review notes
 *   (docs/plans/store/marketplace-review-notes.md). An older version keeps it hidden even after an update over the
 *   air, whose code is newer than what App Review saw in that version (Apple 2.3.1, "no hidden features").
 * - "juniors": in none yet (the stores' rules for children's data: the age rating and the data-safety forms).
 */
export const STORE_HELD_MODULES: Readonly<Record<string, string | null>> = { marketplace: "2.1.3", juniors: null };

/** The modules a production store build shows: all of them in a browser and in a store test build. */
export function storeModules(modules: readonly string[], store: boolean = isNative() && !TEST_BUILD, version: string | null = shellVersion()): string[] {
  if (!store) return [...modules];
  return modules.filter((m) => {
    if (!(m in STORE_HELD_MODULES)) return true;
    const from = STORE_HELD_MODULES[m];
    return from !== null && atLeast(version, from);
  });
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
