import { myUpcomingPlayDays, requireScope } from "@/lib/api-v1";
import { clubBrand } from "@/lib/club";

function icsDate(iso: string): string {
  return iso.replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function escape(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
}

// Personal calendar feed of the player's upcoming play days. Calendar apps
// can't send headers, so the access key goes in ?token= (needs read:calendar).
export async function GET(request: Request) {
  const url = new URL(request.url);
  const c = await requireScope(request, "read:calendar", url.searchParams.get("token"));
  if (c instanceof Response) return c;
  const [days, brand] = await Promise.all([myUpcomingPlayDays(c), clubBrand()]);
  // Event ids stay what calendars already hold ("…@threewolves" for Three Wolves).
  const uidHost = brand.slug.replace(/-/g, "");
  const stamp = icsDate(new Date().toISOString());
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//${brand.name}//Play days//EN`,
    "CALSCALE:GREGORIAN",
    `X-WR-CALNAME:${brand.shortName} play days`,
    "REFRESH-INTERVAL;VALUE=DURATION:PT6H",
  ];
  for (const d of days) {
    lines.push("BEGIN:VEVENT", `UID:${d.date}-${c.playerId}@${uidHost}`, `DTSTAMP:${stamp}`);
    if (d.start) {
      lines.push(`DTSTART:${icsDate(d.start)}`);
      if (d.end) lines.push(`DTEND:${icsDate(d.end)}`);
    } else {
      lines.push(`DTSTART;VALUE=DATE:${d.date.replace(/-/g, "")}`);
    }
    lines.push(`SUMMARY:Badminton · ${brand.shortName}`);
    if (d.location) lines.push(`LOCATION:${escape(d.location)}`);
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return new Response(lines.join("\r\n") + "\r\n", {
    headers: { "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "no-store" },
  });
}
