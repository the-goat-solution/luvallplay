// Chinese, Simplified script ("zh", BCP-47 "zh-Hans"), build plan phase Z1 (docs/i18n/zh-chinese.md).
// Chinese is on its way to being a FULL language (en, vi and zh all complete) but is rolled out in phases, so for now it
// is typed and tested like te reo Maori: what IS there must be right (real keys, the same {placeholders} as English, no
// empty strings), the gaps read in English at runtime, and English and Vietnamese are still required to be complete.
//
// THE SWITCH: `ZH_COMPLETE` in packages/i18n/src/format.ts. While it is false the "complete" test below is skipped and
// the coverage test only prints the numbers. When Z2-Z4 have translated every namespace, change that ONE line to
// `true`: the skipped test then requires every zh key in every namespace, as the Vietnamese tests do.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { app } from "@luvallplay/i18n/app";
import { zh, zhNs } from "@luvallplay/i18n/app-zh";
import { LANGS, ZH_COMPLETE, ACCOUNT_LANGS, serverLang } from "@luvallplay/i18n";
import { arena } from "@luvallplay/i18n/arena";
import { compete } from "@luvallplay/i18n/compete";
import { openMatches } from "@luvallplay/i18n/open-matches";
import { ratings } from "@luvallplay/i18n/ratings";
import { rotation } from "@luvallplay/i18n/rotation";
import { signinPhone } from "@luvallplay/i18n/signin-phone";
import { accountLangSchema, langSchema } from "@luvallplay/api/schemas";
import { table, zhCoverage } from "../../../packages/i18n/scripts/zh-coverage.ts";
import { langs, loadLang, pickLang, translator } from "../src/lib/messages.ts";
import { loadNs, nsReady, nsText } from "../src/lib/ns-text.ts";
import { dayLabel, localeOf } from "../src/lib/format.ts";
import { createStore } from "../src/lib/store.ts";
import { memoryStorage } from "../src/lib/storage.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
type Dict = Record<string, string>;
const namespaces: [string, Dict, Dict][] = [
  ["app", app.en, zh as Dict],
  ["compete", compete.en, zhNs.compete],
  ["ratings", ratings.en, zhNs.ratings],
  ["openMatches", openMatches.en, zhNs.openMatches],
  ["rotation", rotation.en, zhNs.rotation],
  ["signinPhone", signinPhone.en, zhNs.signinPhone],
];

describe("Chinese is partial for now; English and Vietnamese are not", () => {
  test("the languages that must be complete are still exactly English and Vietnamese", () => {
    assert.deepEqual([...LANGS], ["en", "vi"]);
    assert.deepEqual(Object.keys(app).sort(), ["en", "vi"]);
    for (const [name, dict] of [["compete", compete], ["ratings", ratings], ["openMatches", openMatches], ["rotation", rotation], ["signinPhone", signinPhone]] as const) {
      assert.deepEqual(Object.keys(dict).sort(), ["en", "vi"], name);
      assert.deepEqual(Object.keys(dict.vi).sort(), Object.keys(dict.en).sort(), `${name}: vi still has every en key`);
    }
  });
  test("an account can be en, vi or zh (never te reo Maori); the server writes English for zh", () => {
    assert.deepEqual([...ACCOUNT_LANGS], ["en", "vi", "zh"]);
    assert.equal(accountLangSchema.safeParse("zh").success, true);
    assert.equal(langSchema.safeParse("zh").success, false, "responses stay en or vi: apps already released do not know zh");
    assert.equal(accountLangSchema.safeParse("mi").success, false);
    assert.equal(serverLang("zh"), "en");
    assert.equal(serverLang("vi"), "vi");
  });
  test("it is not a full copy yet", () => {
    assert.ok(Object.keys(zh).length > 100, "the Z1 slice");
    assert.ok(Object.keys(zh).length <= Object.keys(app.en).length, "no key that English lacks");
    // Z2 translated the whole app but the sign-in Terms and Privacy lines, which stay English until a fluent speaker or lawyer has read them.
    assert.deepEqual(Object.keys(app.en).filter((k) => !Object.hasOwn(zh, k)).sort(), ["signin_privacy_link", "signin_terms", "signin_terms_link"]);
  });
});

