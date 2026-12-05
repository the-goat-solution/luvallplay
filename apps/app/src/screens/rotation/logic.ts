// Rotating-partner nights: the few decisions the card makes that are not
// drawing. Pure, so they are tested without a browser (tests/rotation-logic.test.ts).
import type { RotationNight, RotationSummary } from "./data.ts";

/** A finished night is still the one to show for this many days after its date; after that the card has nothing to follow. */
export const FINISHED_SHOWN_DAYS = 7;

const DAY = 86_400_000;

/** Whole days from `playedOn` (YYYY-MM-DD) to `now`'s date, in the person's own calendar; never negative. */
export function daysSince(playedOn: string, now: Date): number {
  const [y, m, d] = playedOn.split("-").map(Number);
  const then = Date.UTC(y, (m || 1) - 1, d || 1);
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.max(0, Math.round((today - then) / DAY));
}

/**
 * The nights worth showing, the one to open first first: nights that are live
 * (newest first), then finished ones within `FINISHED_SHOWN_DAYS`. The server
 * sends newest first, so order is kept within each group.
 */
export function shownNights(events: readonly RotationSummary[], now: Date): RotationSummary[] {
  const live = events.filter((e) => e.status === "live");
  const recent = events.filter((e) => e.status === "finished" && daysSince(e.playedOn, now) <= FINISHED_SHOWN_DAYS);
  return [...live, ...recent];
}

/** The night to open: the one the person chose if it is still shown, else the first. */
export function chosenNight(shown: readonly RotationSummary[], pickedId: number | null): RotationSummary | null {
  return shown.find((e) => e.id === pickedId) ?? shown[0] ?? null;
}

/** Which sentence "my next match" is: the server says what the person plays; this says what to show. */
export type MineState = "next" | "sitting_out" | "waiting" | "finished" | "not_playing";

export function mineState(night: Pick<RotationNight, "status" | "me">): MineState {
  if (!night.me) return "not_playing";
  if (night.status === "finished") return "finished";
  if (night.me.next) return "next";
  if (night.me.sittingOut) return "sitting_out";
  return "waiting";
}

/** The points of a table row with its sign: +4, 0, -3. */
export const signed = (n: number): string => (n > 0 ? `+${n}` : String(n));

/** King of the Court: the sentence for how a player got to their court (null when there is nothing to say: round 1, coming back from sitting out, other formats). */
export function moveKey(next: { move: "up" | "down" | "stay" | null; court: number }): "mine_move_up" | "mine_move_down" | "mine_move_stay_top" | "mine_move_stay_bottom" | null {
  if (next.move === "up") return "mine_move_up";
  if (next.move === "down") return "mine_move_down";
  if (next.move === "stay") return next.court === 1 ? "mine_move_stay_top" : "mine_move_stay_bottom";
  return null;
}
