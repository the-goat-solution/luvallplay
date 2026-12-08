// Sign in by phone (screens/SignIn.tsx): the number's rule, the words for what
// the server refuses, and that the switch hides itself without a reCAPTCHA key.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { app } from "@luvallplay/i18n/app";
import { signinPhone } from "@luvallplay/i18n/signin-phone";
import { ApiError } from "@luvallplay/api/client";
import { signInMethodsResponse } from "@luvallplay/api/schemas";
import { formatSmsNumber, smsNumberFromLocal } from "@luvallplay/core/phone";
import { smsErrorKey } from "../src/lib/sms-errors.ts";

const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");

test("a New Zealand mobile typed any usual way becomes one number; anything else is refused", () => {
  assert.equal(smsNumberFromLocal("21 123 4567"), "+64211234567");
  assert.equal(smsNumberFromLocal("021 123 4567"), "+64211234567");
  assert.equal(smsNumberFromLocal("+64 21 123 4567"), "+64211234567");
  assert.equal(smsNumberFromLocal("09 123 4567"), null);
  assert.equal(smsNumberFromLocal("abc"), null);
  assert.equal(formatSmsNumber("+64211234567"), "+64 21 123 4567");
});

test("what the server refuses when texting a code has its own words", () => {
  const refused = (status: number, code: string) => new ApiError("auth.smsStart", status, code);
  assert.equal(smsErrorKey(refused(400, "invalid_number"), "signin_err_phone"), "signin_err_phone");
  assert.equal(smsErrorKey(refused(400, "region_not_allowed"), "signin_err_phone"), "signin_err_phone_region");
  assert.equal(smsErrorKey(refused(409, "too_many_for_number"), "signin_err_phone"), "signin_err_phone_limit");
  assert.equal(smsErrorKey(refused(409, "captcha_failed"), "signin_err_phone"), "signin_err_captcha");
  for (const code of ["cap_reached", "unavailable", "sms_setup"]) assert.equal(smsErrorKey(refused(409, code), "signin_err_phone"), "signin_err_phone_unavailable");
  assert.equal(smsErrorKey(refused(500, "send_failed"), "signin_err_phone"), "signin_err_send_text");
  assert.equal(smsErrorKey(refused(429, "rate_limited"), "signin_err_phone"), "signin_err_too_many");
  assert.equal(smsErrorKey(refused(0, "network"), "signin_err_phone"), "offline");
  assert.equal(smsErrorKey(new Error("x"), "signin_err_phone"), "error_generic");
});

test("the phone words are in both languages, in their own namespace (they load with the sign-in screen, not the first one)", () => {
  const keys = Object.keys(signinPhone.en) as (keyof typeof signinPhone.en)[];
  assert.ok(keys.length >= 17);
  for (const key of keys) {
    assert.ok(signinPhone.vi[key]?.trim(), `${key} in Vietnamese`);
    assert.ok(!(key in app.en), `${key} is not in the app namespace too`);
  }
});

test("auth.methods may carry the reCAPTCHA key, and an older server's answer still reads", () => {
  assert.equal(signInMethodsResponse.parse({ apple: false }).recaptchaSiteKey, undefined);
  assert.equal(signInMethodsResponse.parse({ apple: false, recaptchaSiteKey: null }).recaptchaSiteKey, null);
  assert.equal(signInMethodsResponse.parse({ apple: true, recaptchaSiteKey: "k" }).recaptchaSiteKey, "k");
});

test("the phone switch needs the server's key, the check loads only for the phone, a new number's email carries its proof", () => {
  const src = read("../src/screens/SignIn.tsx");
  assert.match(src, /offersPhone = !!siteKey && !phoneProof/);
  assert.match(src, /useRecaptcha\(method === "phone" \? siteKey : null, HOME_HOST\)/);
  assert.match(src, /emailVerify\(\{ email, code, \.\.\.\(phoneProof \? \{ phoneProof \} : \{\}\) \}\)/);
  assert.match(src, /smsVerify\(\{ sessionInfo, code, purpose: "login" \}\)/);
});
