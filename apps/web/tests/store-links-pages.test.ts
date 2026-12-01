// Unit U17 (8.3): the pages are wired to lib/store-links.ts and stay hidden
// while the store env is unset. (Next pages can't be rendered in this runner,
// so the wiring is checked in the source; the helper itself is in store-links.test.ts.)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { messages } from "@luvallplay/i18n";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

test("the home page shows 'Get the app' only when a store URL is set", () => {
  const page = read("../app/page.tsx");
  assert.ok(/stores\.any && <GetTheApp /.test(page));
  assert.ok(/appStoreUrl=\{stores\.appStore\}/.test(page));
  assert.ok(/playStoreUrl=\{stores\.playStore\}/.test(page));
  assert.ok(/if \(!appStoreUrl && !playStoreUrl\) return null/.test(read("../components/GetTheApp.tsx")));
});

test("the Smart App Banner is on /login and /profile, from the shared helper", () => {
  for (const f of ["../app/login/page.tsx", "../app/profile/layout.tsx"]) {
    const src = read(f);
    assert.ok(/other: smartAppBannerMeta\(\)/.test(src), f);
  }
  // No literal banner tag anywhere: the id is only ever read from NEXT_PUBLIC_APPLE_APP_ID.
  assert.ok(!/app-id=\d/.test(read("../app/login/page.tsx") + read("../app/profile/layout.tsx")));
});

test("the 'Get the app' words exist in English and Vietnamese", () => {
  for (const key of ["getapp_label", "getapp_title", "getapp_sub", "getapp_appstore", "getapp_play"] as const) {
    assert.ok(messages.site.en[key], `en ${key}`);
    assert.ok(messages.site.vi[key], `vi ${key}`);
  }
});

test("no store badge artwork is drawn in the repo: badges are the official files or a plain text button", () => {
  const css = read("../components/getTheApp.module.css") + read("../components/GetTheApp.tsx");
  assert.ok(!/<svg/i.test(css));
});
