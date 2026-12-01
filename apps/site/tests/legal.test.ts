// The apps' privacy policy and terms (store plan Task 2.1) stay true to the
// data map (docs/store/data-map.json): every service provider in it is named
// in both languages, the policy gives the support and safety contacts and
// the in-app path to download or delete your data (with the app's own button
// names), and each notice is dated the same in both languages.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseFrontmatter } from "../lib/markdown.ts";

const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");
const legal = (slug: string, lang: "en" | "vi") => parseFrontmatter(read(`../content/legal/${slug}.${lang}.md`));
const map = JSON.parse(read("../../../docs/store/data-map.json")) as { processors: { id: string; name: string }[] };

const LANGS = ["en", "vi"] as const;
const SUPPORT = "hello@luvallplay.com";
const SAFETY = "safety@luvallplay.com";

/** The app's own label for a key, so the policy names the buttons people really see. */
function appLabel(lang: "en" | "vi", key: string): string {
  const m = new RegExp(`\\b${key}: "([^"]+)"`).exec(read(`../../../packages/i18n/src/app-${lang}.ts`));
  assert.ok(m, `${key} in app-${lang}.ts`);
  return m[1];
}

test("every service provider in the data map is named in the privacy policy, in both languages", () => {
  assert.ok(map.processors.length >= 9);
  for (const lang of LANGS) {
    const { body } = legal("privacy", lang);
    const missing = map.processors.filter((p) => !body.includes(p.name)).map((p) => p.name);
    assert.deepEqual(missing, [], `privacy.${lang}.md doesn't name them`);
  }
});

test("the privacy policy and terms carry a 'last updated' date, the same in both languages", () => {
  for (const slug of ["privacy", "terms"]) {
    const [en, vi] = LANGS.map((lang) => legal(slug, lang).data.updated);
    assert.match(en ?? "", /^\d{4}-\d{2}-\d{2}$/, `${slug}.en.md: updated`);
    assert.ok(!Number.isNaN(Date.parse(en)), `${slug}.en.md: a real date`);
    assert.equal(vi, en, `${slug}: the two languages are dated the same`);
  }
});

test("the notices cover the apps, not just the website", () => {
  for (const slug of ["privacy", "terms"]) {
    assert.match(legal(slug, "en").data.summary ?? "", /Luvallplay apps and website/, `${slug}.en.md summary`);
    assert.match(legal(slug, "vi").data.summary ?? "", /các ứng dụng và trang web Luvallplay/i, `${slug}.vi.md summary`);
    assert.doesNotMatch(legal(slug, "en").body, /will be published (separately|before clubs go live)/, `${slug}.en.md still says the app terms come later`);
  }
});

test("the privacy policy gives the contacts, the regulator and both ways to download or delete your data", () => {
  for (const lang of LANGS) {
    const { body } = legal("privacy", lang);
    assert.ok(body.includes(SUPPORT), `${lang}: support contact`);
    assert.ok(body.includes(SAFETY), `${lang}: safety contact`);
    assert.ok(body.includes("privacy.org.nz"), `${lang}: the Privacy Commissioner`);
    assert.match(body, /2020/, `${lang}: the Privacy Act 2020`);
    for (const key of ["nav_profile", "profile_settings", "acc_data", "acc_download", "acc_delete"]) {
      assert.ok(body.includes(appLabel(lang, key)), `${lang}: the app's "${appLabel(lang, key)}" (${key})`);
    }
    assert.ok(body.includes("/delete-account"), `${lang}: the web deletion page`);
  }
  assert.match(legal("privacy", "en").body, /Privacy Act 2020/);
  assert.match(legal("privacy", "en").body, /Privacy Commissioner/);
});
