// The one-off test crash (docs/store/OWNER-CHECKLIST.md B3 step 4): only in a
// build made with VITE_TEST_CRASH=1 (ios-release.yml / android-release.yml,
// "test_crash" ticked), which can never go to a store. Settings → About shows
// the item only then (screens/settings/TestCrash.tsx); in every other build
// nothing imports this file and the bundler leaves it out.
//
// What it does, so the owner can check a real report in Sentry: no user, no IP
// address, no device id or name.
//  a) a JavaScript error nobody catches (Sentry's own handler reports it);
//  b) after NATIVE_DELAY_MS, on the phone only, a native crash
//     (@sentry/capacitor's nativeCrash()). The app closes; the native
//     crash report is sent the next time the app opens.
// The marker is in the error's text, so the owner can find the event, and so
// `release:check --built-web` can tell a test-crash build from a store build.

export const TEST_CRASH_MARKER = "luvallplay-test-crash";
/** Long enough for the JavaScript error's report to leave the phone first. */
export const NATIVE_DELAY_MS = 4000;

type Timer = (run: () => void, ms: number) => unknown;

/** Throws outside any try/catch, as a real uncaught error does. */
export function throwUncaught(schedule: Timer = setTimeout): void {
  schedule(() => {
    throw new Error(`${TEST_CRASH_MARKER}: JavaScript test error (Settings → About)`);
  }, 0);
}

/** (a) the JavaScript error now; (b) the native crash after the delay, when `nativeCrash` is given (the store app only). */
export function sendTestCrash(opts: { nativeCrash?: () => Promise<void>; schedule?: Timer }): { native: boolean } {
  const schedule = opts.schedule ?? setTimeout;
  throwUncaught(schedule);
  if (!opts.nativeCrash) return { native: false };
  const crash = opts.nativeCrash;
  schedule(() => void crash(), NATIVE_DELAY_MS);
  return { native: true };
}
