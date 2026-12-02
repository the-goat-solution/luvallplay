// The mobile number field's own rule, the same as the server's (the website's
// details form and POST /account/phone): any number that can be a real mobile
// (NZ numbers may be typed locally), or nothing to remove it.
import { toE164 } from "@luvallplay/core/phone";

export type PhoneCheck = { ok: true; phone: string | null } | { ok: false; problem: "invalid" | "unchanged" };

export function checkPhone(typed: string, current: string | null): PhoneCheck {
  const phone = typed.trim() || null;
  if (phone === (current?.trim() || null)) return { ok: false, problem: "unchanged" };
  if (phone && !toE164(phone)) return { ok: false, problem: "invalid" };
  return { ok: true, phone };
}
