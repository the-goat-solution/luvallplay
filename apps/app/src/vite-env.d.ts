/// <reference types="vite/client" />
interface ImportMetaEnv {
  /** The home API host, e.g. https://api.luvallplay.com. Empty: this page's own origin. */
  readonly VITE_API_BASE?: string;
  /** Cloudflare Turnstile's site key for sign-in (cutover B1); unset: no check shown or sent. */
  readonly VITE_TURNSTILE_SITE_KEY?: string;
  /** The app's public address (default https://app.luvallplay.com): what links made inside the store app start with. */
  readonly VITE_PUBLIC_APP_URL?: string;
  /** More API hosts the app may talk to (other regions), space or comma separated. */
  readonly VITE_API_HOSTS?: string;
  /** The app's App Store page (https://apps.apple.com/...). Set once the iOS app is live: it turns on "Get the app" on iPhones and iPads. */
  readonly VITE_APP_STORE_URL?: string;
  /** The app's Google Play page (https://play.google.com/store/apps/details?id=...). Set once the Android app is live. */
  readonly VITE_PLAY_STORE_URL?: string;
  /** "1" in a store test build (apps/native, server "test"): a TEST ribbon on every screen. */
  readonly VITE_TEST_BUILD?: string;
  /** "1" only in the build the end-to-end journeys run against (tests/e2e/app.mjs): the tracker's demo sandbox may be opened by link. */
  readonly VITE_E2E?: string;
  /** "1" only in a one-off test-crash build (ios-release.yml / android-release.yml, test_crash): Settings → About gets "Send a test crash". Never in a store build (release:check). */
  readonly VITE_TEST_CRASH?: string;
  /** Sentry's DSN for crash reports (not secret). Without it Sentry is off: no init, no network. Native builds: repository variable SENTRY_DSN_APP. */
  readonly VITE_SENTRY_DSN?: string;
  /** The address of the small file that names the newest over-the-air bundle of this app (apps/native, scripts/ota.mjs; the repository variable OTA_BASE_URL). Without it the store app never looks for one. */
  readonly VITE_OTA_MANIFEST?: string;
  /** "1": the new navigation (build sheet N0: global tabs, the club in the address; lib/nav-flag.ts). Unset: today's. */
  readonly VITE_NAV_V2?: string;
}
