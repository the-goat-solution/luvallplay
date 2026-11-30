// What Home imports to place the Club feed card: FeedPreview, fetched only
// for someone with a club that has Social on (its config lists the module),
// so Home's own chunk carries none of Social's code or words and nobody
// else ever downloads them (the first screen's budget, scripts/check-budget.mjs).
import { lazy, Suspense, type ComponentProps } from "react";
import { useClubConfigs, useClubs } from "../../hooks.tsx";
import type { FeedPreview as Card } from "./FeedPreview.tsx";

const FeedPreview = lazy(() => import("./FeedPreview.tsx").then((m) => ({ default: m.FeedPreview })));

export function LazyFeedPreview(props: ComponentProps<typeof Card>) {
  const clubs = useClubs().data?.clubs ?? null;
  const configs = useClubConfigs(clubs);
  if (!configs.some((c) => !!c?.modules.includes("social"))) return null;
  return (
    <Suspense fallback={null}>
      <FeedPreview {...props} />
    </Suspense>
  );
}
