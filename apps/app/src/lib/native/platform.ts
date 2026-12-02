// Whether the app runs inside its store app (the Capacitor shell, Phase 5)
// or in a browser. The shell puts `Capacitor` on the page before the app's
// code runs; nothing of Capacitor is bundled for this, so the web build
// carries no extra weight.
type CapacitorGlobal = {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: Record<string, unknown>;
};

const capacitor = (): CapacitorGlobal | undefined => (globalThis as { Capacitor?: CapacitorGlobal }).Capacitor;

/** In the store app on a phone or tablet (not the same page in a browser). */
export function isNative(): boolean {
  return capacitor()?.isNativePlatform?.() === true;
}

/** "ios", "android" or "web". */
export function platform(): "ios" | "android" | "web" {
  const p = isNative() ? capacitor()?.getPlatform?.() : "web";
  return p === "ios" || p === "android" ? p : "web";
}

/** A native plugin the shell registered, by its name; undefined in a browser or when the shell doesn't have it. */
export function plugin<T>(name: string): T | undefined {
  return isNative() ? (capacitor()?.Plugins?.[name] as T | undefined) : undefined;
}

/**
 * Whether this app may sell Vision passes. Not in a store app: Google Play
 * (and Apple) require their own billing for digital purchases inside an app,
 * and that isn't built yet (build plan §4.5.1, step 5). Memberships and
 * session fees are real-world club services and are not affected.
 * Remove this when Play Billing (through RevenueCat) ships.
 */
export function sellsPasses(): boolean {
  return !isNative();
}

/**
 * The last moment Vision is free in the store apps: 1 April 2027, 00:00 New
 * Zealand time (free until 31 March 2027). A 1.1 build with in-app purchase
 * must be out before then (tracked in W9).
 */
export const VISION_TRIAL_END: number = Date.parse("2027-04-01T00:00:00+13:00");

/** In a store app, before the end of the store trial: every Vision feature is open, with no pass and no paywall. */
export function visionFreeInNative(now: number = Date.now()): boolean {
  return isNative() && now < VISION_TRIAL_END;
}

/**
 * What the store app tells the Vision UI about access: "open" (free until the
 * trial end), "update" (the trial is over; the notice asks for an app update),
 * or undefined in a browser, where Vision's own trial and passes apply.
 */
export function storeVisionAccess(now: number = Date.now()): "open" | "update" | undefined {
  if (!isNative()) return undefined;
  return visionFreeInNative(now) ? "open" : "update";
}

/**
 * The Arena's line under "Record stats" (screens/arena/copy.ts), and whether "Free now" shows. A browser follows the
 * website's trial (`webTrial`, from the server) and names the price after it. The store app follows its own rules:
 * free until 31 March 2027, and never a price, because passes are not sold there.
 */
export function recordStatsHint(webTrial: boolean, now: number = Date.now()): { free: boolean; hint: "rec_stats_hint" | "rec_stats_hint_trial" | "rec_stats_hint_store" | "rec_stats_hint_plain" } {
  if (sellsPasses()) return { free: webTrial, hint: webTrial ? "rec_stats_hint_trial" : "rec_stats_hint" };
  const free = visionFreeInNative(now);
  return { free, hint: free ? "rec_stats_hint_store" : "rec_stats_hint_plain" };
}
