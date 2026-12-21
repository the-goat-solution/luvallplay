import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
// Luvallplay's own fonts (bundled; only the weights the app uses). A club's
// fonts come from its own website (lib/club-fonts.ts).
import "@fontsource/be-vietnam-pro/400.css";
import "@fontsource/be-vietnam-pro/600.css";
import "@fontsource/be-vietnam-pro/700.css";
import "@fontsource/barlow-condensed/600.css";
import "@fontsource/barlow-condensed/700.css";
import "@fontsource/barlow-condensed/800.css";
import "@luvallplay/ui/tokens.css";
import "@luvallplay/ui/system.css";
import "./styles/app.css";
import "./styles/fold-app.css";
import "./styles/notice.css";
import { api, apiAs, storage, store } from "./app.ts";
import { watchInstall } from "./lib/install.ts";
import { clearOffline, ownerOf, restoreCache, saveCache } from "./lib/offline.ts";
import { startQueue } from "./lib/queue.ts";
import { guardStartup, listenForCrashes, startCrashReporting } from "./lib/crash/index.ts";
import { isNative } from "./lib/native/platform.ts";
import { loadLang, pickLang } from "./lib/messages.ts";
import { resolveMode } from "./lib/theme.ts";
import { NO_RETRY_STATUSES } from "./lib/startup.ts";
import { loadSignIn, router } from "./router.tsx";

// Errors while the page starts up are kept for crash reports (off without VITE_SENTRY_DSN).
listenForCrashes();

// The right light or dark before the first paint.
document.documentElement.setAttribute("data-theme", resolveMode(store.get().theme, window.matchMedia("(prefers-color-scheme: dark)").matches));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // A refused token or a missing club won't get better by asking again.
      // A 503 (the server's database is unavailable) means "later": not two more tries at once.
      retry: (count, err) => !NO_RETRY_STATUSES.includes((err as { status?: number }).status ?? 0) && count < 2,
      refetchOnWindowFocus: false,
      // Kept a day (not five minutes), so the saved screens stay saved while unused.
      gcTime: 24 * 3600_000,
    },
  },
});

// In the store app the token comes from the phone's secret store: wait for
// it, so the first screen is the right one (Home, not sign-in). At once in a browser.
await guardStartup(() => store.ready());
// The store app's own version, for the modules that show only from a reviewed version (lib/modules.ts); a
// chunk of its own, fetched in the store app only.
if (isNative()) await import("./lib/native/shell-version.ts").then((m) => m.loadShellVersion());
// Signed out, sign-in is the first screen: its code (a chunk of its own, router.tsx) is fetched now, beside the rest.
if (!store.get().token) void loadSignIn();

// What was on screen last time opens at once, also offline (lib/offline.ts).
restoreCache(queryClient, storage, store.get().token);
saveCache(queryClient, storage, () => store.get().token);
let lastToken = store.get().token;
store.subscribe(() => {
  const token = store.get().token;
  if (!token) {
    clearOffline(storage);
    queryClient.clear();
    // The store app, however the person was signed out (a refused session, the start-up error screen, a deleted
    // account): this phone forgets its push address, so the next person here isn't shown notifications as "on" and
    // doesn't get the last person's. The server is told with the session that just ended, when it still answers.
    const was = lastToken;
    if (isNative()) void import("./lib/native/push-device.ts").then((p) => p.dropPushOnSignOut(storage, was ? (address) => apiAs(was).account.pushRemoveDevice({ token: address }) : null)).catch(() => {});
  }
  lastToken = token;
});
startQueue(queryClient);
// The store app is installed already and carries its own files: no "Install
// the app" and no service worker there (it would only keep a second copy,
// and stores reject apps that offer to install themselves).
if (!isNative()) watchInstall();

// A store test build (it talks to the test copy, not the live clubs) says so on every screen.
if (import.meta.env.VITE_TEST_BUILD === "1") {
  void Promise.all([import("./lib/test-build.ts"), import("./styles/test-build.css")]).then(([m]) => m.showTestRibbon(document)).catch(() => {});
}

// The app shell from this device when there's no connection (public/sw.js). Built pages only.
if (import.meta.env.PROD && "serviceWorker" in navigator && !isNative()) {
  window.addEventListener("load", () => void navigator.serviceWorker.register("/sw.js").catch(() => {}));
}

// The text of the language the first screen will be in, before it draws
// (English is built in). Without a connection or in time: English for now,
// and the screens draw again when it arrives.
await guardStartup(() => Promise.race([loadLang(pickLang(store.get().lang, null, navigator.language)).catch(() => {}), new Promise((done) => setTimeout(done, 3000))]));

// The store app only: links that open the app land on their screen, and the
// Android back button closes sheets before it goes back (lib/native/shell.ts).
if (isNative()) {
  // A foldable iPhone's fold, from the shell (WKWebView has no viewport segments): lib/native/fold.ts.
  void import("./lib/native/fold.ts").then((m) => m.startFold()).catch(() => {});
  // The system's status column on iPhone Duo (it grows with a live activity), from the shell: lib/native/status.ts.
  void import("./lib/native/status.ts").then((m) => m.startStatus()).catch(() => {});
  void import("./lib/native/shell.ts").then((m) => {
    m.startShell({ go: (path) => router.history.push(path), back: () => router.history.back(), signedIn: () => !!store.get().token });
    // Notifications are on for this phone and it has a new push address: the server learns it.
    const token = store.get().token;
    if (token) void import("./lib/native/push-device.ts").then((p) => p.refreshPush({ storage, owner: ownerOf(token), server: { register: (v) => api.account.pushDevice(v), remove: (v) => api.account.pushRemoveDevice(v) } })).catch(() => {});
  });
}

// Crash reports (off without VITE_SENTRY_DSN): Sentry loads once the browser is idle, after the first screen.
startCrashReporting();

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
