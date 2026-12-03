// An address of today's navigation opened with the new one (lib/nav-flag.ts): straight on to where its screen is now
// (lib/nav-v2.ts redirectV2), with the club it means: its ?club=, else the person's last club when that one has the
// screen's module, else the first club that does. Waits (draws nothing) until the clubs' modules are known, so it never
// lands on one club and then flips to another.
import { useEffect } from "react";
import { useLocation, useRouter } from "@tanstack/react-router";
import { useClubConfigs, useClubs, usePrefs } from "../hooks.tsx";
import { spaceClub } from "../lib/nav.ts";
import { redirectV2, type ClubPicker } from "../lib/nav-v2-moves.ts";

export default function Moved() {
  const { pathname, search, hash } = useLocation();
  const router = useRouter();
  const clubs = useClubs().data?.clubs ?? null;
  const configs = useClubConfigs(clubs);
  const { club: chosen } = usePrefs();
  let waiting = false;
  const pick: ClubPicker = (module, explicit) => {
    if (explicit) return explicit;
    if (!clubs) {
      waiting = true;
      return null;
    }
    const found = spaceClub(clubs, (c) => configs[clubs.indexOf(c)]?.modules ?? null, chosen, module);
    if (!found && configs.some((c) => c === null)) waiting = true;
    return found?.slug ?? null;
  };
  const to = redirectV2(pathname, search as Record<string, unknown>, hash, pick);
  const go = waiting ? null : to;
  useEffect(() => {
    if (go) void router.navigate({ href: go, replace: true });
  }, [go, router]);
  return null;
}
