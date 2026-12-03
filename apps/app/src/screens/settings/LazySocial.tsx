// What Settings imports for Social's part (blocked people, the safety
// contact), as its own chunk so the Profile chunk carries none of it.
// "Report a safety concern" shows for every signed-in member: Arena notes,
// pair names and players' photos exist in every club, with or without
// Social. Blocked people shows with Social or the Marketplace (a block made
// on a listing is undone here too); Social.tsx decides that.
import { lazy, Suspense } from "react";
import { useAnyClubWith, useWho } from "../../hooks.tsx";

const SocialSettings = lazy(() => import("./Social.tsx").then((m) => ({ default: m.SocialSettings })));

export function LazySocialSettings() {
  const who = useWho();
  const market = useAnyClubWith("marketplace");
  if (!who) return null;
  return (
    <Suspense fallback={null}>
      <SocialSettings market={market} />
    </Suspense>
  );
}
