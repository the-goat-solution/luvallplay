// What My profile imports for "My listings": the row's code and words are
// fetched only for someone with a club that has the Marketplace on.
import { lazy, Suspense } from "react";
import { useAnyClubWith } from "../../hooks.tsx";

const MarketEntry = lazy(() => import("./Entry.tsx").then((m) => ({ default: m.MarketEntry })));

export function LazyMarketEntry() {
  if (!useAnyClubWith("marketplace")) return null;
  return (
    <Suspense fallback={null}>
      <MarketEntry />
    </Suspense>
  );
}
