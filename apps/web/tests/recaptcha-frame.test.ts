// The store app's text-message check page (GET /app-check/recaptcha,
// lib/recaptcha-frame.ts): Firebase refuses a reCAPTCHA solved on the iPhone
// app's capacitor://localhost, so the app solves it in this https page, in a frame.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { recaptchaFrameAncestors, recaptchaFrameHeaders, recaptchaFramePage } from "../lib/recaptcha-frame.ts";

const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");
const PROD = { NODE_ENV: "production" };

test("only the app's own origins may embed it: the iPhone and Android app, the app on the web, and APP_ORIGINS", () => {
  assert.deepEqual(recaptchaFrameAncestors(PROD), ["https://app.luvallplay.com", "capacitor://localhost", "https://localhost"]);
  assert.deepEqual(recaptchaFrameAncestors({ ...PROD, APP_ORIGINS: "https://app-test.luvallplay.com" }).at(-1), "https://app-test.luvallplay.com");
  assert.ok(!recaptchaFrameAncestors(PROD).includes("https://www.luvallplay.com"), "not the public site");
});

test("its headers: framed by those origins only, loads Google's check and nothing else, never cached", () => {
  const h = recaptchaFrameHeaders(PROD);
  assert.match(h["Content-Security-Policy"], /frame-ancestors https:\/\/app\.luvallplay\.com capacitor:\/\/localhost https:\/\/localhost(;|$)/);
  assert.match(h["Content-Security-Policy"], /default-src 'none'/);
  assert.match(h["Content-Security-Policy"], /script-src 'unsafe-inline' https:\/\/www\.google\.com\/recaptcha\/ https:\/\/www\.gstatic\.com\/recaptcha\//);
  assert.equal(h["Cache-Control"], "no-store");
  assert.equal(h["Referrer-Policy"], "no-referrer");
  assert.equal(h["X-Frame-Options"], undefined, "frame-ancestors decides");
});

test("the page: the site key and allowed origins as data, answers only those origins' 'start' from its parent", () => {
  const html = recaptchaFramePage("site-key-1", PROD);
  assert.match(html, /"siteKey":"site-key-1"/);
  assert.match(html, /"origins":\["https:\/\/app\.luvallplay\.com","capacitor:\/\/localhost","https:\/\/localhost"\]/);
  assert.match(html, /event\.source !== window\.parent \|\| config\.origins\.indexOf\(event\.origin\) === -1/);
  assert.match(html, /pending\.source\.postMessage\(Object\.assign\(\{ id: pending\.id \}, msg\), pending\.origin\)/, "the token goes to the asking origin only");
  assert.match(html, /recaptcha\/api\.js\?onload=__lpLoaded&render=explicit/);
  // No key: the page still answers, with an error, and loads nothing.
  const off = recaptchaFramePage(null, PROD);
  assert.match(off, /"siteKey":null/);
  // A value can't close the script.
  assert.doesNotMatch(recaptchaFramePage("</script><b>", PROD), /<\/script><b>/);
});

test("the site's 'no framing' rule covers every page but this one, and nothing else is exempt", () => {
  const config = read("../next.config.ts");
  assert.match(config, /source: "\/\(\(\?!app-check\/recaptcha\)\.\*\)",\n\s+headers: \[\n\s+\{ key: "X-Frame-Options", value: "DENY" \}/);
  assert.equal(config.match(/\?!/g)?.length, 1);
  assert.match(read("../app/app-check/recaptcha/route.ts"), /new Response\(recaptchaFramePage\(siteKey\), \{ headers: recaptchaFrameHeaders\(\) \}\)/);
});
