"use client";

// The admin's language for client components. The frame (AdminShell) provides
// it; a client component calls `const { lang, t } = useAdminText()`. Server
// components use adminText() from lib/admin-lang.ts instead.
import { createContext, useContext, type ReactNode } from "react";
import { at, type AdminKey } from "@luvallplay/i18n/admin";
import type { AccountLang, Lang, Vars } from "@luvallplay/i18n";

const AdminLangContext = createContext<Lang>("en");
// The language of the admin's own words: Chinese is "zh" here, while `lang` (dates, money, anything typed en/vi) stays English for it.
const AdminTextLangContext = createContext<AccountLang>("en");

export function AdminLangProvider({ lang, textLang, children }: { lang: Lang; textLang?: AccountLang; children: ReactNode }) {
  return (
    <AdminLangContext.Provider value={lang}>
      <AdminTextLangContext.Provider value={textLang ?? lang}>{children}</AdminTextLangContext.Provider>
    </AdminLangContext.Provider>
  );
}

export function useAdminText(): { lang: Lang; t: (key: AdminKey, vars?: Vars) => string } {
  const lang = useContext(AdminLangContext);
  const textLang = useContext(AdminTextLangContext);
  return { lang, t: (key, vars) => at(textLang, key, vars) };
}
