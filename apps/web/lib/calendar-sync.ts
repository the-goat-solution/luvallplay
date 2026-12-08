import { listUpcomingCalendarEvents, type CalendarEvent } from "@/lib/google-calendar";
import { calendarEventDateKey } from "@/lib/dates";
import { listAllSessionDates, upsertSessionFromCalendar } from "@/lib/db";

/** How far ahead the club's calendar is read (see lib/constants.ts). */
export const CALENDAR_SYNC_DAYS = 180;

export type CalendarSyncResult = {
  /** Events the calendar returned. */
  eventsFound: number;
  /** Play days that were not in the club's list before this run. */
  added: number;
};

/**
 * Reads the club's Google Calendar and upserts one play day per event, as the
 * current club (the caller has already set the club: the cron's forEachClub,
 * or the admin's own request). A re-run never overwrites an admin's court
 * override for a day already synced (upsertSessionFromCalendar).
 *
 * Shared by the nightly cron (app/api/cron/sync-calendar) and the admin's
 * "Sync calendar now" button on Play days.
 */
export async function syncCalendarForClub(
  /** Where the events come from; a test hands in its own. */
  listEvents: (daysAhead: number) => Promise<CalendarEvent[]> = listUpcomingCalendarEvents,
): Promise<CalendarSyncResult> {
  const before = new Set(await listAllSessionDates());
  const events = await listEvents(CALENDAR_SYNC_DAYS);

  const dates = new Set<string>();
  for (const event of events) {
    const dateKey = calendarEventDateKey(event.start);
    await upsertSessionFromCalendar(dateKey, event);
    dates.add(dateKey);
  }

  let added = 0;
  for (const d of dates) if (!before.has(d)) added++;
  return { eventsFound: events.length, added };
}
