// Under the next play day (NextUp.tsx): "Directions", which opens its place in
// Apple Maps or Google Maps, and "Add to calendar": this one play day, or the
// club's whole schedule as a calendar subscription. The sheets behind them are
// in DaySheets.tsx, fetched when one is opened, and drawn after the hero card
// (DaySheet), not inside it: the card's colours are for its own buttons.
import { lazy, Suspense, type ReactNode } from "react";
import type { PlayDay } from "./data.ts";
import { usePlace } from "./parts.tsx";
import { Icon } from "../../components/Icon.tsx";

const MapChoice = lazy(() => import("./DaySheets.tsx").then((m) => ({ default: m.MapChoice })));
const CalendarChoice = lazy(() => import("./DaySheets.tsx").then((m) => ({ default: m.CalendarChoice })));

export type DaySheetKind = "map" | "calendar";

/** `children`: the other action of the day ("Can't make it"), in the same row, so the card has one row of actions, not two stacked. */
export function DayLinks({ day, onOpen, children }: { day: PlayDay; onOpen: (kind: DaySheetKind) => void; children?: ReactNode }) {
  const { t, webUrl } = usePlace();
  const place = day.location?.trim() || null;
  if (!place && !webUrl && !children) return null;
  return (
    <div className="actions next-up-links">
      {place && (
        <button type="button" className="button button-small" aria-haspopup="dialog" onClick={() => onOpen("map")}>
          <Icon name="pin" size={18} />
          {t("next_map")}
        </button>
      )}
      {webUrl && (
        <button type="button" className="button button-small" aria-haspopup="dialog" onClick={() => onOpen("calendar")}>
          <Icon name="calendar" size={18} />
          {t("next_calendar")}
        </button>
      )}
      {children}
    </div>
  );
}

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
