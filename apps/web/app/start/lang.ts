// The language of the public "Start your club" pages: the visitor's choice on
// these pages (a cookie), else the signed-in account's, else the browser's
// first, else English. Server only.
import { cookies, headers } from "next/headers";
import type { Lang } from "@luvallplay/i18n";
import { getCurrentPlayer } from "@/lib/player-auth";
import { langFromAcceptLanguage } from "@/lib/onboarding/start";

export const START_LANG_COOKIE = "start_lang";
/** The email a sign-in code was just sent to, between the two sign-in screens. */
export const START_EMAIL_COOKIE = "start_email";

export async function startLang(): Promise<Lang> {
  const chosen = (await cookies()).get(START_LANG_COOKIE)?.value;
  if (chosen === "en" || chosen === "vi") return chosen;
  const player = await getCurrentPlayer().catch(() => null);
  if (player) return player.lang;
  return langFromAcceptLanguage((await headers()).get("accept-language"));
}
