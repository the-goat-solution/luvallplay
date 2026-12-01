// Unit U17 (8.3): the club site's store links. Everything is hidden until the
// owner sets NEXT_PUBLIC_APP_STORE_URL / NEXT_PUBLIC_PLAY_STORE_URL /
// NEXT_PUBLIC_APPLE_APP_ID (the app is not in the stores yet).
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  storeLinks,
  appleAppId,
  smartAppBannerMeta,
  emailStoreLinksHtml,
  emailStoreLinksText,
  STORE_BADGES,
} from "../lib/store-links.ts";

const KEYS = ["NEXT_PUBLIC_APP_STORE_URL", "NEXT_PUBLIC_PLAY_STORE_URL", "NEXT_PUBLIC_APPLE_APP_ID"] as const;
const saved: Record<string, string | undefined> = {};
beforeEach(() => {
  for (const k of KEYS) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
});
afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

const APPLE = "https://apps.apple.com/nz/app/luvallplay/id1234567890";
const PLAY = "https://play.google.com/store/apps/details?id=com.luvallplay.app";

test("with nothing set, every store surface is empty", () => {
  assert.deepEqual(storeLinks(), { appStore: null, playStore: null, any: false });
  assert.equal(appleAppId(), null);
  assert.equal(smartAppBannerMeta(), undefined);
  assert.equal(emailStoreLinksHtml(), "");
  assert.equal(emailStoreLinksText(), "");
});

test("blank, non-https and wrong-host values count as not set", () => {
  process.env.NEXT_PUBLIC_APP_STORE_URL = "   ";
  process.env.NEXT_PUBLIC_PLAY_STORE_URL = "http://play.google.com/store/apps/details?id=com.luvallplay.app";
  assert.equal(storeLinks().any, false);
  process.env.NEXT_PUBLIC_APP_STORE_URL = "https://evil.example/app";
  process.env.NEXT_PUBLIC_PLAY_STORE_URL = "javascript:alert(1)";
  assert.equal(storeLinks().any, false);
  process.env.NEXT_PUBLIC_APPLE_APP_ID = "id12345";
  assert.equal(appleAppId(), null);
});

test("each store link shows on its own", () => {
  process.env.NEXT_PUBLIC_PLAY_STORE_URL = PLAY;
  assert.deepEqual(storeLinks(), { appStore: null, playStore: PLAY, any: true });
  delete process.env.NEXT_PUBLIC_PLAY_STORE_URL;
  process.env.NEXT_PUBLIC_APP_STORE_URL = APPLE;
  assert.deepEqual(storeLinks(), { appStore: APPLE, playStore: null, any: true });
});

test("the Smart App Banner needs the Apple app id, and only that", () => {
  process.env.NEXT_PUBLIC_APP_STORE_URL = APPLE;
  assert.equal(smartAppBannerMeta(), undefined);
  process.env.NEXT_PUBLIC_APPLE_APP_ID = " 1234567890 ";
  assert.deepEqual(smartAppBannerMeta(), { "apple-itunes-app": "app-id=1234567890" });
});

test("the email footer carries the links that are set, escaped, in HTML and text", () => {
  process.env.NEXT_PUBLIC_APP_STORE_URL = APPLE;
  process.env.NEXT_PUBLIC_PLAY_STORE_URL = PLAY;
  const html = emailStoreLinksHtml();
  assert.ok(html.includes(`href="${APPLE}"`));
  assert.ok(html.includes(`href="${PLAY.replace("&", "&amp;")}"`));
  assert.ok(html.includes("App Store") && html.includes("Google Play"));
  const text = emailStoreLinksText();
  assert.ok(text.includes(APPLE) && text.includes(PLAY));
  delete process.env.NEXT_PUBLIC_APP_STORE_URL;
  assert.ok(!emailStoreLinksHtml().includes("App Store"));
});

test("a badge file named in STORE_BADGES exists in public/ (the official artwork is an owner download)", () => {
  for (const store of Object.values(STORE_BADGES)) {
    for (const path of Object.values(store ?? {})) {
      assert.ok(existsSync(join(new URL("..", import.meta.url).pathname, "public", path)), `${path} is missing`);
    }
  }
});

test("the email layouts all use the shared store-links partial", () => {
  for (const f of ["email-layout.ts", "welcome-email-template.ts", "wolf-vision-email.ts"]) {
    const src = readFileSync(new URL(`../lib/${f}`, import.meta.url), "utf8");
    assert.ok(/emailStoreLinks(Html|Text)/.test(src), `${f} should call the partial`);
  }
});
