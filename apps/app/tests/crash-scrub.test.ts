// Crash reports carry no person (store forms: Crash data and Diagnostics,
// NOT linked, NOT tracking, App Functionality). The scrubbers are pure
// (packages/core crash-config) and shared by the server, the app and the
// store apps. One test per promise.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PII_KEYS, crashOptions, ingestOrigin, safeRequestInfo, scrubBreadcrumb, scrubEvent } from "@luvallplay/core/crash-config";

const TOKEN = "tw_8f3kQ2mZp9LxV1aBcD4eFgH7iJkL0nOp";
const SESSION = "Zm9vYmFyYmF6cXV4MTIzNDU2Nzg5MGFiY2RlZmdoaWo";

function dirtyEvent() {
  return {
    event_id: "0123456789abcdef0123456789abcdef",
    release: "abc123",
    message: `Sign in failed for jo.player@example.com phone +64 21 555 0199 token ${TOKEN}`,
    user: { id: "42", email: "jo.player@example.com", username: "jo", ip_address: "203.0.113.9" },
    request: {
      url: `https://app.luvallplay.com/auth/link?token=${SESSION}&next=%2Fhome#frag`,
      method: "POST",
      query_string: `token=${SESSION}`,
      cookies: { tw_player: SESSION },
      data: { email: "jo.player@example.com", code: "123456" },
      headers: { Authorization: `Bearer ${SESSION}`, Cookie: `tw_player=${SESSION}`, "User-Agent": "x" },
    },
    exception: { values: [{ type: "Error", value: `bad token ${TOKEN} for 0211234567 (jo.player@example.com)`, stacktrace: { frames: [{ filename: "https://app.luvallplay.com/assets/Home-abc.js?v=1", lineno: 3 }] } }] },
    breadcrumbs: [{ category: "fetch", message: "x", data: { url: `/api/me?token=${SESSION}`, authorization: `Bearer ${SESSION}`, email: "a@b.co" } }],
    extra: { phone: "0211234567", note: `see ${SESSION}`, nested: { cookie: "a=b", password: "hunter2" } },
    contexts: { device: { model: "iPhone" }, app: { app_version: "1.0" } },
    tags: { who: "jo.player@example.com" },
    server_name: "ip-10-0-0-1",
  };
}

test("an event comes out with no email, phone, token, header, cookie, query token or user", () => {
  const out = scrubEvent(dirtyEvent());
  assert.ok(out);
  const text = JSON.stringify(out);
  for (const leak of ["jo.player@example.com", "a@b.co", "555 0199", "0211234567", TOKEN, SESSION, "Bearer", "tw_player", "203.0.113.9", "hunter2", "\"123456\"", "next=", "?v=1", "ip-10-0-0-1"]) {
    assert.ok(!text.includes(leak), `${leak} is still in the event`);
  }
  assert.equal(out.user, undefined);
  assert.equal(out.request?.headers, undefined);
  assert.equal(out.request?.cookies, undefined);
  assert.equal(out.request?.data, undefined);
  assert.equal(out.request?.query_string, undefined);
  assert.equal(out.request?.method, "POST");
  assert.equal(out.request?.url, "https://app.luvallplay.com/auth/link");
});

test("what a developer needs stays: ids, release, error type, stack, device model", () => {
  const out = scrubEvent(dirtyEvent());
  assert.equal(out?.event_id, "0123456789abcdef0123456789abcdef");
  assert.equal(out?.release, "abc123");
  assert.equal(out?.exception?.values?.[0].type, "Error");
  assert.equal(out?.exception?.values?.[0].stacktrace?.frames?.[0].lineno, 3);
  assert.equal(out?.exception?.values?.[0].stacktrace?.frames?.[0].filename, "https://app.luvallplay.com/assets/Home-abc.js");
  assert.deepEqual(out?.contexts, { device: { model: "iPhone" }, app: { app_version: "1.0" } });
});

test("every key in PII_KEYS is filtered wherever it sits, in any letter case", () => {
  assert.ok(PII_KEYS.length >= 10);
  for (const key of PII_KEYS) {
    for (const k of [key, key.toUpperCase()]) {
      const out = scrubEvent({ extra: { [k]: "value-1", deep: [{ [k]: "value-2" }] }, breadcrumbs: [{ data: { [k]: "value-3" } }] });
      assert.ok(!JSON.stringify(out).includes("value-"), `${k} was not filtered`);
    }
  }
});

test("a breadcrumb is scrubbed the same way; clicks on fields and the console are dropped", () => {
  const crumb = scrubBreadcrumb({ category: "fetch", message: "GET /api/me?token=" + SESSION, data: { url: "/api/me?token=" + SESSION, email: "a@b.co", status_code: 200 } });
  assert.ok(crumb);
  assert.ok(!JSON.stringify(crumb).includes(SESSION));
  assert.ok(!JSON.stringify(crumb).includes("a@b.co"));
  assert.equal(crumb.data?.status_code, 200);
  assert.equal(scrubBreadcrumb({ category: "console", message: "jo@example.com" }), null);
  assert.equal(scrubBreadcrumb({ category: "ui.input", message: "input" }), null);
});

test("the server's request info keeps the path and method only", () => {
  const info = safeRequestInfo({ path: `/api/auth/verify?token=${SESSION}`, method: "POST", headers: { cookie: "tw_player=" + SESSION, authorization: "x" } });
  assert.deepEqual(info, { path: "/api/auth/verify", method: "POST", headers: {} });
});

test("the options keep 1.0's promises: no PII, no tracing, no replay, no profiling, no sessions", () => {
  const o = crashOptions({ dsn: "https://k@o1.ingest.de.sentry.io/2", release: "r1", environment: "production" });
  assert.ok(o);
  assert.equal(o.sendDefaultPii, false);
  assert.equal(o.tracesSampleRate, 0);
  assert.equal(o.profilesSampleRate, 0);
  assert.equal(o.replaysSessionSampleRate, 0);
  assert.equal(o.replaysOnErrorSampleRate, 0);
  assert.equal(o.enableAutoSessionTracking, false);
  assert.equal(o.release, "r1");
  assert.equal(o.beforeSend, scrubEvent);
  assert.equal(o.beforeBreadcrumb, scrubBreadcrumb);
  assert.ok(o.maxBreadcrumbs <= 30);
});

test("no DSN, no reporting: options are null; a bad DSN is ignored", () => {
  assert.equal(crashOptions({ dsn: "", release: "r" }), null);
  assert.equal(crashOptions({ dsn: undefined, release: "r" }), null);
  assert.equal(crashOptions({ dsn: "http://k@insecure.example/1", release: "r" }), null);
  assert.equal(crashOptions({ dsn: "not a dsn", release: "r" }), null);
});

test("the CSP gets the ingest host from the DSN and nothing else", () => {
  assert.equal(ingestOrigin("https://abc123@o4510.ingest.de.sentry.io/4511"), "https://o4510.ingest.de.sentry.io");
  assert.equal(ingestOrigin("https://abc123@sentry.example.com/7"), "https://sentry.example.com");
  assert.equal(ingestOrigin(""), null);
  assert.equal(ingestOrigin(undefined), null);
  assert.equal(ingestOrigin("https://k@evil.com; script-src *"), null);
  assert.equal(ingestOrigin("http://k@plain.example/1"), null);
});