describe("coverage per namespace (the progress report: pnpm --filter @luvallplay/i18n zh:coverage)", () => {
  test("prints the numbers; no zh key is missing from English and none is empty", async () => {
    const rows = await zhCoverage();
    console.log(`\n${table(rows)}\n`);
    assert.ok(rows.length >= 25, "every namespace is found");
    for (const r of rows) {
      assert.deepEqual(r.extra, [], `${r.namespace}: zh keys that are not English keys`);
      assert.deepEqual(r.empty, [], `${r.namespace}: empty zh strings`);
    }
    assert.equal(ZH_COMPLETE, false, "when this flips to true, delete this line: the next test takes over");
  });
  // TODO(Z4): ZH_COMPLETE = true (packages/i18n/src/format.ts) when every namespace is translated. This is the "required" gate.
  test("every zh key exists in every namespace (required once ZH_COMPLETE)", { skip: !ZH_COMPLETE && "Chinese is still partial (Z1-Z4): set ZH_COMPLETE in packages/i18n/src/format.ts" }, async () => {
    for (const r of await zhCoverage()) assert.deepEqual(r.missing, [], `${r.namespace}: zh is missing keys`);
  });
});

for (const [name, en, words] of namespaces) {
  describe(`zh ${name}`, () => {
    const entries = Object.entries(words) as [string, string][];
    if (name === "app" || name === "signinPhone") test("has some words", () => assert.ok(entries.length > 0));
    test("every key is a real English key", () => {
      for (const [key] of entries) assert.ok(Object.hasOwn(en, key), `${name}.${key} is not an English key`);
    });
    test("every string present is not empty and has the same {placeholders} as English", () => {
      for (const [key, text] of entries) {
        assert.ok(text.trim(), `${name}.${key} is empty`);
        assert.deepEqual(holes(text), holes(en[key]), `${name}.${key} placeholders`);
      }
    });
    test("Simplified script and normalised text: no Traditional-only letters, NFC, no stray Vietnamese or half-width punctuation next to Chinese", () => {
      for (const [key, text] of entries) {
        assert.equal(text, text.normalize("NFC"), `${name}.${key} is not NFC`);
        assert.doesNotMatch(text, /[們這說會學從對時間點號個員]/, `${name}.${key} has a Traditional-script character`);
        assert.doesNotMatch(text, /[一-鿿][,.!?:;]|[,.!?:;][一-鿿]/, `${name}.${key} has half-width punctuation beside Chinese`);
        assert.doesNotMatch(text, /[àáảãạăâđèéẻẽẹêìíỉĩịòóỏõọôơùúủũụưỳýỷỹỵ]/i, `${name}.${key} has Vietnamese letters`);
      }
    });
    test("brand and club words are never translated: no wolf, Vision or Points in the Chinese (they come from the club's terms)", () => {
      for (const [key, text] of entries) assert.doesNotMatch(text.replace(/\{\w+\}/g, ""), /狼|Wolf|视觉|积分榜$/i, `${name}.${key}`);
    });
  });
}

describe("falling back to English at runtime", () => {
  test("the app's words: English until Chinese is here, then its own, and English for any key it lacks", async () => {
    assert.equal(langs.ready("zh"), false);
    assert.equal(translator("zh", null)("signin_title"), "Sign in");
    await loadLang("zh");
    assert.equal(langs.ready("zh"), true);
    const t = translator("zh", null);
    assert.equal(t("signin_title"), "登录");
    assert.equal(t("nav_home"), "首页");
    assert.equal(t("signin_code_lead", { email: "a@b.co" }), "我们已向 a@b.co 发送了 6 位验证码。");
    // A key Chinese has no words for (the Terms line is left in English until reviewed): English, with its placeholders filled; never Vietnamese.
    assert.ok(!Object.hasOwn(zh, "signin_terms"));
    assert.equal(t("signin_terms", { terms: "T", privacy: "P" }), "By continuing you agree to the T and the P.");
    assert.equal(t("signin_privacy_link"), app.en.signin_privacy_link);
    // English and Vietnamese are unaffected.
    assert.equal(translator("en", null)("signin_title"), "Sign in");
    await loadLang("vi");
    assert.equal(translator("vi", null)("signin_title"), app.vi.signin_title);
  });
  test("a club's own terms still fill Chinese text (the club's names are never translated)", () => {
    assert.equal(translator("zh", { pointsName: "Wolf Points", visionName: "Wolf Vision" })("nav_vision"), "Wolf Vision");
  });
  test("a screen's own namespace: English until Chinese's words are here, then its own, English per missing key", async () => {
    assert.equal(nsReady.ready("zh"), false);
    assert.equal(nsReady.ready("vi"), true);
    assert.equal(nsText("signinPhone", signinPhone, "zh", "signin_method_phone"), "Phone");
    assert.equal(nsText("signinPhone", signinPhone, "vi", "signin_method_phone"), signinPhone.vi.signin_method_phone);
    await loadNs("zh");
    assert.equal(nsReady.ready("zh"), true);
    assert.equal(nsReady.ready("mi"), false, "te reo Maori's words are a separate fetch");
    assert.equal(nsText("signinPhone", signinPhone, "zh", "signin_method_phone"), "手机");
    // Z2 translated these namespaces; a key it lacks (WOLF VISION · LIVE has no Chinese: the brand name is not translated) reads English, never Vietnamese.
    assert.notEqual(nsText("compete", compete, "zh", "compete_filters"), compete.en.compete_filters);
    assert.notEqual(nsText("rotation", rotation, "zh", "title"), rotation.en.title);
    assert.equal(nsText("arena", arena, "zh", "wv_live"), arena.en.wv_live);
  });
});

