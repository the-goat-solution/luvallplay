// What Home imports to place the Club feed card: FeedPreview, fetched only
// for someone with a club that has Social on (its config lists the module),
// so Home's own chunk carries none of Social's code or words and nobody
// else ever downloads them (the first screen's budget, scripts/check-budget.mjs).
// The card leads the club's area, so while its code arrives its place is
// kept (a plain block of its usual height): the calendar under it doesn't jump.
import { lazy, Suspense, type ComponentProps } from "react";
import { useAnySocialClub } from "../../hooks.tsx";
import type { FeedPreview as Card } from "./FeedPreview.tsx";

const FeedPreview = lazy(() => import("./FeedPreview.tsx").then((m) => ({ default: m.FeedPreview })));

export function LazyFeedPreview(props: ComponentProps<typeof Card>) {
  if (!useAnySocialClub()) return null;
  return (
    <Suspense fallback={<div className="card skeleton feed-skeleton" data-rows={props.limit ?? 3} aria-hidden="true" />}>
      <FeedPreview {...props} />
    </Suspense>
  );
}
