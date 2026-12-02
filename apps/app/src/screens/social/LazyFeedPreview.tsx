// What Home imports to place the Club feed card: FeedPreview, fetched only
// for someone with a club that has Social on (its config lists the module),
// so Home's own chunk carries none of Social's code or words and nobody
// else ever downloads them (the first screen's budget, scripts/check-budget.mjs).
// The card leads the club's area. While its code arrives its place is kept
// (a plain block of its usual height) only when this device already knows
// the person is in the club feed (Social's answer is in the cache): then the
// calendar under it doesn't jump. Otherwise nothing is held, so someone off
// Social, or suspended from it, never sees a gap open and close.
import { lazy, Suspense, type ComponentProps } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAnySocialClub, useWho } from "../../hooks.tsx";
import type { FeedPreview as Card } from "./FeedPreview.tsx";

const FeedPreview = lazy(() => import("./FeedPreview.tsx").then((m) => ({ default: m.FeedPreview })));

/** Social's answer as this device last had it (the same query key as screens/social/data.ts useSocialMe). */
function useKnownInFeed(): boolean {
  const who = useWho();
  const me = useQueryClient().getQueryData<{ access?: string; profile?: unknown; rulesCurrent?: boolean }>(["social", who, "me"]);
  return me?.access === "on" && !!me.profile && me.rulesCurrent !== false;
}

export function LazyFeedPreview(props: ComponentProps<typeof Card>) {
  const social = useAnySocialClub();
  const known = useKnownInFeed();
  if (!social) return null;
  return (
    <Suspense fallback={known ? <div className="card skeleton feed-skeleton" data-rows={props.limit ?? 3} aria-hidden="true" /> : null}>
      <FeedPreview {...props} />
    </Suspense>
  );
}
