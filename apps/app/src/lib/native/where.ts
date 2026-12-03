// Asking where the phone is, for sorting clubs by distance (screens/club/where.ts).
//
// - iPhone (the store app): the shell's `Where` plugin (ShellViewController.swift) asks iOS. The web view's own
//   geolocation would put a second question after iOS's, naming "localhost".
// - Android (the store app) and a browser: navigator.geolocation, which asks once.
import { platform, plugin } from "./platform.ts";
import type { Position } from "../club-search.ts";

type WherePlugin = { get(): Promise<Position> };

/** Where they are, or why not: they refused, or the phone couldn't tell. */
export type WhereAnswer = Position | "denied" | "failed";

export function askPosition(
  web: Geolocation | undefined = globalThis.navigator?.geolocation,
  native: WherePlugin | undefined = plugin<WherePlugin>("Where"),
  os = platform(),
): Promise<WhereAnswer> {
  if (os === "ios" && native) {
    return native.get().then(
      ({ latitude, longitude }) => ({ latitude, longitude }),
      (error: { code?: string }) => (error?.code === "denied" ? "denied" : "failed"),
    );
  }
  return new Promise((resolve) => {
    if (!web) return resolve("failed");
    web.getCurrentPosition(
      ({ coords }) => resolve({ latitude: coords.latitude, longitude: coords.longitude }),
      (error) => resolve(error.code === 1 ? "denied" : "failed"),
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 600_000 },
    );
  });
}
