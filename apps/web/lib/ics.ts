// Play days as an iCalendar file (RFC 5545), for calendar apps: the player's
// own feed (/api/v1/me/calendar.ics), and the club's public schedule or one
// play day (/api/sessions/calendar.ics), which the app's "Add to calendar"
// opens.

export type IcsDay = { date: string; start?: string | null; end?: string | null; location?: string | null };

/** "2026-12-04T10:00:00.000Z" → "20261204T100000Z". */
export function icsDate(iso: string): string {
  return new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

/** Text as a property value: backslash, semicolon, comma and line breaks escaped. */
export function icsText(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** Long lines folded at 75 octets, as the format asks (a space starts each continuation). */
export function foldLine(line: string): string {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out: string[] = [];
  let current = "";
  let size = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    const limit = out.length === 0 ? 75 : 74;
    if (size + n > limit) {
      out.push(current);
      current = "";
      size = 0;
    }
    current += ch;
    size += n;
  }
  out.push(current);
  return out.join("\r\n ");
}

/** The next day's date ("2026-12-04" → "20261205"), for an all-day event's end. */
function nextDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10).replace(/-/g, "");
}

export function playDaysIcs(opts: {
  days: IcsDay[];
  /** The calendar's name ("Three Wolves play days"). */
  name: string;
  prodId: string;
  /** Each event's title. */
  summary: string;
  /** Each event's id, stable across downloads so a calendar updates rather than duplicates. */
  uid: (day: IcsDay) => string;
  /** A subscribed feed asks to be read again every few hours; a single event doesn't. */
  refresh?: boolean;
  now?: Date;
}): string {
  const stamp = icsDate((opts.now ?? new Date()).toISOString());
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", `PRODID:${opts.prodId}`, "CALSCALE:GREGORIAN", "METHOD:PUBLISH", `X-WR-CALNAME:${icsText(opts.name)}`];
  if (opts.refresh) lines.push("REFRESH-INTERVAL;VALUE=DURATION:PT6H", "X-PUBLISHED-TTL:PT6H");
  for (const d of opts.days) {
    lines.push("BEGIN:VEVENT", `UID:${opts.uid(d)}`, `DTSTAMP:${stamp}`);
    if (d.start) {
      lines.push(`DTSTART:${icsDate(d.start)}`);
      if (d.end) lines.push(`DTEND:${icsDate(d.end)}`);
    } else {
      lines.push(`DTSTART;VALUE=DATE:${d.date.replace(/-/g, "")}`, `DTEND;VALUE=DATE:${nextDay(d.date)}`);
    }
    lines.push(`SUMMARY:${icsText(opts.summary)}`);
    if (d.location) lines.push(`LOCATION:${icsText(d.location)}`);
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(foldLine).join("\r\n") + "\r\n";
}
