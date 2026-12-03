// lib/app-api.ts: the pure parts of the players' app API wrapper. The routes
// themselves are exercised end to end (tests/e2e/journeys.mjs, "API").
import { test } from "node:test";
import assert from "node:assert/strict";
import { PUBLIC_APP_ORIGIN, allowedOrigins, appReturnOrigin, cookieWriteAllowed, corsHeaders, sessionTokenFrom } from "../lib/app-api.ts";

const req = (headers: Record<string, string>) => new Request("https://club.example/api/v1/app/auth/session", { headers });

test("CORS: the app host and the Capacitor web views, never a wildcard", () => {
  const prod = allowedOrigins({ NODE_ENV: "production" });
  assert.deepEqual(prod, ["https://app.luvallplay.com", "capacitor://localhost", "https://localhost", "https://luvallplay.com", "https://www.luvallplay.com"]);
  assert.ok(!prod.includes("*"));
});

test("CORS: the public site (the delete-account page) is allowed, only its two hosts; a payment never returns to it", () => {
  const prod = allowedOrigins({ NODE_ENV: "production" });
  assert.deepEqual(prod.filter((o) => o.endsWith("luvallplay.com")), ["https://app.luvallplay.com", "https://luvallplay.com", "https://www.luvallplay.com"]);
  for (const origin of ["https://luvallplay.com", "https://www.luvallplay.com"]) {
    assert.equal(corsHeaders(req({ origin }))["Access-Control-Allow-Origin"], origin);
    assert.equal(appReturnOrigin(origin, { NODE_ENV: "production" }), null);
  }
  assert.equal(corsHeaders(req({ origin: "https://evil.luvallplay.com" }))["Access-Control-Allow-Origin"], undefined);
  assert.equal(corsHeaders(req({ origin: "https://luvallplay.com.evil.example" }))["Access-Control-Allow-Origin"], undefined);
});

test("CORS: APP_ORIGINS adds exact origins and ignores anything that isn't one", () => {
  const list = allowedOrigins({ NODE_ENV: "production", APP_ORIGINS: "https://luvallplay-app.vercel.app/, *, https://x.example/path, javascript:alert(1), http://ok.example" });
  assert.ok(list.includes("https://luvallplay-app.vercel.app"));
  assert.ok(list.includes("http://ok.example"));
  assert.ok(!list.includes("*"));
  assert.ok(!list.some((o) => o.includes("/path") || o.startsWith("javascript")));
});

test("CORS: local dev servers are allowed outside production only", () => {
  assert.ok(allowedOrigins({ NODE_ENV: "development" }).includes("http://localhost:5173"));
  assert.ok(!allowedOrigins({ NODE_ENV: "production" }).includes("http://localhost:5173"));
});

test("CORS headers: an allowed origin is echoed with credentials; any other gets none", () => {
  const ok = corsHeaders(req({ origin: "capacitor://localhost" }));
  assert.equal(ok["Access-Control-Allow-Origin"], "capacitor://localhost");
  assert.equal(ok["Access-Control-Allow-Credentials"], "true");
  assert.match(ok["Access-Control-Allow-Headers"], /Authorization/);
  assert.equal(ok.Vary, "Origin");
  for (const origin of ["https://evil.example", "https://app.luvallplay.com.evil.example", "null", "https://APP.luvallplay.com"]) {
    const no = corsHeaders(req({ origin }));
    assert.equal(no["Access-Control-Allow-Origin"], undefined, origin);
    assert.equal(no["Access-Control-Allow-Credentials"], undefined, origin);
  }
  assert.equal(corsHeaders(req({}))["Cache-Control"], "no-store");
});

test("session token: the bearer header first, then the web's cookie", () => {
  assert.deepEqual(sessionTokenFrom(req({ authorization: "Bearer abc123" })), { token: "abc123", via: "bearer" });
  assert.deepEqual(sessionTokenFrom(req({ authorization: "bearer   abc123  " })), { token: "abc123", via: "bearer" });
  assert.deepEqual(sessionTokenFrom(req({ cookie: "x=1; tw_player=cookie-token; y=2" })), { token: "cookie-token", via: "cookie" });
  assert.deepEqual(sessionTokenFrom(req({ authorization: "Bearer abc", cookie: "tw_player=cookie-token" })), { token: "abc", via: "bearer" });
  assert.equal(sessionTokenFrom(req({})), null);
  assert.equal(sessionTokenFrom(req({ authorization: "Basic abc" })), null);
});

test("session token: a personal access key (tw_…) is not a session", () => {
  assert.equal(sessionTokenFrom(req({ authorization: "Bearer tw_abcdef" })), null);
  // …and doesn't hide a real cookie session on the same request.
  assert.deepEqual(sessionTokenFrom(req({ authorization: "Bearer tw_abcdef", cookie: "tw_player=c" })), { token: "c", via: "cookie" });
});

test("session token: a broken cookie value is ignored, not an error", () => {
  assert.equal(sessionTokenFrom(req({ cookie: "tw_player=%E0%A4%A" })), null);
});

