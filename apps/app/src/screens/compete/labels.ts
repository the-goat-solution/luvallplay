// The words for the board's filters, shared by the screen (the line of applied filters) and the sheet that changes them.
import type { AppKey } from "@luvallplay/i18n/app";
import { sportName } from "@luvallplay/i18n/club-page";
import type { Period, Source } from "../../lib/compete-board.ts";
import type { CompeteKey } from "@luvallplay/i18n/compete";
import type { Vars } from "@luvallplay/i18n/format";

export const SOURCE_LABEL: Record<Source, AppKey> = { all: "lb_all", challenges: "lb_ch", play: "lb_attendance", rr: "lb_rr" };
export const PERIOD_LABEL: Record<Period, AppKey> = { lifetime: "lb_lifetime", year: "lb_ytd", quarter: "lb_quarter", month: "lb_month" };

/** A sport's name in the person's language; one the app has no name for shows as the club's config gives it. */
export const sportLabel = (sport: string, lang: "en" | "vi"): string => sportName(sport, lang) ?? sport;

/** A wider board's name for the line of applied filters: "City · Auckland", "Country · New Zealand", "World". */
export function scopeName(scope: "city" | "country" | "world", place: { city: string | null; country: string | null } | undefined, w: (key: CompeteKey, vars?: Vars) => string, lang: string): string {
  if (scope === "world") return w("compete_scope_world");
  if (scope === "city") return [w("compete_scope_city"), place?.city].filter(Boolean).join(" · ");
  let country = place?.country ?? "";
  try {
    country = country ? (new Intl.DisplayNames([lang], { type: "region" }).of(country) ?? country) : "";
  } catch {
    // the code stands in for a name the device doesn't have
  }
  return [w("compete_scope_country"), country].filter(Boolean).join(" · ");
}
