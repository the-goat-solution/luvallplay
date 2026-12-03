// Which tiers the Player tab's ladder shows (RankLadder in RankCard.tsx), and which items its kit bag strip shows.
// Plain functions, so tests/rank-ladder.test.ts can check them without a screen.

/** Tiers shown either side of the person's own. */
export const LADDER_REACH = 2;
/** At an end of the ladder (just started, or on top): this many on the one side there is. */
export const LADDER_END_REACH = 3;

/**
 * The [from, to) slice of `count` tiers to show around `at` (the person's own tier; -1 for none): two above and two
 * below; on the first tier the next three; on the top tier the three below; with no tier of their own, the first few.
 */
export function ladderWindow(count: number, at: number): [number, number] {
  if (count <= 0) return [0, 0];
  if (at < 0) return [0, Math.min(count, LADDER_END_REACH + 1)];
  if (at === 0) return [0, Math.min(count, LADDER_END_REACH + 1)];
  if (at >= count - 1) return [Math.max(0, count - 1 - LADDER_END_REACH), count];
  return [Math.max(0, at - LADDER_REACH), Math.min(count, at + LADDER_REACH + 1)];
}

/**
 * The kit bag strip: every item earned (indexes 0…earned), then the next KIT_AHEAD to collect; the rest of the
 * ladder ahead is folded into a "+N" at the tail. `more` is that N (0 near the top).
 */
export const KIT_AHEAD = 3;
export function kitStrip(earned: number, ladderLength: number): { shown: number[]; more: number } {
  const last = Math.min(ladderLength - 1, earned + KIT_AHEAD);
  const shown = Array.from({ length: last + 1 }, (_, i) => i);
  return { shown, more: Math.max(0, ladderLength - 1 - last) };
}
