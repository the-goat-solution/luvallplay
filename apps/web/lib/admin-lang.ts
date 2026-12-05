// The language of the admin for this request: the signed-in person's own
// account setting (the same one the players' app uses), English if there is
// none. Pages call `const { lang, t } = await adminText()`; `t` is the typed
// lookup for the admin namespace (packages/i18n/src/admin.ts).
import { at, type AdminKey } from "@luvallplay/i18n/admin";
import type { AccountLang, Lang, Vars } from "@luvallplay/i18n";
import { currentAdmin } from "@/lib/admin-access";

export async function adminLang(): Promise<Lang> {
  const ctx = await currentAdmin().catch(() => null);
  return ctx?.player.lang ?? "en";
}

/** The language of the admin's own words: like adminLang(), but Chinese stays "zh" (everything else the admin writes,
 * the dates and the emails and the notices, is still English or Vietnamese: `lang` above). Phase Z3. */
export async function adminTextLang(): Promise<AccountLang> {
  const ctx = await currentAdmin().catch(() => null);
  return ctx?.player.accountLang ?? "en";
}

export async function adminText(): Promise<{ lang: Lang; t: (key: AdminKey, vars?: Vars) => string }> {
  const [lang, textLang] = await Promise.all([adminLang(), adminTextLang()]);
  return { lang, t: (key, vars) => at(textLang, key, vars) };
}
