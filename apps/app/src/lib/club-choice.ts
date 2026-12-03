// A club chosen for one place of the new navigation (lib/nav-flag.ts), kept on this device: Compete's club, the club
// Me's stats are for. Each place keeps its own, so choosing in one never changes another, and nothing changes it but
// the person (no fallback is ever written back). Which club a place then shows is lib/nav.ts spaceClub's rule.
import { useSyncExternalStore } from "react";
import { storage } from "../app.ts";

export type ChoiceArea = "compete" | "stats";

const listeners = new Set<() => void>();
const key = (area: ChoiceArea) => `choice.${area}`;

export function setClubChoice(area: ChoiceArea, slug: string): void {
  if (storage.get(key(area)) === slug) return;
  storage.set(key(area), slug);
  for (const l of listeners) l();
}

/** The slug chosen for this place, or null. */
export function useClubChoice(area: ChoiceArea): string | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => storage.get(key(area)),
  );
}

