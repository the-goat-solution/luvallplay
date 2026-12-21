import { clubBrand, clubClock } from "@/lib/club";
import { addDays, listSessionsInRange } from "@/lib/db";
import { getClubToday } from "@/lib/dates";
import { playDaysIcs } from "@/lib/ics";
import { checkRateLimit, getClientIp } from "@/lib/security";

// The club's play days as a calendar, public like the schedule on the
// website. Without ?date: the next 60 days, for subscribing (webcal://), read
// again every few hours. With ?date=YYYY-MM-DD: that one play day, which the
// app's "Add to calendar" opens (the phone offers to add the event).
export async function GET(request: Request) {
  const ip = getClientIp(request);
  if (!checkRateLimit(`calendar-ics:${ip}`, 60)) return new Response("Too many requests", { status: 429 });
  if (!process.env.POSTGRES_URL) return new Response("Unavailable", { status: 503 });

  const date = new URL(request.url).searchParams.get("date");
  if (date !== null && !(/^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date)))) return new Response("Bad date", { status: 400 });

  const [brand, clock] = await Promise.all([clubBrand(), clubClock()]);
  const today = getClubToday(new Date(), clock).dateKey;
  const sessions = date ? await listSessionsInRange(date, date) : await listSessionsInRange(today, addDays(today, 60));
  if (date && sessions.length === 0) return new Response("Not a play day", { status: 404 });

  const uidHost = brand.slug.replace(/-/g, "");
  const body = playDaysIcs({
    days: sessions.map((s) => ({ date: s.date, start: s.eventStartTime, end: s.eventEndTime, location: s.eventLocation })),
    name: `${brand.shortName} play days`,
    prodId: `-//${brand.name}//Club play days//EN`,
    summary: `${brand.shortName} play day`,
    // One id per play day for the whole club, so the single event and the subscribed feed are the same event.
    uid: (d) => `${d.date}-club@${uidHost}`,
    refresh: !date,
  });
  return new Response(body, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `inline; filename="${date ? `play-day-${date}` : `${uidHost}-play-days`}.ics"`,
      // Calendar apps read a subscribed feed every few minutes to every few hours. The CDN answers them for 6 hours
      // (and while it fetches a fresh copy, up to a day), so they never wake the database; play days come from the
      // daily calendar sync anyway. The browser keeps it 15 minutes, as before.
      "Cache-Control": "public, max-age=900, s-maxage=21600, stale-while-revalidate=86400",
    },
  });
}
