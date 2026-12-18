// The app's singletons: storage, the persistent choices, the API clients.
import { createTransport } from "@luvallplay/api/client";
import { createApi, type Api } from "@luvallplay/api/client.gen";
import { API_PREFIX } from "@luvallplay/api/routes";
import { trustedHost } from "./lib/api-host.ts";
import { clubApiBases } from "./lib/club-apis.ts";
import { nativeSecrets } from "./lib/native/secure-storage.ts";
import { browserStorage } from "./lib/storage.ts";
import { createStore } from "./lib/store.ts";

export const storage = browserStorage();
// In the store app the session token is kept in the phone's Keychain or
// Keystore (asynchronous: main.tsx waits for store.ready()); in a browser, in
// this page's storage as before.
export const store = createStore(storage, nativeSecrets());

/** The home API host: "" means this page's own origin. */
export const HOME_HOST = (import.meta.env.VITE_API_BASE ?? "").replace(/\/+$/, "");
const TRUSTED_HOSTS = [HOME_HOST, ...(import.meta.env.VITE_API_HOSTS ?? "").split(/[\s,]+/), "https://api.luvallplay.com"].filter(Boolean);

const clients = new Map<string, Api>();

/**
 * The API on `host`. Every client sends the session token and signs the app
 * out on a 401, but only when that answer was about the session the app
 * still has: a slow call from before signing in again must not sign the new
 * session out.
 */
export function apiOn(host: string): Api {
  let api = clients.get(host);
  if (!api) {
    api = createApi(createTransport({ baseUrl: host, getToken: () => store.get().token, onUnauthorized: (used) => void (used === store.get().token && store.signOut()) }));
    clients.set(host, api);
  }
  return api;
}

export const api = apiOn(HOME_HOST);

/** The home API as a session that has just ended on this device (sign-out's last, best-effort calls); it never signs anyone out. */
export function apiAs(token: string): Api {
  return createApi(createTransport({ baseUrl: HOME_HOST, getToken: () => token }));
}

/** The API of a club, from the `apiBase` the server gave for it (its region's host), when the app trusts that host. */
export function apiForClub(apiBase: string | undefined): Api {
  return apiOn(clubHost(apiBase));
}

/** The host a club's API calls go to ("" for this page's own origin). */
export function clubHost(apiBase: string | undefined): string {
  return trustedHost(apiBase, API_PREFIX, HOME_HOST, globalThis.location?.origin ?? "", TRUSTED_HOSTS);
}

/** Where each club's API is, as the club list and the directory last said (lib/club-apis.ts). */
export const clubApis = clubApiBases();

/** Remembers the clubs' API bases from a server's answer (clubs.list, clubs.directory), and gives the answer back. */
export function withClubApis<R extends { clubs: readonly { slug: string; apiBase?: string | null }[] }>(answer: R): R {
  clubApis.remember(answer.clubs);
  return answer;
}
