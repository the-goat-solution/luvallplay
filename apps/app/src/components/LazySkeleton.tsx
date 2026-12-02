// The page skeletons (components/Skeleton.tsx) for the router and Home, which are on the first screen: their own
// small chunk, fetched when one is first needed. Until it is here the nearest Suspense shows (the shell's mark):
// a skeleton only ever shows after a wait anyway. `now`: at once (the router has waited already).
import { lazy } from "react";

export const PageSkeleton = lazy(() => import("./Skeleton.tsx"));
