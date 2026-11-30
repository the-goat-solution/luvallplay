import type { Match, Pair } from "./mini-game";

// The draw. Tiers are internal: they only steer the draw and are never sent
// to the browser. Only import this file from server code.
//
// Every round, pairs are one tier 1 player with one tier 2 player. When the
// tiers aren't the same size, the bigger tier's extra players pair with each
// other (taking turns). When the player count isn't a multiple of 4, the
// extra players sit the round out (taking turns: nobody sits out twice
// before everyone has once).
export type Tier = 1 | 2;
export type DrawPlayer = { name: string; tier: Tier };

/** Fewest players for a game of doubles. */
export const MIN_PLAYERS = 4;

/**
 * The 16 regulars and their tiers from before players came from the play
 * day's sign-ups. Still used when there is no mini game day to read from,
 * and to guess a tier for a player who played under one of these names.
 */
export const LEGACY_ROSTER: DrawPlayer[] = [
  { name: "Hòa", tier: 1 },
  { name: "Khoai Lang", tier: 1 },
  { name: "Sơn", tier: 1 },
  { name: "Huy", tier: 1 },
  { name: "Quang", tier: 1 },
  { name: "Timba", tier: 1 },
  { name: "Hùng", tier: 1 },
  { name: "Tố Anh", tier: 1 },
  { name: "Jason", tier: 2 },
  { name: "Hiếu", tier: 2 },
  { name: "Ly", tier: 2 },
  { name: "Uyên", tier: 2 },
  { name: "Trang", tier: 2 },
  { name: "Gia Minh", tier: 2 },
  { name: "Tú", tier: 2 },
  { name: "Kelcee", tier: 2 },
];

export const byName = (a: string, b: string) => a.localeCompare(b, "vi");

/** The legacy list's names, in a neutral (alphabetical) order. */
export const PLAYER_NAMES = LEGACY_ROSTER.map((p) => p.name).sort(byName);

/** A legacy regular's tier, matched on the name (any case). */
export function legacyTierOf(name: string): Tier | undefined {
  const n = name.trim().toLowerCase();
  return LEGACY_ROSTER.find((p) => p.name.toLowerCase() === n)?.tier;
}

/** How a round works out for this many players. */
export function roundPlan(players: number): { gamesPerRound: number; sittingOut: number } {
  const gamesPerRound = Math.floor(players / 4);
  return { gamesPerRound, sittingOut: players - gamesPerRound * 4 };
}

