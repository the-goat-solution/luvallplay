// What the club page imports to place the weekly recap: RecapCard, fetched only
// when the club page itself is opened, so the first screen carries none of its
// code, words or styles (the first screen's budget, scripts/check-budget.mjs).
// Nothing is held in its place while it arrives: the card is only there in the
// weeks a recap was posted, and a gap that closes again would make the page jump.
import { lazy, Suspense } from "react";

const RecapCard = lazy(() => import("./RecapCard.tsx"));

export function LazyRecapCard({ clubId, slug }: { clubId: number; slug: string }) {
  return (
    <Suspense fallback={null}>
      <RecapCard clubId={clubId} slug={slug} />
    </Suspense>
  );
}
