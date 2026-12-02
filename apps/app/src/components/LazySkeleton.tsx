// The page skeletons (components/Skeleton.tsx) for the router and Home, which are on the first screen: their own
// small chunk, fetched once the shell is up (Shell.tsx), or when one is first needed. Until it is here the nearest
// Suspense shows (the shell's mark). `now`: at once (the router has waited already).
import { lazy } from "react";

export const loadSkeleton = () => import("./Skeleton.tsx");
export const PageSkeleton = lazy(loadSkeleton);
