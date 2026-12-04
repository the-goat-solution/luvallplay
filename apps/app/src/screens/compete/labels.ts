// The words for the board's filters, shared by the screen (the line of applied filters) and the sheet that changes them.
import type { AppKey } from "@luvallplay/i18n/app";
import { sportName } from "@luvallplay/i18n/club-page";
import type { Period, Source } from "../../lib/compete-board.ts";

export const SOURCE_LABEL: Record<Source, AppKey> = { all: "lb_all", challenges: "lb_ch", play: "lb_attendance", rr: "lb_rr" };
export const PERIOD_LABEL: Record<Period, AppKey> = { lifetime: "lb_lifetime", year: "lb_ytd", quarter: "lb_quarter", month: "lb_month" };

/** A sport's name in the person's language; one the app has no name for shows as the club's config gives it. */
export const sportLabel = (sport: string, lang: "en" | "vi"): string => sportName(sport, lang) ?? sport;
