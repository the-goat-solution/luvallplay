// Chinese (Simplified) in the website's plumbing: the English fallback, and the SEO safety rules
// (docs/i18n/zh-chinese.md, "Website (Z4a)"): a /zh page that is not complete in Chinese is noindex,
// is not offered as an hreflang alternate and is not in the sitemap. Nothing here picks Chinese for a visitor.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pickLang, proxy } from "../proxy.ts";
import { NextRequest } from "next/server";
import { seedContent } from "../lib/content.ts";
import { alternateLangs, pageMeta, robotsFor } from "../lib/meta.ts";
import { messages, overlay, zhMessages } from "../lib/messages.ts";
import { sitemapEntries } from "../lib/sitemap.ts";
import { FIXED_PATHS, STATIC_PATHS, originFor } from "../lib/site.ts";
import { GUIDES, guideText } from "../lib/seo-guides.ts";
import { htmlLang, isLang, LANGS, pick, type Content, type L, type LBlocks } from "../lib/types.ts";
import { forEachLocalised, pageSpec, pageTally, zhComplete } from "../lib/zh.ts";
import { ZH_LEGAL_APPROVED, ZH_SITE_REQUIRED } from "../lib/zh-flags.ts";

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

/** A copy of the content in which every L / LBlocks of `node` has a Chinese version (a copy of its English). */
function withZh<T>(node: T): T {
  const copy = clone(node);
  forEachLocalised(copy, "", (l) => {
    (l as { zh?: unknown }).zh = clone(l.en);
  });
  return copy;
}

/**
 * The seed with every Chinese string removed: "nothing is translated yet", whatever the content
 * has gained since (Z4b). The SEO tests use it so they keep testing the rules, not the progress.
 */
function untranslated(): Content {
  const copy = clone(seedContent());
  forEachLocalised(copy, "", (l) => {
    delete (l as { zh?: unknown }).zh;
  });
  return copy;
}

/** Fills the Chinese of every message section the page reads (the words themselves are not what is tested here). */
function fillMessages(content: Content, path: string): () => void {
  const spec = pageSpec(content, path)!;
  const saved = clone(zhMessages) as Record<string, unknown>;
  const target = zhMessages as unknown as Record<string, unknown>;
  for (const s of spec.sections) {
    const keys = s.split(".");
    let from: unknown = messages.en;
    let to: Record<string, unknown> = target;
    keys.forEach((k, i) => {
      from = (from as Record<string, unknown>)[k];
      if (i === keys.length - 1) to[k] = clone(from);
      else to = (to[k] ??= {}) as Record<string, unknown>;
    });
  }
  return () => {
    for (const k of Object.keys(target)) delete target[k];
    Object.assign(target, saved);
  };
}

/** Content in which one ordinary page (About) has everything in Chinese: its document, the club band, the ticker and the shell's words. */
function aboutComplete(): { content: Content; restore: () => void } {
  const content = untranslated();
  content.home = { ...content.home, ticker: withZh(content.home.ticker), clubs: withZh(content.home.clubs) };
  content.pages = { ...content.pages, about: withZh(content.pages.about) };
  return { content, restore: fillMessages(content, "/about") };
}

const production = (on: boolean) => {
  if (on) process.env.VERCEL_ENV = "production";
  else delete process.env.VERCEL_ENV;
};

test("Chinese is a site language, written zh-Hans in HTML and hreflang", () => {
  assert.deepEqual([...LANGS], ["en", "vi", "zh"]);
  assert.ok(isLang("zh") && isLang("vi") && isLang("en") && !isLang("zh-Hans") && !isLang("fr"));
  assert.equal(htmlLang("zh"), "zh-Hans");
  assert.equal(htmlLang("vi"), "vi");
  assert.equal(originFor("zh", { SITE_ORIGIN: "https://example.test", SITE_VI_ORIGIN: "https://vi.example.test" }), "https://example.test");
});

