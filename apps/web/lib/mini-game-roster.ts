import { ROUNDS, type Match, type Pair } from "./mini-game";

// Tiers are internal: they only steer the draw and are never sent to the
// browser. Only import this file from server code (API routes).
// Two tiers: every pair is one tier 1 player with one tier 2 player, drawn
// again for every round.
type Tier = 1 | 2;

const ROSTER: { name: string; tier: Tier }[] = [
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

/** Player names only, in a neutral (alphabetical) order. */
export const PLAYER_NAMES = ROSTER.map((p) => p.name).sort((a, b) => a.localeCompare(b, "vi"));

/** For tests: the tier of a player in the roster. */
export function tierOf(name: string): Tier | undefined {
  return ROSTER.find((p) => p.name === name)?.tier;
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
 * A random way to give every tier 1 player a tier 2 partner they haven't had
 * yet, or null if there is none. (After k rounds each player still has
 * 8 - k partners left and the same holds for everyone, so one always exists
 * while k < 8.)
 */
function freshPartners(highs: string[], lows: string[], used: Set<string>): [string, string][] | null {
  const order = shuffle(highs);
  const taken = new Set<string>();
  const out: [string, string][] = [];
  const place = (i: number): boolean => {
    if (i === order.length) return true;
    for (const low of shuffle(lows)) {
      if (taken.has(low) || used.has(key(order[i], low))) continue;
      taken.add(low);
      out.push([order[i], low]);
      if (place(i + 1)) return true;
      taken.delete(low);
      out.pop();
    }
    return false;
  };
  return place(0) ? out : null;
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

export type RoundDrawInput = {
  /** Every game drawn so far tonight. */
  history: Match[];
  round: number;
};

/**
 * Draws one round: new partners for everyone (tier 1 + tier 2, nobody
 * partners anyone twice while that is possible) and which pairs play each
 * other, choosing among many random draws the one where players meet the
 * fewest opponents they have already played tonight.
 */
export function drawRound({ history, round }: RoundDrawInput, tries = 300): Match[] {
  const highs = ROSTER.filter((p) => p.tier === 1).map((p) => p.name);
  const lows = ROSTER.filter((p) => p.tier === 2).map((p) => p.name);
  if (highs.length !== lows.length) throw new Error("Tier 1 and tier 2 need the same number of players");
  if (highs.length % 2 !== 0) throw new Error("The roster needs an even number of pairs");

  const usedPartners = new Set<string>();
  const met = new Map<string, number>();
  for (const m of history) {
    usedPartners.add(key(...m.a));
    usedPartners.add(key(...m.b));
    for (const x of m.a) for (const y of m.b) met.set(key(x, y), (met.get(key(x, y)) ?? 0) + 1);
  }

  // Meeting someone again costs more the more often it has happened.
  const meetCost = (a: Pair, b: Pair) => {
    let cost = 0;
    for (const x of a) for (const y of b) cost += (met.get(key(x, y)) ?? 0) ** 2;
    return cost;
  };

  let best: { cost: number; games: [Pair, Pair][] } | null = null;
  for (let t = 0; t < tries; t++) {
    let pairs = freshPartners(highs, lows, usedPartners);
    let cost = 0;
    if (!pairs) {
      // More rounds than partners to go round: repeats can't be avoided, so
      // keep them few.
      const shuffledLows = shuffle(lows);
      pairs = shuffle(highs).map((h, i) => [h, shuffledLows[i]] as [string, string]);
      cost += 1000 * pairs.filter(([h, l]) => usedPartners.has(key(h, l))).length;
    }
    // Which pair plays which: the best of every way to put them on courts.
    const grouping = bestGrouping(shuffle(pairs), meetCost);
    cost += grouping.cost;
    if (!best || cost < best.cost) best = { cost, games: grouping.games };
    if (best.cost === 0) break;
  }
  // Randomise sides, and which partner is listed first, so the order gives nothing away.
  best!.games = shuffle(best!.games).map(([a, b]) => shuffle([shuffle(a) as Pair, shuffle(b) as Pair]) as [Pair, Pair]);

  const start = history.length;
  return best!.games.map(([a, b], i) => ({ id: `r${round}-${i + 1}`, round, number: start + i + 1, a, b }));
}

/**
 * A whole night drawn by the real tier rules, for preview mode: nothing is
 * saved. Every round is included so the page can show each one once the
 * round before it is finished, like the real game.
 */
export function previewNight(): Match[] {
  let matches: Match[] = [];
  for (let round = 1; round <= ROUNDS; round++) matches = [...matches, ...drawRound({ history: matches, round })];
  return matches;
}
