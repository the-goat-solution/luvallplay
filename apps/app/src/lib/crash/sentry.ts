// The lazy chunk: Sentry itself. Loaded by lib/crash/index.ts after the
// first screen, and only in a build with a DSN. The only file in the app that
// imports @sentry/* (tests/crash-start.test.ts checks).
//
// Privacy (the store forms: crash data and diagnostics, not linked, not
// tracking): the options and scrubbers are packages/core crash-config. No
// user is set, no tracing, no replay, no profiling, no session pings; typed
// input and console output are not recorded as breadcrumbs.
import * as Sentry from "@sentry/react";
import { UNWANTED_INTEGRATIONS, crashOptions } from "@luvallplay/core/crash-config";
import type { CrashSink, LoadOptions } from "./start.ts";

export async function startSentry({ dsn, release, native }: LoadOptions): Promise<CrashSink> {
  const base = crashOptions({ dsn, release, environment: native ? "native" : "web" });
  if (!base) throw new Error("no usable DSN");
  const options = {
    ...base,
    integrations: (defaults: ReturnType<typeof Sentry.getDefaultIntegrations>) => [
      ...defaults.filter((i) => i.name !== "Breadcrumbs" && !UNWANTED_INTEGRATIONS.has(i.name)),
      // Page changes and failed requests, as scrubbed breadcrumbs; no clicks, no console.
      Sentry.breadcrumbsIntegration({ console: false, dom: false, fetch: true, history: true, xhr: true, sentry: true }),
    ],
  };
  if (native) {
    // The store app: the native crash reporter (iOS and Android) as well as the JavaScript one.
    // Everything optional that records usage is off.
    const Capacitor = await import("@sentry/capacitor");
    Capacitor.init(
      {
        ...options,
        enableNative: true,
        enableNativeNagger: false,
        enableAppHangTracking: false,
        enableCaptureFailedRequests: false,
        attachThreads: false,
      },
      Sentry.init,
    );
  } else {
    Sentry.init(options);
  }
  return { capture: (error) => void Sentry.captureException(error) };
}

/** The native crash of the test-crash build (lib/crash/test-crash.ts): closes the app; the report is sent when it next opens. */
export async function nativeTestCrash(): Promise<void> {
  const Capacitor = await import("@sentry/capacitor");
  Capacitor.nativeCrash();
}
