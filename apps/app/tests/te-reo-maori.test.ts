// Te reo Maori ("mi"), the app's optional third language (build sheet item 3.8, docs/i18n/te-reo-maori.md).
// It may be partial, so what is checked is the strings that ARE there: real keys, the same {placeholders} as
// English, correct macrons, no brand names. And that the gaps read in English at runtime, and that English and
// Vietnamese are still required to be complete (nothing here weakens that).
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { app } from "@luvallplay/i18n/app";
import { mi, miNs } from "@luvallplay/i18n/app-mi";
import { LANGS } from "@luvallplay/i18n";
import { compete } from "@luvallplay/i18n/compete";
import { openMatches } from "@luvallplay/i18n/open-matches";
import { ratings } from "@luvallplay/i18n/ratings";
import { rotation } from "@luvallplay/i18n/rotation";
import { signinPhone } from "@luvallplay/i18n/signin-phone";
import { langSchema } from "@luvallplay/api/schemas";
import { langs, loadLang, pickLang, translator } from "../src/lib/messages.ts";
import { loadMiNs, miNsReady, nsText } from "../src/lib/ns-text.ts";
import { createStore } from "../src/lib/store.ts";
import { memoryStorage } from "../src/lib/storage.ts";

const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
type Dict = Record<string, string>;
const namespaces: [string, Dict, Dict | undefined][] = [
  ["app", app.en, mi],
  ["compete", compete.en, miNs.compete],
  ["ratings", ratings.en, miNs.ratings],
  ["openMatches", openMatches.en, miNs.openMatches],
  ["rotation", rotation.en, miNs.rotation],
  ["signinPhone", signinPhone.en, miNs.signinPhone],
];

describe("te reo Maori is optional and partial; English and Vietnamese are not", () => {
  test("the languages that must be complete are still exactly English and Vietnamese", () => {
    assert.deepEqual([...LANGS], ["en", "vi"]);
    assert.deepEqual(Object.keys(app).sort(), ["en", "vi"], "app has en and vi only: the completeness checks over it keep requiring both");
    for (const [name, dict] of [["compete", compete], ["ratings", ratings], ["openMatches", openMatches], ["rotation", rotation], ["signinPhone", signinPhone]] as const) {
      assert.deepEqual(Object.keys(dict).sort(), ["en", "vi"], name);
      assert.deepEqual(Object.keys(dict.vi).sort(), Object.keys(dict.en).sort(), `${name}: vi still has every en key`);
    }
  });
  test("the account's language (the website and the club's emails) is still en or vi: te reo Maori is this device's choice only", () => {
    assert.equal(langSchema.safeParse("mi").success, false);
    assert.equal(langSchema.safeParse("vi").success, true);
  });
  test("it is not a full copy: most keys are left to fall back on purpose", () => {
    assert.ok(Object.keys(mi).length < Object.keys(app.en).length / 2);
  });
});

for (const [name, en, words] of namespaces) {
  describe(`mi ${name}`, () => {
    const entries = Object.entries(words ?? {}) as [string, string][];
    test("has some words", () => assert.ok(entries.length > 0));
    test("every key is a real English key", () => {
      for (const [key] of entries) assert.ok(Object.hasOwn(en, key), `${name}.${key} is not an English key`);
    });
    test("every string present has the same {placeholders} as English, and is not empty", () => {
      for (const [key, text] of entries) {
        assert.ok(text.trim(), `${name}.${key} is empty`);
        assert.deepEqual(holes(text), holes(en[key]), `${name}.${key} placeholders`);
      }
    });
    test("macrons are macrons: precomposed, and no umlaut, circumflex or Vietnamese mark stands in for one", () => {
      for (const [key, text] of entries) {
        assert.equal(text, text.normalize("NFC"), `${name}.${key} is not NFC`);
        assert.doesNotMatch(text, /[äëïöüÄËÏÖÜâêîôûÂÊÎÔÛàèìòùáéíóúăơưđ]/i, `${name}.${key} has a wrong accent`);
        assert.doesNotMatch(text.replace(/\{\w+\}/g, ""), /[^ -~Ā-ſ…·→]/, `${name}.${key} has a stray character`);
      }
    });
    test("no sport, club or brand-specific word (brand names are never translated; club words come from the club's terms)", () => {
      for (const [key, text] of entries) assert.doesNotMatch(text.replace(/\{\w+\}/g, ""), /badminton|shuttle|racket|wolf|wolves|luvallplay|vision|points\b/i, `${name}.${key}`);
    });
  });
}

