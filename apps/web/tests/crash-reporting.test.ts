// Crash reports from the website, admin and API (store plan Task 4.1).
// Sentry is off without NEXT_PUBLIC_SENTRY_DSN; with it, what is sent has no
// person (packages/core crash-config, tested in apps/app/tests/crash-scrub).
// Here: the server's side of it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PII_KEYS, scrubEvent } from "@luvallplay/core/crash-config";
import { reportClientCrash, reportRequestError, webCrashOptions } from "../lib/crash.ts";

const DSN = "https://abc@o4510.ingest.de.sentry.io/4511";
const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");

test("no DSN: no options, nothing loaded, nothing captured (server and browser)", async () => {
  assert.equal(webCrashOptions({}), null);
  assert.equal(webCrashOptions({ NEXT_PUBLIC_SENTRY_DSN: "" }), null);
  let loads = 0;
  const load = async () => (loads++, { captureRequestError() {}, captureException() {}, init() {} });
  await reportRequestError(new Error("x"), { path: "/a", method: "GET", headers: {} }, { routerKind: "App Router" }, { env: {}, load });
  await reportClientCrash(new Error("x"), { env: {}, load });
  assert.equal(loads, 0);
});

test("the release is the commit; the environment is Vercel's", () => {
  const o = webCrashOptions({ NEXT_PUBLIC_SENTRY_DSN: DSN, VERCEL_GIT_COMMIT_SHA: "0123456789abcdef0123", VERCEL_ENV: "production" });
  assert.ok(o);
  assert.equal(o.release, "0123456789ab");
  assert.equal(o.environment, "production");
  assert.equal(o.sendDefaultPii, false);
  assert.equal(o.tracesSampleRate, 0);
});

test("a request error reaches Sentry with its path and method only: no headers, no query, no cookie", async () => {
  const seen: unknown[] = [];
  const sdk = { captureRequestError: (...args: unknown[]) => void seen.push(args), captureException() {}, init() {} };
  await reportRequestError(
    new Error("boom"),
    { path: "/api/auth/verify?token=Zm9vYmFyYmF6cXV4MTIzNDU2Nzg5MGFiY2RlZmdoaWo", method: "POST", headers: { cookie: "tw_player=abc", authorization: "Bearer abc" } },
    { routerKind: "App Router", routePath: "/api/auth/verify", routeType: "route" },
    { env: { NEXT_PUBLIC_SENTRY_DSN: DSN }, load: async () => sdk },
  );
  assert.equal(seen.length, 1);
  const [, request] = seen[0] as [Error, { path: string; method: string; headers: object }];
  assert.deepEqual(request, { path: "/api/auth/verify", method: "POST", headers: {} });
});

test("a failure inside crash reporting never breaks the request", async () => {
  await reportRequestError(new Error("x"), { path: "/", method: "GET", headers: {} }, { routerKind: "App Router" }, { env: { NEXT_PUBLIC_SENTRY_DSN: DSN }, load: async () => Promise.reject(new Error("no sdk")) });
  await reportClientCrash(new Error("x"), { env: { NEXT_PUBLIC_SENTRY_DSN: DSN }, load: async () => Promise.reject(new Error("no sdk")) });
});

test("the browser side starts Sentry once, with the scrubbing options, then captures", async () => {
  const calls: string[] = [];
  let options: Record<string, unknown> | undefined;
  const sdk = { init: (o: Record<string, unknown>) => (calls.push("init"), (options = o)), captureException: () => void calls.push("capture"), captureRequestError() {} };
  const deps = { env: { NEXT_PUBLIC_SENTRY_DSN: DSN }, load: async () => sdk };
  await reportClientCrash(new Error("a"), deps);
  await reportClientCrash(new Error("b"), deps);
  assert.deepEqual(calls, ["init", "capture", "capture"]);
  assert.equal(options?.beforeSend, scrubEvent);
  assert.equal(options?.sendDefaultPii, false);
  assert.equal(options?.tracesSampleRate, 0);
  assert.equal(options?.replaysSessionSampleRate, 0);
});

test("no session pings and no trace headers from the server either", async () => {
  let options: { integrations: (d: { name: string }[]) => { name: string; opts?: unknown }[]; tracePropagationTargets?: unknown } | undefined;
  const sdk = {
    init: (o: unknown) => void (options = o as typeof options),
    captureException() {},
    captureRequestError() {},
    httpIntegration: (opts: unknown) => ({ name: "Http", opts }),
  };
  await reportClientCrash(new Error("a"), { env: { NEXT_PUBLIC_SENTRY_DSN: "https://k@o9.ingest.de.sentry.io/9" }, load: async () => sdk });
  assert.deepEqual(options?.tracePropagationTargets, []);
  const out = options?.integrations([{ name: "Http" }, { name: "BrowserSession" }, { name: "Dedupe" }]) ?? [];
  assert.deepEqual(out.map((i) => i.name), ["Http", "Dedupe"]);
  assert.deepEqual(out[0].opts, { sessions: false, disableIncomingRequestSpans: true });
});

test("the keys that must never be sent are the same list everywhere", () => {
  assert.ok(PII_KEYS.includes("authorization") && PII_KEYS.includes("cookie") && PII_KEYS.includes("email") && PII_KEYS.includes("phone") && PII_KEYS.includes("token"));
});

test("instrumentation.ts reports request errors through the scrubbing wrapper, and starts Sentry only with a DSN", () => {
  const text = read("../instrumentation.ts");
  assert.match(text, /export (async )?function onRequestError|export const onRequestError/);
  assert.match(text, /reportRequestError/);
  assert.doesNotMatch(text, /^import .*@sentry/m, "Sentry is loaded on demand, not at start-up");
});

test("app/global-error.tsx exists, is a client component and reports through the browser wrapper", () => {
  const text = read("../app/global-error.tsx");
  assert.match(text, /^"use client"/);
  assert.match(text, /reportClientCrash/);
  assert.doesNotMatch(text, /^import .*@sentry/m);
});

test("the CSP allows the ingest host from the DSN, and the Sentry build step never fails or phones home without the token", () => {
  const config = read("../next.config.ts");
  assert.match(config, /ingestOrigin\(process\.env\.NEXT_PUBLIC_SENTRY_DSN\)/);
  assert.match(config, /withSentryConfig/);
  assert.match(config, /telemetry:\s*false/);
  assert.match(config, /SENTRY_AUTH_TOKEN/);
  assert.match(config, /errorHandler/);
});
