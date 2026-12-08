// What My profile imports for "How you play": the card's code and words are fetched with the profile screen, and
// never on the first screen (the app's first-screen budget, apps/app/scripts/check-budget.mjs).
import { lazy, Suspense } from "react";

const PlayingCard = lazy(() => import("./PlayingCard.tsx"));

export function LazyPlayingCard() {
  return (
    <Suspense fallback={null}>
      <PlayingCard />
    </Suspense>
  );
}
