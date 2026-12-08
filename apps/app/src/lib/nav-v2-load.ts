// The new navigation's rules (lib/nav-v2.ts) and its kept choices (lib/club-choice.ts), loaded only when the flag is
// on (lib/nav-flag.ts), before the shell first draws (router.tsx, the shell route's beforeLoad): someone on today's
// navigation never downloads them, and the first screen's budget (scripts/check-budget.mjs) doesn't carry them.
import type * as Rules from "./nav-v2.ts";
import type * as Choice from "./club-choice.ts";
import type * as Trail from "./trail.ts";

export type NavV2 = typeof Rules & typeof Choice & typeof Trail;

/** The loaded module, or null before loadNavV2() (and always with the flag off). */
export let navV2: NavV2 | null = null;

export async function loadNavV2(): Promise<void> {
  if (navV2) return;
  const [rules, choice, trail] = await Promise.all([import("./nav-v2.ts"), import("./club-choice.ts"), import("./trail.ts")]);
  navV2 = { ...rules, ...choice, ...trail };
}