describe("choosing it", () => {
  test("a chosen language first, then the account's; the device's language is never guessed to be Chinese", () => {
    assert.equal(pickLang("zh", "en", "en-NZ"), "zh");
    assert.equal(pickLang("en", "zh", "zh-CN"), "en");
    assert.equal(pickLang(null, "zh", "en-NZ"), "zh", "the account's choice follows the person to a new device");
    assert.equal(pickLang(null, null, "zh-CN"), "en", "a Chinese-language device is not switched by itself (Chinese is partial, and Simplified vs Traditional is an open question)");
    assert.equal(pickLang(null, "mi", "en"), "en");
  });
  test("the choice is kept on the device; anything else is ignored", () => {
    const storage = memoryStorage();
    const store = createStore(storage);
    store.set({ lang: "zh" });
    assert.equal(createStore(storage).get().lang, "zh");
    storage.set("lang", "zh-Hans");
    assert.equal(createStore(storage).get().lang, null);
  });
  test("dates are written the Chinese way for zh (zh-CN); English and Vietnamese are unchanged", () => {
    assert.equal(localeOf("zh", "NZ"), "zh-CN");
    assert.equal(localeOf("vi", "NZ"), "vi-VN");
    assert.equal(localeOf("en", "NZ"), "en-NZ");
    assert.match(dayLabel("2026-12-12", localeOf("zh", "NZ")), /12月12日/);
    assert.match(dayLabel("2026-12-12", localeOf("en", "NZ")), /Dec/);
  });
  test("the page's language is zh-Hans and the picker names it in itself", () => {
    assert.match(read("../src/Frame.tsx"), /"zh-Hans"/);
    assert.match(read("../src/screens/Settings.tsx"), /简体中文/);
    assert.match(read("../src/screens/Settings.tsx"), /\["en", "vi", "zh", "mi"\]/);
  });
});

describe("it is never in the first screen, and needs no new font download", () => {
  test("the shell reaches Chinese only through a dynamic import, and the vite config does not name it", () => {
    const messages = read("../src/lib/messages.ts");
    assert.doesNotMatch(messages, /^import .*(app-zh|zh-words)/m);
    assert.match(messages, /import\("\.\/zh-words\.ts"\)/);
    assert.match(read("../src/lib/ns-text.ts"), /import\("\.\/zh-words\.ts"\)/);
    assert.doesNotMatch(read("../src/lib/ns-text.ts"), /import\("@luvallplay\/i18n\/app-zh"\)/, "one door, so the typography always travels with the words");
    const words = read("../src/lib/zh-words.ts").replace(/^\/\/.*$/gm, "");
    assert.match(words, /from "@luvallplay\/i18n\/app-zh"/);
    assert.match(words, /styles\/zh\.css\?no-inline/, "a linked file (style-src 'self'), never inlined as a data: address");
    assert.doesNotMatch(words, /\bimport\(|^import .*\.css/m, "no stylesheet or dynamic import in it: either would cost the first screen a preload entry");
    assert.doesNotMatch(read("../vite.config.ts"), /app-zh|zh-namespaces|zh-words|zh\.css/);
    assert.doesNotMatch(read("../src/main.tsx"), /zh/);
    assert.doesNotMatch(read("../src/styles/app.css"), /zh-Hans/, "Chinese's rules live in the lazy zh.css");
  });
  test("the Chinese stylesheet uses system fonts only and no italics or letter-spacing", () => {
    const css = read("../src/styles/zh.css");
    const rules = css.replace(/\/\*[\s\S]*?\*\//g, "");
    for (const face of ["PingFang SC", "Hiragino Sans GB", "Noto Sans CJK SC", "Microsoft YaHei"]) assert.match(rules, new RegExp(`"${face}"`));
    assert.doesNotMatch(rules, /@font-face|url\(|@import/, "no web font download");
    assert.match(rules, /font-style: normal !important/);
    assert.match(rules, /letter-spacing: normal !important/);
    assert.match(rules, /word-break: normal/);
    assert.match(rules, /overflow-wrap: anywhere/);
    const selectors = [...rules.matchAll(/(^|\})\s*([^{}]+)\{/g)].map((m) => m[2].trim());
    assert.ok(selectors.length >= 4 && selectors.every((sel) => sel.startsWith("html:lang(zh-Hans)")), "every rule is scoped to Chinese pages");
  });
});
