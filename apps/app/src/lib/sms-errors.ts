// What to say when asking for a sign-in text is refused (screens/SignIn.tsx). Apart from ./signin-errors.ts, which
// screens all over share, so only the sign-in screen carries it.
import { ApiError } from "@luvallplay/api/client";
import type { AppKey } from "@luvallplay/i18n/app";
import type { SigninPhoneKey } from "@luvallplay/i18n/signin-phone";
import { signInErrorKey } from "./signin-errors.ts";

/** Like signInErrorKey, for asking for a text: the server's reasons for refusing a number or a text (apps/web/lib/sms.ts). Its own words are the phone's (@luvallplay/i18n/signin-phone). */
export function smsErrorKey(err: unknown, fallback: AppKey | SigninPhoneKey): AppKey | SigninPhoneKey {
  if (err instanceof ApiError) {
    if (err.code === "invalid_number") return "signin_err_phone";
    if (err.code === "region_not_allowed") return "signin_err_phone_region";
    if (err.code === "too_many_for_number") return "signin_err_phone_limit";
    if (err.code === "captcha_failed") return "signin_err_captcha";
    if (err.code === "cap_reached" || err.code === "unavailable" || err.code === "sms_setup") return "signin_err_phone_unavailable";
    if (err.code === "send_failed") return "signin_err_send_text";
  }
  return signInErrorKey(err, fallback);
}
