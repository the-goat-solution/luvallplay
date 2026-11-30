// What the Arena imports for its "Shared to your club feed" line: the line's
// code (and Social's words and data) is fetched only when the club shown has
// Social on, so the Arena's chunk carries none of it for everyone else.
import { lazy, Suspense } from "react";
import { useCurrentClub } from "../../hooks.tsx";

const SharedToFeed = lazy(() => import("./SharedToFeed.tsx").then((m) => ({ default: m.SharedToFeed })));

export function LazySharedToFeed() {
  if (!useCurrentClub().config?.modules.includes("social")) return null;
  return (
    <Suspense fallback={null}>
      <SharedToFeed />
    </Suspense>
  );
}
