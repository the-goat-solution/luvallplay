import { myUpcomingPlayDays, requireScope } from "@/lib/api-v1";
import { clubBrand } from "@/lib/club";
import { playDaysIcs } from "@/lib/ics";

// Personal calendar feed of the player's upcoming play days. Calendar apps
// can't send headers, so the access key goes in ?token= (needs read:calendar).
export async function GET(request: Request) {
  const url = new URL(request.url);
  const c = await requireScope(request, "read:calendar", url.searchParams.get("token"));
  if (c instanceof Response) return c;
  const [days, brand] = await Promise.all([myUpcomingPlayDays(c), clubBrand()]);
  // Event ids stay what calendars already hold ("…@threewolves" for Three Wolves).
  const uidHost = brand.slug.replace(/-/g, "");
  const body = playDaysIcs({
    days,
    name: `${brand.shortName} play days`,
    prodId: `-//${brand.name}//Play days//EN`,
    summary: `Badminton · ${brand.shortName}`,
    uid: (d) => `${d.date}-${c.playerId}@${uidHost}`,
    refresh: true,
  });
  return new Response(body, {
    headers: { "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "no-store" },
  });
}
