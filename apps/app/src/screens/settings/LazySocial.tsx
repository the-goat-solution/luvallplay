// What Settings imports for Social's part (blocked people, the safety
// contact): its code, words and data are fetched only for someone with a
// club that has Social on, so the Profile chunk carries none of it.
import { lazy, Suspense } from "react";
import { useAnySocialClub } from "../../hooks.tsx";

const SocialSettings = lazy(() => import("./Social.tsx").then((m) => ({ default: m.SocialSettings })));

export function LazySocialSettings() {
  if (!useAnySocialClub()) return null;
  return (
    <Suspense fallback={null}>
      <SocialSettings />
    </Suspense>
  );
}