function shuffle<T>(items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const key = (x: string, y: string) => (x < y ? `${x}\u0000${y}` : `${y}\u0000${x}`);

/**
 * A random way to pair every one of `left` with one of `right` (or, with
 * right = null, `left` among themselves) using no pair in `used`; null if
 * there is none.
 */
function freshPairs(left: string[], right: string[] | null, used: Set<string>): Pair[] | null {
  const out: Pair[] = [];
  if (right) {
    const taken = new Set<string>();
    const order = shuffle(left);
    const place = (i: number): boolean => {
      if (i === order.length) return true;
      for (const r of shuffle(right)) {
        if (taken.has(r) || used.has(key(order[i], r))) continue;
        taken.add(r);
        out.push([order[i], r]);
        if (place(i + 1)) return true;
        taken.delete(r);
        out.pop();
      }
      return false;
    };
    return place(0) ? out : null;
  }
  const place = (rest: string[]): boolean => {
    if (rest.length === 0) return true;
    const [first, ...others] = rest;
    for (const mate of shuffle(others)) {
      if (used.has(key(first, mate))) continue;
      out.push([first, mate]);
      if (place(others.filter((o) => o !== mate))) return true;
      out.pop();
    }
    return false;
  };
  return place(shuffle(left)) ? out : null;
}

/** Any pairing, ignoring past partners (when no fresh one exists). */
function anyPairs(left: string[], right: string[] | null): Pair[] {
  if (right) {
    const r = shuffle(right);
    return shuffle(left).map((l, i) => [l, r[i]] as Pair);
  }
  const s = shuffle(left);
  const out: Pair[] = [];
  for (let i = 0; i + 1 < s.length; i += 2) out.push([s[i], s[i + 1]]);
  return out;
}

/**
 * Splits the pairs into games with the lowest total cost, trying every way
 * (105 for 8 pairs). The first pair plays one of the others; the rest are
 * split the same way.
 */
function bestGrouping(pairs: Pair[], cost: (a: Pair, b: Pair) => number): { cost: number; games: [Pair, Pair][] } {
  if (pairs.length === 0) return { cost: 0, games: [] };
  const [first, ...rest] = pairs;
  let best: { cost: number; games: [Pair, Pair][] } | null = null;
  for (let i = 0; i < rest.length; i++) {
    const sub = bestGrouping([...rest.slice(0, i), ...rest.slice(i + 1)], cost);
    const total = cost(first, rest[i]) + sub.cost;
    if (!best || total < best.cost) best = { cost: total, games: [[first, rest[i]], ...sub.games] };
  }
  return best!;
}

/**
 * Who sits this round out: those who have sat out least so far, and among
 * them, so the tiers left playing are as even as possible.
 */
function chooseSitOuts(players: DrawPlayer[], count: number, satOut: Map<string, number>): Set<string> {
  const out = new Set<string>();
  if (count <= 0) return out;
  const left = { 1: players.filter((p) => p.tier === 1).length, 2: players.filter((p) => p.tier === 2).length };
  const pool = shuffle(players).sort((a, b) => (satOut.get(a.name) ?? 0) - (satOut.get(b.name) ?? 0));
  while (out.size < count) {
    const least = Math.min(...pool.filter((p) => !out.has(p.name)).map((p) => satOut.get(p.name) ?? 0));
    const candidates = pool.filter((p) => !out.has(p.name) && (satOut.get(p.name) ?? 0) === least);
    // From the bigger tier when there's a choice, so cross-tier pairs stay possible.
    const bigger: Tier = left[1] >= left[2] ? 1 : 2;
    const pick = candidates.find((p) => p.tier === bigger) ?? candidates[0];
    out.add(pick.name);
    left[pick.tier]--;
  }
  return out;
}

export type RoundDrawInput = {
  /** Everyone in tonight's round robin, with their tier. */
  players: DrawPlayer[];
  /** Every game drawn so far tonight. */
  history: Match[];
  round: number;
};

/**
 * Draws one round: who sits out (if anyone), new partners for everyone else
 * (tier 1 + tier 2, nobody partnering anyone twice while that is possible),
 * and which pairs play each other, choosing among many random draws the one
 * where players meet the fewest opponents they have already played tonight.
 */
export function drawRound({ players, history, round }: RoundDrawInput, tries?: number): Match[] {
  if (players.length < MIN_PLAYERS) throw new Error(`A round robin needs at least ${MIN_PLAYERS} players`);
  if (new Set(players.map((p) => p.name)).size !== players.length) throw new Error("Player names must be different");
  const { gamesPerRound, sittingOut } = roundPlan(players.length);

  const usedPartners = new Set<string>();
  const met = new Map<string, number>();
  const sameTier = new Map<string, number>();
  const played = new Map<string, number>();
  const tierOf = new Map(players.map((p) => [p.name, p.tier]));
  for (const m of history) {
    for (const pair of [m.a, m.b]) {
      usedPartners.add(key(...pair));
      if (tierOf.get(pair[0]) === tierOf.get(pair[1])) for (const n of pair) sameTier.set(n, (sameTier.get(n) ?? 0) + 1);
    }
    for (const n of [...m.a, ...m.b]) played.set(n, (played.get(n) ?? 0) + 1);
    for (const x of m.a) for (const y of m.b) met.set(key(x, y), (met.get(key(x, y)) ?? 0) + 1);
  }
  const roundsSoFar = new Set(history.map((m) => m.round)).size;
  const satOut = new Map(players.map((p) => [p.name, roundsSoFar - (played.get(p.name) ?? 0)]));

  // Meeting someone again costs more the more often it has happened.
  const meetCost = (a: Pair, b: Pair) => {
    let cost = 0;
    for (const x of a) for (const y of b) cost += (met.get(key(x, y)) ?? 0) ** 2;
    return cost;
  };

  const sitting = chooseSitOuts(players, sittingOut, satOut);
  const active = players.filter((p) => !sitting.has(p.name));
  const highs = active.filter((p) => p.tier === 1).map((p) => p.name);
  const lows = active.filter((p) => p.tier === 2).map((p) => p.name);
  const crossCount = Math.min(highs.length, lows.length);
  const [smaller, bigger] = highs.length <= lows.length ? [highs, lows] : [lows, highs];
  const budget = tries ?? (gamesPerRound > 4 ? 120 : 300);

  let best: { cost: number; games: [Pair, Pair][] } | null = null;
  for (let t = 0; t < budget; t++) {
    let cost = 0;
    // Which of the bigger tier pair within their tier this round: the ones
    // who have done it least, so it goes round.
    const ordered = shuffle(bigger).sort((a, b) => (sameTier.get(a) ?? 0) - (sameTier.get(b) ?? 0));
    const extras = t === 0 ? ordered.slice(0, bigger.length - crossCount) : shuffle(bigger).slice(0, bigger.length - crossCount);
    for (const n of extras) cost += 20 * (sameTier.get(n) ?? 0);
    const crossers = bigger.filter((n) => !extras.includes(n));

    let cross = freshPairs(smaller, crossers, usedPartners);
    if (!cross) {
      cross = anyPairs(smaller, crossers);
      cost += 1000 * cross.filter((p) => usedPartners.has(key(...p))).length;
    }
    let within = freshPairs(extras, null, usedPartners);
    if (!within) {
      within = anyPairs(extras, null);
      cost += 1000 * within.filter((p) => usedPartners.has(key(...p))).length;
    }
    const grouping = bestGrouping(shuffle([...cross, ...within]), meetCost);
    cost += grouping.cost;
    if (!best || cost < best.cost) best = { cost, games: grouping.games };
    if (best.cost === 0) break;
  }
  // Randomise sides, and which partner is listed first, so the order gives nothing away.
  const games = shuffle(best!.games).map(([a, b]) => shuffle([shuffle(a) as Pair, shuffle(b) as Pair]) as [Pair, Pair]);

  const start = history.length;
  return games.map(([a, b], i) => ({ id: `r${round}-${i + 1}`, round, number: start + i + 1, a, b }));
}

/**
 * A whole night drawn by the real rules, for preview mode: nothing is saved.
 * Every round is included so the page can show each one once the round
 * before it is finished, like the real game.
 */
export function previewNight(players: DrawPlayer[], rounds: number): Match[] {
  let matches: Match[] = [];
  for (let round = 1; round <= rounds; round++) matches = [...matches, ...drawRound({ players, history: matches, round })];
  return matches;
}
