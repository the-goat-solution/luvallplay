// The club admin in Chinese (Simplified), build plan phase Z3. Plain data and the lookup: no database.
// Every Chinese string keeps the English string's {placeholders}; a key Chinese lacks reads in English; the admin's own words
// follow the account's Chinese while English and Vietnamese are untouched.
import { test } from "node:test";
import assert from "node:assert/strict";
import { admin, at, navLabel } from "@luvallplay/i18n/admin";
import { adminZh } from "@luvallplay/i18n/admin-zh";

const slots = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");

test("every Chinese admin string is a real English key, non-empty, with the same placeholders and no wolf", () => {
  for (const [key, text] of Object.entries(adminZh)) {
    assert.ok(key in admin.en, `${key} is not an English key`);
    assert.ok(text.trim(), `${key} is empty`);
    assert.equal(slots(text), slots(admin.en[key as keyof typeof admin.en]), `${key}: placeholders`);
    assert.doesNotMatch(text.replace(/\{\w+\}/g, ""), /狼/, key);
  }
});

test("the admin is fully translated (a missing key would read English)", () => {
  const missing = Object.keys(admin.en).filter((k) => !(k in adminZh));
  assert.deepEqual(missing, []);
});

test("at() and navLabel() speak Chinese for zh and leave English and Vietnamese alone", () => {
  assert.equal(at("zh", "shell_club_admin"), adminZh.shell_club_admin);
  assert.notEqual(at("zh", "shell_club_admin"), at("en", "shell_club_admin"));
  assert.equal(at("en", "shell_club_admin"), admin.en.shell_club_admin);
  assert.equal(at("vi", "shell_club_admin"), admin.vi.shell_club_admin);
  assert.equal(navLabel("zh", "Players"), at("zh", "nav_players"));
  assert.equal(navLabel("zh", "A page with no entry"), "A page with no entry");
  assert.equal(at("zh", "shell_new_count", { n: 3 }), adminZh.shell_new_count!.replace("{n}", "3"));
});
