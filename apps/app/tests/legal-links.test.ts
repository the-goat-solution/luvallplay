// The About group's and the sign-in footer's links: one table of addresses
// per language, all on luvallplay.com over https, so they open through
// openOutside() (the in-app browser in the store app).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LEGAL_URLS, legalUrls } from "../src/lib/legal.ts";
import { isOutsideLink, openOutside } from "../src/lib/native/open.ts";
import { app } from "../../../packages/i18n/src/app.ts";

test("every language has privacy, terms, support and delete-account on luvallplay.com", () => {
  for (const lang of ["en", "vi"] as const) {
    const u = LEGAL_URLS[lang];
    assert.equal(u.privacy, `https://luvallplay.com/${lang}/privacy`);
    assert.equal(u.terms, `https://luvallplay.com/${lang}/terms`);
    assert.equal(u.support, `https://luvallplay.com/${lang}/support`);
    assert.equal(u.deleteAccount, `https://luvallplay.com/${lang}/delete-account`);
    // The sign-in screen's link to the website's feature page (build sheet 3.4).
    assert.equal(u.whatYouCanDo, `https://luvallplay.com/${lang}/what-you-can-do`);
    for (const url of Object.values(u)) assert.ok(isOutsideLink(url), url);
  }
  assert.equal(legalUrls("vi"), LEGAL_URLS.vi);
});

test("a legal link opens in the in-app browser in the store app", () => {
  const opened: string[] = [];
  const native = { open: async ({ url }: { url: string }) => void opened.push(url), close: async () => {} };
  openOutside(LEGAL_URLS.en.privacy, native, () => assert.fail("navigated"));
  assert.deepEqual(opened, ["https://luvallplay.com/en/privacy"]);
});

test("the new words exist in both languages and the screens use them", () => {
  const keys = ["about_title", "about_privacy", "about_terms", "about_rules", "about_support", "about_delete", "about_delete_hint", "about_version", "signin_terms", "signin_what_you_can_do"] as const;
  for (const k of keys) {
    assert.ok(app.en[k], `en ${k}`);
    assert.ok(app.vi[k], `vi ${k}`);
  }
  for (const lang of ["en", "vi"] as const) assert.match(app[lang].signin_terms, /\{terms\}.*\{privacy\}|\{privacy\}.*\{terms\}/);
  const settings = readFileSync(new URL("../src/screens/Settings.tsx", import.meta.url), "utf8");
  const signIn = readFileSync(new URL("../src/screens/SignIn.tsx", import.meta.url), "utf8");
  assert.match(settings, /legalUrls\(/);
  assert.match(settings, /<OutsideLink href=\{urls\.deleteAccount\}/);
  assert.match(readFileSync(new URL("../src/components/OutsideLink.tsx", import.meta.url), "utf8"), /openOutside\(/);
  assert.match(signIn, /legalUrls\(/);
  assert.match(signIn, /<OutsideLink href=\{urls\.whatYouCanDo\}/);
});
