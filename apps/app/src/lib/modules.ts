// Product rules on top of a club's own module switches, applied where the
// club's config arrives (hooks.tsx), so every tab, screen and card follows.
//
// - Vision (AI match tracking) is trained on badminton: it is offered only to
//   clubs that play badminton, whatever the club switched on. A club's own
//   name for it stays ("Wolf Vision" at Three Wolves).
// - The store app leaves out the modules whose store paperwork isn't done
//   (STORE_HELD_MODULES), whatever the server sends. Test builds and the
//   browser keep them.
import { TEST_BUILD } from "./build.ts";
import { isNative } from "./native/platform.ts";

/**
 * Not in a production store build, even when a club's server lists them: their screens (/market/*, /family) must not
 * be reachable there until the stores have what they ask for. Remove each name when its store paperwork is done:
 * - "marketplace": the stores' rules for person-to-person listings (reporting, the listing's review notes).
 * - "juniors": the stores' rules for children's data (the age rating and the data-safety forms).
 */
export const STORE_HELD_MODULES: readonly string[] = ["marketplace", "juniors"];

/** The modules a production store build shows: all of them in a browser and in a store test build. */
export function storeModules(modules: readonly string[], store: boolean = isNative() && !TEST_BUILD): string[] {
  return store ? modules.filter((m) => !STORE_HELD_MODULES.includes(m)) : [...modules];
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
