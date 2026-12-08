// What Home imports to place the Play calendar card: the card itself (PlayCalendar.tsx, its week strip, rows, actions
// and styles) is a chunk of its own, fetched beside Home's (router.tsx waits for both), so Home's own chunk stays small
// (the first screen's budget, scripts/check-budget.mjs) and the card is drawn with Home's first frame: once its code
// is here it is used as it is, with no Suspense round (a lazy component's first render waits a tick even when its
// code has arrived). If it isn't yet, its place is kept at the card's usual height (a still block), so nothing under
// it moves.
import { lazy, Suspense, type ComponentProps } from "react";
import { usePrefs } from "../../hooks.tsx";
import type { CalendarCard as Card } from "./PlayCalendar.tsx";

let loaded: typeof Card | undefined;
/** The card's chunk (router.tsx fetches it with Home's). */
export const loadCalendarCard = () => import("./PlayCalendar.tsx").then((m) => ((loaded = m.CalendarCard), m));
const LazyCard = lazy(() => loadCalendarCard().then((m) => ({ default: m.CalendarCard })));

export function LazyCalendarCard(props: ComponentProps<typeof Card>) {
  const { calView } = usePrefs();
  const Here = loaded;
  if (Here) return <Here {...props} />;
  return (
    <Suspense fallback={<div className="card skeleton cal-skeleton" data-view={calView} data-empty={props.rows.length === 0 ? "" : undefined} aria-hidden="true" />}>
      <LazyCard {...props} />
    </Suspense>
  );
}
