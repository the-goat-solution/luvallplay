// Reactions on a post (build sheet item C8a): a small fixed set, kudos first. Pure: no I/O. The server and the
// players' app both read this, so they agree on the set, its order and what an unknown word means.
//
// One reaction per person per post (the social_kudos row, migration 0065): giving another type changes that row,
// taking it back deletes it. `kudos` is the default and the first: every row stored before 0065 is kudos, an app that
// sends no type gives kudos, and the post's `kudos` count stays the number of ALL reactions (an older app shows it as
// its one heart).
//
// Words, not pictures: each type is drawn with an icon of the app's own set (apps/app/src/screens/social/reactions.ts), never an
// emoji (build sheet, Community track: "No new colours, no emoji"), and always has a name a screen reader says.

/** Every type, in the order the picker shows them. Add at the end; never rename or remove one (rows store the word). */
export const REACTIONS = ["kudos", "well_played", "fire", "brilliant", "funny"] as const;

export type Reaction = (typeof REACTIONS)[number];

/** What a post gets when nothing says which (a tap on the button, an older app). */
export const DEFAULT_REACTION: Reaction = "kudos";

export function isReaction(x: unknown): x is Reaction {
  return typeof x === "string" && (REACTIONS as readonly string[]).includes(x);
}

/** A stored or received word as a type: anything unknown (a newer server's type) reads as kudos, never as an error. */
export function readReaction(x: unknown): Reaction {
  return isReaction(x) ? x : DEFAULT_REACTION;
}

/** Counts per type (a server's `reactions`), only known types with a count above zero; unknown words add to kudos. */
export function reactionCounts(raw: unknown): Partial<Record<Reaction, number>> {
  const out: Partial<Record<Reaction, number>> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const n = typeof v === "number" && Number.isFinite(v) ? Math.floor(v) : 0;
    if (n <= 0) continue;
    const type = readReaction(k);
    out[type] = (out[type] ?? 0) + n;
  }
  return out;
}

/**
 * The types to draw beside the line under a post, most given first (ties in the picker's order), at most `max`.
 * Nothing given per type (an older server): kudos alone when `total` is above zero.
 */
export function topReactions(counts: Partial<Record<Reaction, number>> | undefined, total: number, max = 3): Reaction[] {
  const given = REACTIONS.filter((r) => (counts?.[r] ?? 0) > 0);
  if (given.length === 0) return total > 0 ? [DEFAULT_REACTION] : [];
  return [...given].sort((a, b) => (counts![b] ?? 0) - (counts![a] ?? 0) || REACTIONS.indexOf(a) - REACTIONS.indexOf(b)).slice(0, max);
}

/**
 * A post's counts after the reader's own reaction changes from `from` to `to` (either may be null: none), as the app
 * shows it before the server answers. The total moves only when one is added or taken back, never on a change of type.
 */
export function withMyReaction(
  state: { kudos: number; reactions?: Partial<Record<Reaction, number>> },
  from: Reaction | null,
  to: Reaction | null,
): { kudos: number; reactions: Partial<Record<Reaction, number>> } {
  const reactions: Partial<Record<Reaction, number>> = { ...(state.reactions ?? (state.kudos > 0 ? { [DEFAULT_REACTION]: state.kudos } : {})) };
  if (from) reactions[from] = Math.max(0, (reactions[from] ?? 0) - 1);
  if (to) reactions[to] = (reactions[to] ?? 0) + 1;
  for (const r of REACTIONS) if (!reactions[r]) delete reactions[r];
  const kudos = Math.max(0, state.kudos + (to && !from ? 1 : 0) - (from && !to ? 1 : 0));
  return { kudos, reactions };
}
