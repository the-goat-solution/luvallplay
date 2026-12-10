// What Home imports to place "Marketplace highlights": MarketPreview, fetched only for someone with a club that has
// the Marketplace on (its config lists the module), so Home's own chunk carries none of the Marketplace's code or
// words and nobody else ever downloads them (the first screen's budget, scripts/check-budget.mjs). Nothing is held
// while it arrives: with nothing listed the section isn't there at all (docs/design/app-restructure).
import { lazy, Suspense } from "react";
import { useAnyClubWith } from "../../hooks.tsx";

const MarketPreview = lazy(() => import("./Page.tsx").then((m) => m.loadMarketPreview()).then((m) => ({ default: m.MarketPreview })));

export function LazyMarketPreview() {
  if (!useAnyClubWith("marketplace")) return null;
  return (
    <Suspense fallback={null}>
      <MarketPreview />
    </Suspense>
  );
}
