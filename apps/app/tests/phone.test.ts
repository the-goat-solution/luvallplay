// The mobile number in Settings (the sunset plan's D3, parity gap G1): the
// field's rule is the server's (POST /account/phone, the website's details
// form), the form is loaded only when opened, and its words are in both
// languages.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { app } from "@luvallplay/i18n/app";
import { ROUTES } from "@luvallplay/api/routes";
import { checkPhone } from "../src/screens/settings/phone.ts";

const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");

test("a number that can be a mobile, typed any usual way, or nothing to remove it", () => {
  assert.deepEqual(checkPhone(" 021 123 4567 ", null), { ok: true, phone: "021 123 4567" });
  assert.deepEqual(checkPhone("+64 22 555 0101", "021 123 4567"), { ok: true, phone: "+64 22 555 0101" });
  assert.deepEqual(checkPhone("", "021 123 4567"), { ok: true, phone: null });
  assert.deepEqual(checkPhone("   ", "021 123 4567"), { ok: true, phone: null });
});

test("not a mobile number, or nothing changed: not sent", () => {
  for (const bad of ["12", "abc", "+1"]) assert.deepEqual(checkPhone(bad, null), { ok: false, problem: "invalid" }, bad);
  assert.deepEqual(checkPhone("021 123 4567 ", "021 123 4567"), { ok: false, problem: "unchanged" });
  assert.deepEqual(checkPhone("", null), { ok: false, problem: "unchanged" });
});

test("the form is its own chunk, opened from Your details, and saves through account.phone", () => {
  const account = read("../src/screens/settings/Account.tsx");
  assert.match(account, /lazy\(\(\) => import\("\.\/PhoneForm\.tsx"\)/);
  assert.doesNotMatch(account, /^import .*PhoneForm/m, "never imported up front");
  const form = read("../src/screens/settings/PhoneForm.tsx");
  assert.match(form, /type="tel"/);
  assert.match(form, /autoComplete="tel"/);
  assert.match(form, /aria-describedby/);
  assert.match(form, /role="alert"/);
  assert.match(read("../src/screens/settings/data.ts"), /api\.account\.phone\(/);
  const { method, path, auth } = ROUTES["account.phone"];
  assert.deepEqual({ method, path, auth }, { method: "POST", path: "/account/phone", auth: "session" });
});

test("first sign-in (Welcome) asks for it too, optional, as the website's /login/details does, through the same rule and endpoint", () => {
  const welcome = read("../src/screens/Welcome.tsx");
  assert.match(welcome, /type="tel"/);
  assert.match(welcome, /autoComplete="tel"/);
  assert.doesNotMatch(welcome, /type="tel"[^>]*required/, "optional");
  assert.match(welcome, /checkPhone\(phone, null\)/);
  assert.match(welcome, /useSavePhone\(\)/);
  assert.match(welcome, /role="alert"/);
  // An empty field saves no number; only a filled one is sent.
  assert.match(welcome, /phone\.trim\(\) \? checkPhone/);
});

test("its words, in English and Vietnamese", () => {
  for (const key of ["acc_phone_add", "acc_phone_change", "acc_phone_hint", "acc_phone_invalid", "acc_phone_saved", "name_step_phone"] as const) {
    assert.ok(app.en[key]?.trim(), `en ${key}`);
    assert.ok(app.vi[key]?.trim(), `vi ${key}`);
    assert.notEqual(app.en[key], app.vi[key], key);
  }
});
