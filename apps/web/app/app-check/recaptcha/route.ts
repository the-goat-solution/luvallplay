// The text-message check for the store app on iPhone (lib/recaptcha-frame.ts).
import { recaptchaFrameHeaders, recaptchaFramePage } from "@/lib/recaptcha-frame";
import { getRecaptchaSiteKey } from "@/lib/sms";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const siteKey = await getRecaptchaSiteKey().catch(() => null);
  return new Response(recaptchaFramePage(siteKey), { headers: recaptchaFrameHeaders() });
}
