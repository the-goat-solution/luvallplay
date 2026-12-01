// What Settings imports for Social's part (blocked people, the safety
// contact): its code, words and data are fetched only for someone with a
// club that has Social or the Marketplace on, so the Profile chunk carries
// none of it. Blocked people shows with either (a block made on a listing is
// undone here too); the safety contact is Social's.
import { lazy, Suspense } from "react";
import { useAnyClubWith } from "../../hooks.tsx";

const SocialSettings = lazy(() => import("./Social.tsx").then((m) => ({ default: m.SocialSettings })));

export function LazySocialSettings() {
  const social = useAnyClubWith("social");
  const market = useAnyClubWith("marketplace");
  if (!social && !market) return null;
  return (
    <Suspense fallback={null}>
      <SocialSettings market={market} />
    </Suspense>
  );
}
