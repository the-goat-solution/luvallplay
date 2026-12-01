// Crash reporting for the players' app and the store apps (store plan Task
// 4.1). Off unless the build has a DSN (VITE_SENTRY_DSN); then Sentry loads
// after the first screen, when the browser is idle (lib/crash/sentry.ts).
// What is sent: packages/core crash-config (no person, no tracing, no replay).
import { BUILD_ID } from "../build.ts";
import { isNative } from "../native/platform.ts";
import { createCrashReporter } from "./start.ts";

const idle = (run: () => void) => {
  const w = window as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
  if (w.requestIdleCallback) w.requestIdleCallback(run, { timeout: 5000 });
  else setTimeout(run, 2500);
};

const reporter = createCrashReporter({
  dsn: import.meta.env.VITE_SENTRY_DSN,
  release: BUILD_ID,
  native: isNative(),
  target: window,
  // The env check is replaced at build time: a build without a DSN doesn't contain Sentry at all.
  load: (options) => (import.meta.env.VITE_SENTRY_DSN ? import("./sentry.ts").then((m) => m.startSentry(options)) : Promise.reject(new Error("no DSN"))),
  idle,
});

/** Call first, before any await: errors while the page starts up are kept. */
export const listenForCrashes = reporter.listen;
/** Call once, after the first render has been asked for. */
export const startCrashReporting = reporter.start;
/** Wraps start-up work: if it throws, crash reporting starts anyway. */
export const guardStartup = reporter.guard;
/** An error the app caught and showed (the "Something went wrong" screen). */
export const reportCrash = reporter.report;
