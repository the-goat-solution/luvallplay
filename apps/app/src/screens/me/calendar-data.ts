// Every club's play days as the calendar's rows (Home's card, the full
// calendar page, a play day's page). The pages' own hook, which asks for
// them, is calendar-rows.ts (not on Home's first screen).
import type { Club, ClubConfig } from "../../hooks.tsx";
import { mergeCalendars } from "../../lib/home.ts";
import type { Mode } from "../../lib/theme.ts";
import type { Me, PlayDay } from "./data.ts";

/**
 * One row of the calendar: a day, whose it is, the club's colour for its dot when there are several clubs (else
 * the page's own), and the club's time zone (its "today": a club a day ahead has already played its day).
 */
export type CalendarRow = { club: Club | null; day: PlayDay; casualPrice: number; colour?: string | null; timezone?: string };

export type Loaded = { club: Club; config: ClubConfig | null; me: Me };

/** The clubs' days in one list, by day and time; `several`: each dot in its club's colour. */
export function calendarRows(shown: readonly Loaded[], several: boolean, mode: Mode): CalendarRow[] {
  return mergeCalendars(shown.map((l) => ({ club: l, calendar: l.me.calendar }))).map(({ club: l, item }) => ({
    club: l.club,
    day: item,
    casualPrice: l.me.casualPrice,
    colour: several ? (l.config?.theme[mode].primary ?? null) : null,
    timezone: l.config?.club.timezone,
  }));
}
