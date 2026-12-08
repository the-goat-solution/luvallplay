"use client";

import { useFlashToast, type FlashRules } from "@/hooks/useFlashToast";
import { useClub } from "@/context/ClubContext";
import { err, generic, offlineAddedMessage, ok, playDaysFor } from "@/components/admin/flash-rules";
import { at, type AdminKey } from "@luvallplay/i18n/admin";
import type { Lang, Vars } from "@luvallplay/i18n";

// The messages each admin page's server actions redirect back with. The
// admin frame renders <FlashToast />; the hook does the rest.

const members = (lang: Lang): FlashRules => ({
  cashMemberAdded: (v) => ok(offlineAddedMessage(v, "Member", lang)),
  cashMemberError: (v) => err(v),
});

const financials = (lang: Lang): FlashRules => {
  const t = (key: AdminKey, vars?: Vars) => at(lang, key, vars);
  return {
    // Free-text success message (bank page actions).
    notice: (v) => (v ? ok(v) : null),
    saved: (v) => (v === "new" ? ok(t("flash_entry_added")) : v ? ok(t("flash_changes_saved")) : null),
    deleted: (v) => (v ? ok(t("flash_entry_deleted")) : null),
    synced: (v) => {
      const n = Number(v);
      return ok(n > 0 ? t(n === 1 ? "flash_synced_one" : "flash_synced_many", { n }) : t("flash_synced_none"));
    },
    financeError: (v) => (v ? err(v) : null),
  };
};

const membersAll = (lang: Lang): FlashRules => ({ ...generic, ...members(lang) });
const financialsAll = (lang: Lang): FlashRules => ({ ...generic, ...financials(lang) });

export const FLASH_RULES = { generic, playDays: playDaysFor, members: membersAll, financials: financialsAll } as const;

/** The messages a page's server actions can redirect back with. */
export function flashRulesFor(pathname: string, miniGameMax: number, lang: Lang = "en"): FlashRules {
  if (pathname.startsWith("/admin/play-days")) return playDaysFor(miniGameMax, lang);
  if (pathname.startsWith("/admin/members")) return membersAll(lang);
  if (pathname.startsWith("/admin/financials")) return financialsAll(lang);
  return generic;
}

/**
 * Rendered once by the admin frame (AdminShell), not by each page: the frame
 * stays mounted across navigations, so it always sees the ?toast=… a server
 * action redirects back with. (Inside a page it could miss one when the
 * action's redirect re-rendered the page.)
 */
export function FlashToast({ pathname, lang = "en" }: { pathname: string; lang?: Lang }) {
  const club = useClub();
  useFlashToast(flashRulesFor(pathname, club.miniGameMaxPlayers, lang));
  return null;
}
