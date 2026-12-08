// The public delete-account flow (Google Play requires one on the web): email,
// the 6-digit code, then a typed confirmation. It talks to the players' app API
// (apps/web, packages/api) and must delete only the person who proved the code.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ROUTES, API_PREFIX } from "../../../packages/api/src/routes.gen.ts";
import { appApiBase, canSendCode, confirmWordMatches, confirmWordFor, createDeleteFlow, deleteMode } from "../lib/delete-account.ts";
import { messages } from "../lib/messages.ts";
import { app } from "../../../packages/i18n/src/app.ts";

type Call = { url: string; method?: string; headers: Record<string, string>; body: unknown; credentials?: string };

function fake(answers: Record<string, { status: number; body: unknown } | "offline">) {
  const calls: Call[] = [];
  const fetchFn = (async (url: string, init: RequestInit) => {
    calls.push({ url, method: init.method, headers: init.headers as Record<string, string>, body: init.body ? JSON.parse(String(init.body)) : undefined, credentials: init.credentials });
    const path = url.slice(url.indexOf(API_PREFIX) + API_PREFIX.length);
    const a = answers[path];
    if (!a || a === "offline") throw new TypeError("network");
    return new Response(JSON.stringify(a.body), { status: a.status, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
  return { calls, fetchFn };
}

const BASE = "https://api.example.test";
const route = (id: keyof typeof ROUTES) => ROUTES[id].path;

test("the API base defaults to production and can be set; no trailing slash", () => {
  assert.equal(appApiBase({}), "https://www.threewolvesbadminton.org");
  assert.equal(appApiBase({ NEXT_PUBLIC_APP_API_BASE: "https://x.example/" }), "https://x.example");
  assert.equal(appApiBase({ NEXT_PUBLIC_APP_API_BASE: "  " }), "https://www.threewolvesbadminton.org");
});

test("the typed confirmation is the person's own word, in their language", () => {
  assert.equal(confirmWordFor("en"), "DELETE");
  assert.equal(confirmWordFor("vi"), "XOÁ");
  assert.ok(confirmWordMatches("en", " delete "));
  assert.ok(!confirmWordMatches("en", "XOÁ"));
  for (const typed of ["XOÁ", "xoá", "xóa", " Xóa ", "xoa", "XOA"]) assert.ok(confirmWordMatches("vi", typed), typed);
  assert.ok(!confirmWordMatches("vi", "DELETE"), "not the English word");
  assert.ok(!confirmWordMatches("vi", ""));
  assert.ok(!confirmWordMatches("en", "DELET"));
});

test("the whole flow: code asked for, proved, then one delete with that person's token", async () => {
  const { calls, fetchFn } = fake({
    [route("auth.emailStart")]: { status: 200, body: { ok: true } },
    [route("auth.emailVerify")]: { status: 200, body: { ok: true, token: "tok-for-ann", needsDetails: false, phoneTaken: false } },
    [route("account.delete")]: { status: 200, body: { ok: true } },
  });
  const flow = createDeleteFlow(BASE, fetchFn);
  assert.deepEqual(await flow.requestCode({ email: " ann@example.test ", lang: "vi", turnstileToken: "cf-1" }), { ok: true });
  assert.deepEqual(await flow.verifyCode("123456"), { ok: true });
  assert.deepEqual(await flow.deleteAccount(), { ok: true });

  assert.equal(calls.length, 3);
  assert.equal(calls[0]!.url, `${BASE}${API_PREFIX}/auth/email/start`);
  assert.deepEqual(calls[0]!.body, { email: "ann@example.test", lang: "vi", turnstileToken: "cf-1" });
  assert.equal(calls[1]!.url, `${BASE}${API_PREFIX}/auth/email/verify`);
  assert.deepEqual(calls[1]!.body, { email: "ann@example.test", code: "123456" }, "verified for the same email the code was sent to");
  assert.equal(calls[2]!.url, `${BASE}${API_PREFIX}/account/delete`);
  assert.equal(calls[2]!.headers.Authorization, "Bearer tok-for-ann");
  assert.deepEqual(calls[2]!.body, { confirm: "DELETE" }, "the API's literal, whatever language the person typed");
  for (const c of calls) {
    assert.equal(c.method, "POST");
    assert.equal(c.credentials, "omit", "no cookies, ever");
  }
  assert.equal(calls[0]!.headers.Authorization, undefined);
  assert.equal(calls[1]!.headers.Authorization, undefined);
});

test("nobody is deleted without proving the code: delete before verify, or after a refused code, makes no call", async () => {
  const { calls, fetchFn } = fake({
    [route("auth.emailStart")]: { status: 200, body: { ok: true } },
    [route("auth.emailVerify")]: { status: 400, body: { error: "invalid" } },
    [route("account.delete")]: { status: 200, body: { ok: true } },
  });
  const flow = createDeleteFlow(BASE, fetchFn);
  assert.deepEqual(await flow.deleteAccount(), { ok: false, code: "not_verified" });
  await flow.requestCode({ email: "ann@example.test", lang: "en", turnstileToken: null });
  assert.deepEqual(await flow.deleteAccount(), { ok: false, code: "not_verified" });
  assert.deepEqual(await flow.verifyCode("000000"), { ok: false, code: "invalid" });
  assert.deepEqual(await flow.deleteAccount(), { ok: false, code: "not_verified" });
  assert.ok(!calls.some((c) => c.url.endsWith("/account/delete")));
});

test("a code can only be proved for the email it was sent to; asking for a new code for another email drops the proof", async () => {
  const { calls, fetchFn } = fake({
    [route("auth.emailStart")]: { status: 200, body: { ok: true } },
    [route("auth.emailVerify")]: { status: 200, body: { ok: true, token: "tok-for-ann" } },
    [route("account.delete")]: { status: 200, body: { ok: true } },
  });
  const flow = createDeleteFlow(BASE, fetchFn);
  await flow.requestCode({ email: "ann@example.test", lang: "en", turnstileToken: null });
  await flow.verifyCode("123456");
  await flow.requestCode({ email: "bob@example.test", lang: "en", turnstileToken: null });
  assert.deepEqual(await flow.deleteAccount(), { ok: false, code: "not_verified" }, "ann's token is gone once bob's code is asked for");
  assert.ok(!calls.some((c) => c.url.endsWith("/account/delete")));
  assert.deepEqual(await flow.verifyCode("123456"), { ok: true });
  await flow.deleteAccount();
  assert.deepEqual(calls.at(-2)!.body, { email: "bob@example.test", code: "123456" });
});

test("a refused code request leaves nothing to verify", async () => {
  const { fetchFn } = fake({ [route("auth.emailStart")]: { status: 403, body: { error: "captcha" } } });
  const flow = createDeleteFlow(BASE, fetchFn);
  assert.deepEqual(await flow.requestCode({ email: "ann@example.test", lang: "en", turnstileToken: null }), { ok: false, code: "captcha" });
  assert.deepEqual(await flow.verifyCode("123456"), { ok: false, code: "not_verified" });
});

test("the token is used once: after a deletion there is nothing left to delete with", async () => {
  const { calls, fetchFn } = fake({
    [route("auth.emailStart")]: { status: 200, body: { ok: true } },
    [route("auth.emailVerify")]: { status: 200, body: { ok: true, token: "t" } },
    [route("account.delete")]: { status: 200, body: { ok: true } },
  });
  const flow = createDeleteFlow(BASE, fetchFn);
  await flow.requestCode({ email: "ann@example.test", lang: "en", turnstileToken: null });
  await flow.verifyCode("123456");
  await flow.deleteAccount();
  assert.deepEqual(await flow.deleteAccount(), { ok: false, code: "not_verified" });
  assert.equal(calls.filter((c) => c.url.endsWith("/account/delete")).length, 1);
});

test("errors come back as stable codes: the last owner, too many tries, offline", async () => {
  const a = fake({
    [route("auth.emailStart")]: { status: 429, body: { error: "too_many" } },
  });
  assert.deepEqual(await createDeleteFlow(BASE, a.fetchFn).requestCode({ email: "a@example.test", lang: "en", turnstileToken: null }), { ok: false, code: "too_many" });

  const b = fake({
    [route("auth.emailStart")]: { status: 200, body: { ok: true } },
    [route("auth.emailVerify")]: { status: 200, body: { ok: true, token: "t" } },
    [route("account.delete")]: { status: 409, body: { error: "last_owner" } },
  });
  const flow = createDeleteFlow(BASE, b.fetchFn);
  await flow.requestCode({ email: "a@example.test", lang: "en", turnstileToken: null });
  await flow.verifyCode("123456");
  assert.deepEqual(await flow.deleteAccount(), { ok: false, code: "last_owner" });
  assert.deepEqual(await flow.deleteAccount(), { ok: false, code: "last_owner" }, "still proved: they can try again once they have handed the club over");

  const c = fake({ [route("auth.emailStart")]: "offline" });
  assert.deepEqual(await createDeleteFlow(BASE, c.fetchFn).requestCode({ email: "a@example.test", lang: "en", turnstileToken: null }), { ok: false, code: "offline" });
});

test("the session token is never written anywhere: no storage, no cookie, in the flow or its form", () => {
  for (const file of ["../lib/delete-account.ts", "../components/DeleteAccountForm.tsx"]) {
    const src = readFileSync(new URL(file, import.meta.url), "utf8").replace(/\/\/.*$/gm, "");
    assert.doesNotMatch(src, /localStorage|sessionStorage|document\.cookie|indexedDB/, file);
  }
});

test("the bot check uses its own key, the API widget's; in production without it the page offers the app and email instead of a form that can only fail", () => {
  const KEY = "NEXT_PUBLIC_APP_TURNSTILE_SITE_KEY";
  assert.deepEqual(deleteMode({ NODE_ENV: "production", [KEY]: "0x4AAA" }), { mode: "form", siteKey: "0x4AAA" });
  assert.deepEqual(deleteMode({ NODE_ENV: "production" }), { mode: "fallback" });
  assert.deepEqual(deleteMode({ NODE_ENV: "production", [KEY]: "  " }), { mode: "fallback" });
  // The site's own forms' key is not the API's: it is never used here.
  assert.deepEqual(deleteMode({ NODE_ENV: "production", NEXT_PUBLIC_TURNSTILE_SITE_KEY: "site-forms" }), { mode: "fallback" });
  // Development and tests: a form without a check, as the API has none there.
  assert.deepEqual(deleteMode({ NODE_ENV: "development" }), { mode: "form", siteKey: undefined });
});

test("'Send me a code' waits for the email, and for a check token when a key is set", () => {
  assert.equal(canSendCode({ email: "", siteKey: undefined, token: "" }), false);
  assert.equal(canSendCode({ email: "a@example.test", siteKey: undefined, token: "" }), true);
  assert.equal(canSendCode({ email: "a@example.test", siteKey: "k", token: "" }), false);
  assert.equal(canSendCode({ email: "a@example.test", siteKey: "k", token: "t" }), true);
  assert.equal(canSendCode({ email: "  ", siteKey: "k", token: "t" }), false);
});

test("the form and page use those, and a blocked check script is handled", () => {
  const form = readFileSync(new URL("../components/DeleteAccountForm.tsx", import.meta.url), "utf8");
  assert.match(form, /canSendCode\(/);
  assert.match(form, /addEventListener\("error"/);
  assert.doesNotMatch(form, /NEXT_PUBLIC_TURNSTILE_SITE_KEY/);
  assert.match(readFileSync(new URL("../app/[lang]/delete-account/page.tsx", import.meta.url), "utf8"), /deleteMode\(/);
});

test("the in-app path names the app's own labels, in both languages", () => {
  const path = (lang: "en" | "vi") => messages[lang].del.inAppSteps.join(" ");
  for (const lang of ["en", "vi"] as const) {
    for (const key of ["nav_profile", "profile_settings", "acc_data", "acc_delete"] as const) assert.ok(path(lang).includes(app[lang][key]), `${lang} ${key}: ${app[lang][key]}`);
  }
});

test("a rate-limited answer reads as 'too many'", async () => {
  const { fetchFn } = fake({ [route("auth.emailStart")]: { status: 429, body: { error: "rate_limited" } } });
  assert.deepEqual(await createDeleteFlow(BASE, fetchFn).requestCode({ email: "a@example.test", lang: "en", turnstileToken: null }), { ok: false, code: "too_many" });
});