describe("falling back to English at runtime", () => {
  test("the app's words: English until te reo Maori is here, then its own, and English for any key it lacks", async () => {
    assert.equal(langs.ready("mi"), false);
    assert.equal(translator("mi", null)("signin_title"), "Sign in");
    await loadLang("mi");
    assert.equal(langs.ready("mi"), true);
    const t = translator("mi", null);
    assert.equal(t("signin_title"), "Takiuru");
    assert.equal(t("nav_home"), "Kāinga");
    assert.equal(t("signin_code_lead", { email: "a@b.co" }), "I tukuna atu e mātou he waehere 6 tau ki a@b.co.");
    // A key te reo Maori has no words for (the Terms line is left in English until reviewed): English, with its placeholders filled.
    assert.ok(!Object.hasOwn(mi, "signin_terms"));
    assert.equal(t("signin_terms", { terms: "T", privacy: "P" }), "By continuing you agree to the T and the P.");
    // Vietnamese and English are unaffected by it.
    assert.equal(translator("en", null)("signin_title"), "Sign in");
    await loadLang("vi");
    assert.equal(translator("vi", null)("signin_title"), app.vi.signin_title);
  });
  test("a club's own terms still fill te reo Maori's text (the club's names are never translated)", () => {
    const terms = { pointsName: "Wolf Points", visionName: "Wolf Vision" };
    assert.equal(translator("mi", terms)("nav_vision"), "Wolf Vision");
  });
  test("a screen's own namespace: English until te reo Maori's words are here, then its own, English per missing key", async () => {
    assert.equal(miNsReady.ready("mi"), false);
    assert.equal(miNsReady.ready("vi"), true);
    assert.equal(nsText("compete", compete, "mi", "compete_filters"), "Filters");
    assert.equal(nsText("compete", compete, "vi", "compete_filters"), compete.vi.compete_filters);
    await loadMiNs();
    assert.equal(miNsReady.ready("mi"), true);
    assert.equal(nsText("compete", compete, "mi", "compete_filters"), "Ngā tātari");
    assert.ok(!Object.hasOwn(miNs.compete, "compete_pinned_rating"));
    assert.equal(nsText("compete", compete, "mi", "compete_pinned_rating"), compete.en.compete_pinned_rating);
    assert.equal(nsText("rotation", rotation, "mi", "title"), rotation.en.title);
    assert.equal(nsText("compete", compete, "en", "compete_filters"), "Filters");
  });
});

describe("choosing it", () => {
  test("only a chosen language can be te reo Maori: not the account's, not the device's", () => {
    assert.equal(pickLang("mi", "en", "en-NZ"), "mi");
    assert.equal(pickLang("mi", "vi", "vi-VN"), "mi");
    assert.equal(pickLang(null, "mi", "mi-NZ"), "en");
    assert.equal(pickLang(null, "vi", "mi-NZ"), "vi");
    assert.equal(pickLang(null, null, "mi-NZ"), "en");
  });
  test("the choice is kept on the device; anything else is ignored", () => {
    const storage = memoryStorage();
    const store = createStore(storage);
    store.set({ lang: "mi" });
    assert.equal(createStore(storage).get().lang, "mi");
    storage.set("lang", "fr");
    assert.equal(createStore(storage).get().lang, null);
  });
  test("it is never in the first screen: the shell reaches it only through a dynamic import", () => {
    const messages = readFileSync(new URL("../src/lib/messages.ts", import.meta.url), "utf8");
    assert.match(messages, /import\("@luvallplay\/i18n\/app-mi"\)/);
    assert.doesNotMatch(messages, /^import .*app-mi/m);
    const vite = readFileSync(new URL("../vite.config.ts", import.meta.url), "utf8");
    assert.doesNotMatch(vite, /app-mi|mi-namespaces/, "the shell chunk's list of modules must not name te reo Maori's file");
  });
});