test("pick: Chinese falls back to English, one string at a time, and never to Vietnamese", () => {
  const l: L = { en: "Hello", vi: "Xin chào" };
  assert.equal(pick(l, "zh"), "Hello");
  assert.equal(pick({ ...l, zh: "" }, "zh"), "Hello");
  assert.equal(pick({ ...l, zh: "  " }, "zh"), "Hello");
  assert.equal(pick({ ...l, zh: "你好" }, "zh"), "你好");
  assert.equal(pick({ ...l, zh: "你好" }, "en"), "Hello");
  assert.equal(pick({ ...l, zh: "你好" }, "vi"), "Xin chào");
  const blocks = (text: string) => [{ _type: "block", _key: "a", style: "normal", children: [{ _type: "span", _key: "s", text, marks: [] }], markDefs: [] }] as LBlocks["en"];
  const doc: LBlocks = { en: blocks("en"), vi: blocks("vi") };
  assert.equal(pick(doc, "zh")[0].children[0].text, "en");
  assert.equal(pick({ ...doc, zh: [] }, "zh")[0].children[0].text, "en");
  assert.equal(pick({ ...doc, zh: blocks("zh") }, "zh")[0].children[0].text, "zh");
});

test("interface words: a missing Chinese key reads English, functions too; a Chinese key wins", () => {
  const en = messages.en;
  const zh = messages.zh;
  assert.equal(zh.nav.findClub, "找俱乐部");
  assert.equal(zh.notFound.title, "出界！");
  assert.equal(zh.finder.results(2), en.finder.results(2), "a function without Chinese is the English one");
  assert.equal(zh.finder.all, en.finder.all, "a section without Chinese is English");
  assert.deepEqual(zh.trust.items, en.trust.items);
  assert.equal(zh.theme.light, "浅色");
  // The merge itself: strings, nested objects, lists of the same length, and a function.
  const base = { a: "A", b: { c: "C", d: "D" }, list: ["x", "y"], f: (n: number) => `n${n}` };
  const merged = overlay(base, { a: "甲", b: { c: "丙" }, list: ["一", ""], f: (n: number) => `第${n}` });
  assert.equal(merged.a, "甲");
  assert.deepEqual(merged.b, { c: "丙", d: "D" });
  assert.deepEqual(merged.list, ["一", "y"]);
  assert.equal(merged.f(2), "第2");
  assert.deepEqual(overlay(base, { list: ["only one"] }).list, ["x", "y"], "a list of another length is ignored");
  assert.equal(overlay(base, undefined).a, "A");
});

test("the slice: nav, footer, switcher words, the home hero and the 404 are in Chinese", () => {
  const c = seedContent();
  assert.equal(pick(c.home.hero.title, "zh") + pick(c.home.hero.titleAccent, "zh"), "少点杂事，多点打球。");
  assert.ok(pick(c.home.hero.primaryCta, "zh") !== pick(c.home.hero.primaryCta, "en"));
  for (const p of c.home.hero.photos) assert.ok(p.fallbackAlt.zh);
  assert.ok(messages.zh.footer.rights !== messages.en.footer.rights);
  assert.ok(messages.zh.notFound.body !== messages.en.notFound.body);
});

// --- SEO safety -------------------------------------------------------------------

test("while nothing is translated, no page is complete in Chinese", () => {
  const c = untranslated();
  const paths = [...STATIC_PATHS, ...FIXED_PATHS, ...c.help.map((h) => `/help/${h.slug}`)];
  for (const p of paths) assert.equal(zhComplete(c, p), false, p);
  assert.equal(zhComplete(c, "/no-such-page"), false);
  assert.equal(zhComplete(c, "/zh"), false);
  // Every page of the site has a spec (a path the spec does not know would never be complete).
  for (const p of paths) assert.ok(pageSpec(c, p), `no zh page spec for ${JSON.stringify(p)}`);
  const home = pageTally(c, "")!;
  assert.ok(home.zh < home.total, "the documents without Chinese are missing");
  const real = pageTally(seedContent(), "")!;
  assert.ok(real.zh > 0 && real.zh <= real.total, "the hero's Chinese is counted");
});

test("zhComplete: a page is complete when everything it renders has Chinese", () => {
  const { content, restore } = aboutComplete();
  try {
    assert.equal(zhComplete(content, "/about"), true);
    assert.equal(zhComplete(content, "/about/"), true, "a trailing slash is the same page");
    assert.equal(zhComplete(content, "/security"), false, "another page is not made complete by it");
    assert.equal(zhComplete(content, ""), false);
    // One English string left on the page is enough to keep it incomplete.
    const one = clone(content);
    delete (one.pages.about.title as L).zh;
    assert.equal(zhComplete(one, "/about"), false);
    // An empty Chinese string counts as missing.
    const empty = clone(content);
    (empty.pages.about.lead as L).zh = "  ";
    assert.equal(zhComplete(empty, "/about"), false);
    // The ticker is part of every page.
    const ticker = clone(content);
    delete (ticker.home.ticker.label as L).zh;
    assert.equal(zhComplete(ticker, "/about"), false);
  } finally {
    restore();
  }
});

