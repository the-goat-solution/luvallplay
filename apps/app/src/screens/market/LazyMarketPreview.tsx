// What Home imports to place "From players": MarketPreview, fetched only for
// someone with a club that has the Marketplace on (its config lists the
// module), so Home's own chunk carries none of the Marketplace's code or
// words and nobody else ever downloads them (the first screen's budget,
// scripts/check-budget.mjs). It brings its own "Across Luvallplay" area, so
// without the Marketplace there is no area at all (docs/design/home-makeover.md §3.5).
import { lazy, Suspense } from "react";
import { HomeArea } from "../../components/HomeArea.tsx";
import { useAnyClubWith } from "../../hooks.tsx";

const MarketPreview = lazy(() => import("./Page.tsx").then((m) => m.loadMarketPreview()).then((m) => ({ default: m.MarketPreview })));

export function LazyMarketPreview() {
  if (!useAnyClubWith("marketplace")) return null;
  return (
    <Suspense fallback={null}>
      <MarketPreview Area={HomeArea} />
    </Suspense>
  );
}
