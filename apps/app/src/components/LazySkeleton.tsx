// The page skeletons (components/Skeleton.tsx) for the router and Home, which are on the first screen: their own
// small chunk, fetched as the router loads (router.tsx). Never suspends (a suspension would climb to the shell's
// Suspense and show its mark over the page): nothing until the chunk is here, then the skeleton, which keeps its
// own wait. `now`: at once (the router has waited already).
import { useEffect, useReducer } from "react";

type Skeletons = typeof import("./Skeleton.tsx");
let mod: Skeletons | null = null;
let loading: Promise<Skeletons | void> | null = null;
const waiting = new Set<() => void>();

/** Fetches the skeletons' chunk once (again after a failure, at the next need). */
export function loadSkeleton(): Promise<Skeletons | void> {
  loading ??= import("./Skeleton.tsx").then(
    (m) => {
      mod = m;
      for (const draw of waiting) draw();
    },
    () => void (loading = null),
  );
  return loading;
}

export function PageSkeleton(props: { now?: boolean }) {
  const [, draw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (mod) return;
    waiting.add(draw);
    void loadSkeleton();
    return () => void waiting.delete(draw);
  }, []);
  return mod ? <mod.PageSkeleton {...props} /> : null;
}