test("legal pages are never complete in Chinese until a reviewer approves (ZH_LEGAL_APPROVED)", () => {
  assert.equal(ZH_LEGAL_APPROVED, false);
  const c = clone(seedContent());
  c.legal = withZh(c.legal);
  const restoreA = fillMessages(c, "/privacy");
  const restoreB = fillMessages(c, "/delete-account");
  try {
    for (const p of ["/privacy", "/terms", "/safety/child-safety", "/delete-account"]) {
      const t = pageTally(c, p)!;
      assert.ok(t.missing.some((m) => /ZH_LEGAL_APPROVED/.test(m)), `${p} is blocked`);
      assert.equal(zhComplete(c, p), false, p);
    }
  } finally {
    restoreB();
    restoreA();
  }
});

test("metadata: an incomplete Chinese page is noindex,follow; English and Vietnamese are indexed; indexing off is noindex everywhere", () => {
  const c = untranslated();
  production(true);
  try {
    assert.equal(c.settings.searchIndexing, true);
    assert.deepEqual(robotsFor("zh", "/pricing", c), { index: false, follow: true });
    assert.deepEqual(robotsFor("en", "/pricing", c), { index: true, follow: true });
    assert.deepEqual(robotsFor("vi", "/pricing", c), { index: true, follow: true });
    const zhMeta = pageMeta("zh", "/pricing", "t", "d", c);
    assert.deepEqual(zhMeta.robots, { index: false, follow: true });
    // Searching is switched off (before go-live): noindex,nofollow for every language, complete or not.
    const off = clone(c);
    off.settings.searchIndexing = false;
    for (const l of LANGS) assert.deepEqual(robotsFor(l, "/pricing", off), { index: false, follow: false }, l);
  } finally {
    production(false);
  }
  // Not the production deployment: nothing is indexed.
  for (const l of LANGS) assert.deepEqual(robotsFor(l, "/pricing", c), { index: false, follow: false }, `${l} off production`);
});

test("metadata: a complete Chinese page is indexed like the others", () => {
  const { content, restore } = aboutComplete();
  production(true);
  try {
    assert.deepEqual(robotsFor("zh", "/about", content), { index: true, follow: true });
    assert.deepEqual(robotsFor("zh", "/security", content), { index: false, follow: true });
  } finally {
    production(false);
    restore();
  }
});

test("hreflang: zh-Hans is offered only for a complete page; x-default stays English; the page canonicalises to itself", () => {
  const c = untranslated();
  const keys = (m: ReturnType<typeof pageMeta>) => Object.keys((m.alternates?.languages ?? {}) as object).sort();
  for (const l of LANGS) {
    const m = pageMeta(l, "/pricing", "t", "d", c);
    assert.deepEqual(keys(m), ["en", "vi", "x-default"], `incomplete page seen in ${l}`);
    assert.match(String(m.alternates?.canonical), new RegExp(`/${l}/pricing$`));
    assert.match(String((m.alternates?.languages as Record<string, string>)["x-default"]), /\/en\/pricing$/);
  }
  assert.deepEqual(alternateLangs(c, "/pricing"), ["en", "vi"]);

  const { content, restore } = aboutComplete();
  try {
    assert.deepEqual(alternateLangs(content, "/about"), ["en", "vi", "zh"]);
    for (const l of LANGS) {
      const m = pageMeta(l, "/about", "t", "d", content);
      assert.deepEqual(keys(m), ["en", "vi", "x-default", "zh-Hans"], l);
      const langs = m.alternates?.languages as Record<string, string>;
      assert.match(langs["zh-Hans"], /\/zh\/about$/);
      assert.match(langs["x-default"], /\/en\/about$/);
      assert.equal((m.openGraph as { locale: string }).locale, { en: "en_NZ", vi: "vi_VN", zh: "zh_CN" }[l]);
    }
    assert.deepEqual(keys(pageMeta("en", "/security", "t", "d", content)), ["en", "vi", "x-default"], "another page stays English and Vietnamese");
  } finally {
    restore();
  }
});

