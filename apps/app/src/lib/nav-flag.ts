// The navigation restructure (build sheet N0: global tabs Home, Community, Clubs, Compete, Me; the club in the
// address) ships behind this flag (Build standards C12). The store app builds with it on
// (apps/native/scripts/build-web.mjs, from 2.0.0); the web app is off until its build says so.
//
// On when the build says so (VITE_NAV_V2=1), or on one device for testing: localStorage "luvallplay.navV2" set to
// "1" turns it on and "0" turns it off, whatever the build says. Read once, as the app starts (the routes and the shell
// are chosen then): reload after changing it.

/** The device's override (exact key, without the app's own storage prefix, so it is easy to set from dev tools). */
export const NAV_V2_KEY = "luvallplay.navV2";

/** The rule itself: the device's "1" or "0" wins, else the build's VITE_NAV_V2 ("1" is on). */
export function navV2From(build: string | undefined, device: string | null | undefined): boolean {
  if (device === "1") return true;
  if (device === "0") return false;
  return build === "1";
}

function deviceOverride(): string | null {
  try {
    return globalThis.localStorage?.getItem(NAV_V2_KEY) ?? null;
  } catch {
    // Storage blocked (private mode): the build decides.
    return null;
  }
}

let cached: boolean | undefined;

/** Whether this run of the app uses the new navigation. Read once and kept: switching mid-run would mix two route maps. */
export function navV2Enabled(): boolean {
  cached ??= navV2From((import.meta as { env?: { VITE_NAV_V2?: string } }).env?.VITE_NAV_V2, deviceOverride());
  return cached;
}
