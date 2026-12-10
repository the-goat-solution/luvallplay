// The sheets behind the next play day's "···" (NextUp.tsx): "Directions", which opens its place in Apple Maps or
// Google Maps, and "Add to calendar": this one play day, or the club's whole schedule as a calendar subscription.
// They are in DaySheets.tsx, fetched when one is opened, and drawn after the hero card (DaySheet), not inside it:
// the card's colours are for its own buttons.
import { lazy, Suspense } from "react";
import type { PlayDay } from "./data.ts";
import { usePlace } from "./parts.tsx";

const MapChoice = lazy(() => import("./DaySheets.tsx").then((m) => ({ default: m.MapChoice })));
const CalendarChoice = lazy(() => import("./DaySheets.tsx").then((m) => ({ default: m.CalendarChoice })));

export type DaySheetKind = "map" | "calendar";

export function DaySheet({ kind, day, onClose }: { kind: DaySheetKind | null; day: PlayDay | null; onClose: () => void }) {
  const { webUrl } = usePlace();
  const place = day?.location?.trim() || null;
  if (!kind || !day) return null;
  return (
    <Suspense fallback={null}>
      {kind === "map" && place && <MapChoice place={place} onClose={onClose} />}
      {kind === "calendar" && webUrl && <CalendarChoice day={day} webUrl={webUrl} onClose={onClose} />}
    </Suspense>
  );
}