test("sitemap: Chinese URLs only for complete pages, and only those pages name zh-Hans", () => {
  const c = untranslated();
  const none = sitemapEntries(c);
  assert.ok(none.length > 0);
  assert.equal(none.filter((e) => /\/zh(\/|$)/.test(e.url)).length, 0, "no Chinese URL while nothing is complete");
  for (const e of none) assert.deepEqual(Object.keys(e.alternates?.languages ?? {}).sort(), ["en", "vi"]);
  assert.ok(none.some((e) => e.url.endsWith("/en/pricing")) && none.some((e) => e.url.endsWith("/vi/pricing")));
  assert.equal(none.length, 2 * ([...STATIC_PATHS, ...FIXED_PATHS].length + c.help.length), "English and Vietnamese entries, as before");

  const { content, restore } = aboutComplete();
  try {
    const some = sitemapEntries(content);
    const zhUrls = some.filter((e) => /\/zh(\/|$)/.test(e.url)).map((e) => e.url);
    assert.equal(zhUrls.length, 1);
    assert.match(zhUrls[0], /\/zh\/about$/);
    for (const e of some) {
      const hasZh = "zh-Hans" in (e.alternates?.languages ?? {});
      assert.equal(hasZh, e.url.endsWith("/about"), e.url);
    }
  } finally {
    restore();
  }
});

// --- Never chosen for a visitor ----------------------------------------------------

test("Chinese is never picked for a visitor by their browser or domain; only a saved choice leads there", () => {
  assert.equal(pickLang(undefined, "luvallplay.com", "zh-CN,zh;q=0.9,en;q=0.5"), "en");
  assert.equal(pickLang(undefined, "luvallplay.com", "zh-Hans-CN,zh;q=0.9"), "en");
  assert.equal(pickLang(undefined, "luvallplay.com", "zh-CN,zh;q=0.9,vi;q=0.5"), "vi");
  assert.equal(pickLang(undefined, "luvallplay.vn", "zh-CN"), "vi");
  assert.equal(pickLang("zh", "luvallplay.com", "en-NZ"), "zh", "the switcher's own saved choice");
  assert.equal(pickLang("zh-Hans", "luvallplay.com", "en-NZ"), "en", "anything but our own codes is ignored");
});

test("the proxy: /zh paths pass through and save the choice; a bare path redirects by cookie or English/Vietnamese only", () => {
  const req = (path: string, headers: Record<string, string> = {}) => new NextRequest(`http://localhost:3100${path}`, { headers });
  const pass = proxy(req("/zh/pricing"));
  assert.equal(pass.status, 200);
  assert.match(pass.headers.get("set-cookie") ?? "", /lang=zh/);
  const bare = proxy(req("/pricing", { "accept-language": "zh-CN,zh;q=0.9" }));
  assert.equal(bare.status, 307);
  assert.equal(new URL(bare.headers.get("location")!).pathname, "/en/pricing");
  const saved = proxy(req("/pricing", { cookie: "lang=zh" }));
  assert.equal(new URL(saved.headers.get("location")!).pathname, "/zh/pricing");
});

// --- Content in Chinese, where it exists -----------------------------------------------

test("guides: Chinese reads the Chinese guide, and falls back to the whole English guide when one is missing", () => {
  assert.equal(guideText("zh", "club-league"), GUIDES.zh!["club-league"]);
  const zh = GUIDES.zh;
  GUIDES.zh = undefined;
  try {
    assert.equal(guideText("zh", "club-league"), GUIDES.en["club-league"]);
  } finally {
    GUIDES.zh = zh;
  }
  assert.equal(guideText("vi", "club-league"), GUIDES.vi["club-league"]);
});

test("the Studio has an optional Chinese field next to every English and Vietnamese one", () => {
  const src = readFileSync(new URL("../../site-studio/schema.ts", import.meta.url), "utf8");
  const vi = [...src.matchAll(/name: "vi"/g)].length;
  const zh = [...src.matchAll(/name: "zh"/g)].length;
  assert.ok(vi >= 2 && zh === vi, `${vi} Vietnamese fields, ${zh} Chinese`);
  for (const m of src.matchAll(/defineField\(\{ name: "zh"[^\n]*\)/g)) assert.doesNotMatch(m[0], /validation/, "Chinese is optional");
});

test("the coverage switch is off while the translation is partial", () => {
  assert.equal(ZH_SITE_REQUIRED, false);
});
