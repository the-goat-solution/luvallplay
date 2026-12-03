// What to say when a sign-in step is refused (sign-in, and confirming it's
// you before opening the club's admin).
import { ApiError } from "@luvallplay/api/client";
import type { AppKey } from "@luvallplay/i18n/app";

export function signInErrorKey(err: unknown, fallback: AppKey): AppKey {
  if (!(err instanceof ApiError)) return "error_generic";
  if (err.offline) return "offline";
  if (err.code === "invalid_email") return "signin_err_invalid_email";
  if (err.status === 429) return "signin_err_too_many";
  if (err.code === "captcha") return "signin_err_captcha";
  if (err.code === "send_failed") return "signin_err_send";
  return err.status === 400 ? fallback : "error_generic";
}

/** The same, for asking for a text: the server's reasons for refusing a number or a text (apps/web/lib/sms.ts). */
export function smsErrorKey(err: unknown, fallback: AppKey): AppKey {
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
