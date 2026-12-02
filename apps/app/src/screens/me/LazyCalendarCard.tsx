// What Home imports to place the Play calendar card: the card itself (PlayCalendar.tsx, its week strip, rows, actions
// and styles) is a chunk of its own, fetched beside Home's (router.tsx starts both at once), so Home's own chunk stays
// small (the first screen's budget, scripts/check-budget.mjs) and the card is normally there with Home's first frame.
// If it isn't yet, its place is kept at the card's usual height (a still block), so nothing under it moves.
import { lazy, Suspense, type ComponentProps } from "react";
import type { CalendarCard as Card } from "./PlayCalendar.tsx";

/** The card's chunk (router.tsx fetches it with Home's). */
export const loadCalendarCard = () => import("./PlayCalendar.tsx");
const CalendarCard = lazy(() => loadCalendarCard().then((m) => ({ default: m.CalendarCard })));

export function LazyCalendarCard(props: ComponentProps<typeof Card>) {
  return (
    <Suspense fallback={<div className="card skeleton cal-skeleton" data-empty={props.rows.length === 0 ? "" : undefined} aria-hidden="true" />}>
      <CalendarCard {...props} />
    </Suspense>
  );
}