test("where Stripe sends people back: the store app's web view gets the app's public address; a browser's origin is unchanged; anything else goes to the website", () => {
  const prod = { NODE_ENV: "production" };
  assert.equal(PUBLIC_APP_ORIGIN, "https://app.luvallplay.com");
  // The store app's web view, and only its two origins.
  assert.equal(appReturnOrigin("https://localhost", prod), "https://app.luvallplay.com");
  assert.equal(appReturnOrigin("capacitor://localhost", prod), "https://app.luvallplay.com");
  // Browser callers: exactly as before.
  assert.equal(appReturnOrigin("https://app.luvallplay.com", prod), "https://app.luvallplay.com");
  assert.equal(appReturnOrigin("https://luvallplay-app.vercel.app", { ...prod, APP_ORIGINS: "https://luvallplay-app.vercel.app" }), "https://luvallplay-app.vercel.app");
  assert.equal(appReturnOrigin("http://localhost:5173", { NODE_ENV: "development" }), "http://localhost:5173");
  // Not allowed: null (the caller falls back to the website), never the origin and never the app's address.
  for (const origin of [null, "", "https://evil.example", "http://localhost", "https://localhost:8443", "https://localhost.evil.example", "capacitor://evil", "http://localhost:5173", "null"]) {
    assert.equal(appReturnOrigin(origin, prod), null, String(origin));
  }
});

test("the public site: bearer calls get CORS without credentials, and a cookie write from it is refused", () => {
  for (const origin of ["https://luvallplay.com", "https://www.luvallplay.com"]) {
    const h = corsHeaders(req({ origin }));
    assert.equal(h["Access-Control-Allow-Origin"], origin);
    assert.equal(h["Access-Control-Allow-Credentials"], undefined, "the site sends a bearer token, never cookies");
    assert.match(h["Access-Control-Allow-Headers"] ?? "", /Authorization/);
    // A no-preflight text/plain POST with a cookie attached is the case to refuse (the wrapper answers 403 bad_origin).
    const post = new Request("https://www.threewolvesbadminton.org/api/v1/app/account/language", { method: "POST", headers: { origin, "content-type": "text/plain", cookie: "tw_player=x" }, body: "{}" });
    assert.equal(cookieWriteAllowed(post), false, origin);
  }
  // The app's own origins are unchanged: credentials, and cookie writes allowed.
  const app = new Request("https://www.threewolvesbadminton.org/api/v1/app/account/language", { method: "POST", headers: { origin: "https://app.luvallplay.com" } });
  assert.equal(cookieWriteAllowed(app), true);
  assert.equal(corsHeaders(req({ origin: "https://app.luvallplay.com" }))["Access-Control-Allow-Credentials"], "true");
});

// U13: the body is size-capped before it is parsed.
test("body cap: 256 KB by default, more only for the few endpoints whose contract needs it", async () => {
  const { bodyLimitFor, DEFAULT_BODY_LIMIT } = await import("../lib/app-api.ts");
  assert.equal(DEFAULT_BODY_LIMIT, 256 * 1024);
  assert.equal(bodyLimitFor("account.update" as never), DEFAULT_BODY_LIMIT);
  // The profile picture is a data URL of up to 2.9 MB in the contract.
  assert.ok(bodyLimitFor("account.photo") >= 2_900_000);
  assert.ok(bodyLimitFor("vision.labels") > DEFAULT_BODY_LIMIT);
});

test("body cap: readBodyText answers the text, or null when the body is over the cap", async () => {
  const { readBodyText } = await import("../lib/app-api.ts");
  const post = (body: string, headers: Record<string, string> = {}) => new Request("https://club.example/x", { method: "POST", body, headers });
  assert.equal(await readBodyText(post('{"a":1}'), 100), '{"a":1}');
  assert.equal(await readBodyText(post("x".repeat(101)), 100), null);
  assert.equal(await readBodyText(post("x".repeat(100)), 100), "x".repeat(100));
  // An honest length header is refused before the body is read.
  assert.equal(await readBodyText(post("x", { "content-length": "999999" }), 100), null);
  // A body with no length is counted as it streams in.
  const enc = new TextEncoder();
  const chunks = new ReadableStream({
    start(c) {
      c.enqueue(enc.encode("x".repeat(60)));
      c.enqueue(enc.encode("x".repeat(60)));
      c.close();
    },
  });
  const streamed = new Request("https://club.example/x", { method: "POST", body: chunks, duplex: "half" } as RequestInit);
  assert.equal(await readBodyText(streamed, 100), null);
});

test("body cap: the route answers 413 payload_too_large, in the API's error shape, before zod sees the body", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../lib/app-api.ts", import.meta.url), "utf8");
  const read = src.indexOf("await readBodyText(request");
  assert.ok(read > 0, "handle reads the body through readBodyText");
  assert.match(src.slice(read, read + 400), /fail\(413, "payload_too_large"\)/);
  assert.ok(read < src.indexOf("endpoint.body.safeParse"));
  assert.ok(!/request\.text\(\)/.test(src), "no unbounded request.text()");
});
