import { appRoute } from "@/lib/app-api";
import { appleSignInAvailable } from "@/lib/app-apple";
import { getRecaptchaSiteKey, isSmsAvailable } from "@/lib/sms";

// Which ways of signing in this server offers beyond the email code. The
// store app on iPhone and iPad asks before it shows the Apple button.
// `recaptchaSiteKey` is set only while text-message sign-in works (lib/sms.ts), so the app can hide the phone option.
const route = appRoute("auth.methods", async () => {
  const [apple, sms] = await Promise.all([appleSignInAvailable(), isSmsAvailable()]);
  return { apple, recaptchaSiteKey: sms ? await getRecaptchaSiteKey().catch(() => null) : null };
});

export const GET = route.handle;
export const OPTIONS = route.preflight;
