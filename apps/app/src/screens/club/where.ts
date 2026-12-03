// Where the person is, for sorting clubs by distance. Asked for only when they press the button (and again on a later
// visit once they have), kept in memory only, never stored and never sent: distances are worked out on the device
// (lib/club-search.ts). What is remembered is only that they asked.
import { useCallback, useEffect, useState } from "react";
import { storage } from "../../app.ts";
import { askPosition } from "../../lib/native/where.ts";
import type { Position } from "../../lib/club-search.ts";

export type WhereState = "off" | "finding" | "on" | "denied" | "failed";

/** The last answer, for as long as the app is open: coming back to the search doesn't ask again. */
let held: Position | null = null;
const REMEMBER = "nearby";

export function useWhere() {
  const supported = typeof navigator !== "undefined" && "geolocation" in navigator;
  const [position, setPosition] = useState<Position | null>(held);
  const [state, setState] = useState<WhereState>(held ? "on" : "off");

  const find = useCallback(() => {
    if (!supported) return;
    setState("finding");
    void askPosition().then((answer) => {
      if (typeof answer === "string") {
        // Refused: don't ask again on the next visit.
        if (answer === "denied") storage.remove(REMEMBER);
        setState(answer);
        return;
      }
      held = answer;
      storage.set(REMEMBER, "1");
      setPosition(held);
      setState("on");
    });
  }, [supported]);

  const stop = useCallback(() => {
    held = null;
    storage.remove(REMEMBER);
    setPosition(null);
    setState("off");
  }, []);

  useEffect(() => {
    if (!held && storage.get(REMEMBER) === "1") find();
  }, [find]);

  return { supported, position, state, find, stop };
}
