// The Americano schedule generator (3-week build sheet item 2.3): who partners
// whom, who plays whom, on which court, and who sits out, in every round.
//
// Pure and deterministic: the same players, courts, rounds and seed always give
// the same schedule. Sport-neutral. Any number of players from 4, any number of
// courts. Doubles, four to a court; when there are more players than four to a
// court the rest sit out, taking turns.
//
// What it optimises, in this order:
//   1. repeated partners (a pair partnering twice before every pair has had a go),
//   2. sit-outs shared as evenly as possible (and not back to back),
//   3. repeated opponents,
//   4. court use shared as evenly as possible.
//
// How: the "circle method" gives, for an even head count m, m - 1 rounds in
// which every pair of players is partnered exactly once (a perfect partner
// rotation). An odd count gets a phantom player: whoever is paired with the
// phantom sits that round out. When fewer than all pairs can play (more players
// than court places), the pairs that sit out are the ones that have sat out
// least. A schedule longer than m - 1 rounds starts a second cycle with the
// players relabelled so as to repeat as few partners as possible. Opponents are
// then matched round by round (exactly, when the round is small enough) and
// improved over the whole night; courts are handed out so each player sees a
// spread of them. Several seeded attempts are made and the best one kept.
import { courtsInUse, defaultRounds, ROTATION_LIMITS } from "./rules.ts";

export type PlayerId = string | number;

export type ScheduleInput<P extends PlayerId = PlayerId> = {
  players: readonly P[];
  courts: number;
  /** Defaults to `defaultRounds(players.length)`. */
  rounds?: number;
  /** Any number or string; the same seed gives the same schedule. Default 1. */
  seed?: number | string;
  /** How many seeded attempts to compare (default 6). */
  attempts?: number;
  /** Improvement steps per attempt (default scales with the number of players). */
  steps?: number;
};

export type ScheduleMatch<P extends PlayerId = PlayerId> = {
  /** 1-based. */
  court: number;
  a: [P, P];
  b: [P, P];
};

export type ScheduleRound<P extends PlayerId = PlayerId> = {
  /** 1-based. */
  round: number;
  matches: ScheduleMatch<P>[];
  /** Players sitting this round out. */
  byes: P[];
};

export type ScheduleStats = {
  rounds: number;
  courtsUsed: number;
  /** Times a pair partnered again after the first time, summed over pairs. 0 is a perfect rotation. */
  partnerRepeats: number;
  /** The most times any one pair partnered. */
  maxPartnerCount: number;
  /** Times a pair met as opponents again after the first time, summed over pairs. */
  opponentRepeats: number;
  /** The most times any one pair met as opponents. */
  maxOpponentCount: number;
  byesMin: number;
  byesMax: number;
  /** Players who sat out two rounds running, counted per occurrence. */
  backToBackByes: number;
  /** The biggest gap between how often one player and another used the same court. */
  courtSpread: number;
};

export type Schedule<P extends PlayerId = PlayerId> = { rounds: ScheduleRound<P>[]; stats: ScheduleStats };

// ── Seeded randomness ─────────────────────────────────────────────────────

function hashSeed(seed: number | string): number {
  const text = String(seed);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** mulberry32: small, fast, and the same everywhere. */
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled(n: number, rand: () => number): number[] {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ── The circle method ─────────────────────────────────────────────────────

/** m (even) players: m - 1 rounds of m / 2 pairs; every pair appears in exactly one round. */
export function circleRounds(m: number): [number, number][][] {
  const k = m - 1;
  const rounds: [number, number][][] = [];
  for (let r = 0; r < k; r++) {
    const pairs: [number, number][] = [[k, r]];
    for (let i = 1; i < m / 2; i++) pairs.push([(r + i) % k, (r - i + k) % k]);
    rounds.push(pairs);
  }
  return rounds;
}

// ── Working state (player indexes 0..n-1) ─────────────────────────────────

type Pair = [number, number];
type Quad = [Pair, Pair];
type Draft = { pairs: Pair[]; byes: number[] };

/** Best way to put pairs into twos (opposite sides of a court): fewest meetings so far. Exact up to 12 pairs, then greedy. */
function pairUp(pairs: Pair[], opp: Int16Array, n: number): Quad[] {
  const meet = (p: Pair, q: Pair) => opp[p[0] * n + q[0]] + opp[p[0] * n + q[1]] + opp[p[1] * n + q[0]] + opp[p[1] * n + q[1]];
  const count = pairs.length;
  if (count <= 12) {
    let best = Infinity;
    let bestPick: [number, number][] = [];
    const pick: [number, number][] = [];
    const used = new Array<boolean>(count).fill(false);
    const go = (cost: number) => {
      if (cost >= best) return;
      const i = used.indexOf(false);
      if (i === -1) {
        best = cost;
        bestPick = pick.slice();
        return;
      }
      used[i] = true;
      for (let j = i + 1; j < count; j++) {
        if (used[j]) continue;
        used[j] = true;
        pick.push([i, j]);
        go(cost + meet(pairs[i], pairs[j]));
        pick.pop();
        used[j] = false;
      }
      used[i] = false;
    };
    go(0);
    return bestPick.map(([i, j]) => [pairs[i], pairs[j]]);
  }
  const rest = pairs.slice();
  const out: Quad[] = [];
  while (rest.length > 0) {
    const p = rest.shift()!;
    let bj = 0;
    for (let j = 1; j < rest.length; j++) if (meet(p, rest[j]) < meet(p, rest[bj])) bj = j;
    out.push([p, rest.splice(bj, 1)[0]]);
  }
  return out;
}

function addOpp(opp: Int16Array, n: number, quads: Quad[], d: 1 | -1): void {
  for (const [p, q] of quads) {
    for (const x of p) {
      for (const y of q) {
        opp[x * n + y] += d;
        opp[y * n + x] += d;
      }
    }
  }
}

type Built = { rounds: ScheduleRound<number>[]; cost: number };

function build(n: number, courts: number, rounds: number, rand: () => number, steps: number): Built {
  const k = courtsInUse(n, courts);
  const m = n % 2 === 0 ? n : n + 1;
  const base = circleRounds(m);
  const partner = new Int16Array(n * n);
  const byeCount = new Int16Array(n);
  const lastBye = new Int16Array(n).fill(-9);
  const drafts: Draft[] = [];

  while (drafts.length < rounds) {
    // One cycle of m - 1 rounds under a fresh labelling; later cycles pick the labelling that repeats the fewest partners.
    const cycle = Math.min(m - 1, rounds - drafts.length);
    const candidates = drafts.length === 0 ? 1 : 8;
    let bestPerm: number[] = [];
    let bestRepeats = Infinity;
    for (let c = 0; c < candidates; c++) {
      const perm = shuffled(m, rand);
      let repeats = 0;
      for (const r of base) for (const [x, y] of r) {
        const px = perm[x];
        const py = perm[y];
        if (px < n && py < n) repeats += partner[px * n + py];
      }
      if (repeats < bestRepeats) {
        bestRepeats = repeats;
        bestPerm = perm;
      }
    }
    const order = shuffled(m - 1, rand).slice(0, cycle);
    for (const idx of order) {
      const r = drafts.length;
      let sit: number[] = [];
      const real: Pair[] = [];
      for (const [x, y] of base[idx]) {
        const px = bestPerm[x];
        const py = bestPerm[y];
        if (px >= n) sit.push(py);
        else if (py >= n) sit.push(px);
        else real.push([px, py]);
      }
      // Pairs that sit out: those that have sat out the least, and not back to back.
      const resting = real.length - 2 * k;
      if (resting > 0) {
        const key = (p: Pair) => (byeCount[p[0]] + byeCount[p[1]]) * 4 + (lastBye[p[0]] === r - 1 ? 1 : 0) + (lastBye[p[1]] === r - 1 ? 1 : 0) + rand() * 0.5;
        const keyed = real.map((p) => ({ p, k: key(p) })).sort((u, v) => u.k - v.k);
        for (const { p } of keyed.slice(0, resting)) sit = sit.concat(p);
        real.length = 0;
        for (const { p } of keyed.slice(resting)) real.push(p);
      }
      for (const s of sit) {
        byeCount[s] += 1;
        lastBye[s] = r;
      }
      for (const [x, y] of real) {
        partner[x * n + y] += 1;
        partner[y * n + x] += 1;
      }
      drafts.push({ pairs: real, byes: sit });
    }
  }

  // Opponents: pair the pairs of each round, then improve the whole night round by round.
  const opp = new Int16Array(n * n);
  const quads: Quad[][] = drafts.map(() => []);
  drafts.forEach((d, r) => {
    quads[r] = pairUp(d.pairs, opp, n);
    addOpp(opp, n, quads[r], 1);
  });
  for (let pass = 0; pass < 4; pass++) {
    let changed = false;
    for (const r of shuffled(drafts.length, rand)) {
      addOpp(opp, n, quads[r], -1);
      const next = pairUp(drafts[r].pairs, opp, n);
      const same = JSON.stringify(canonical(next)) === JSON.stringify(canonical(quads[r]));
      if (!same) changed = true;
      quads[r] = next;
      addOpp(opp, n, quads[r], 1);
    }
    if (!changed) break;
  }

  // Courts: each round, the courts that each match's players have used least.
  const used = new Int16Array(n * Math.max(k, 1));
  const out: ScheduleRound<number>[] = drafts.map((d, r) => {
    const q = quads[r];
    const assign = assignCourts(q, used, k);
    const matches: ScheduleMatch<number>[] = q.map(([a, b], i) => ({ court: assign[i] + 1, a: [a[0], a[1]], b: [b[0], b[1]] }));
    for (const mt of matches) for (const p of [...mt.a, ...mt.b]) used[p * k + (mt.court - 1)] += 1;
    matches.sort((u, v) => u.court - v.court);
    return { round: r + 1, matches, byes: d.byes.slice().sort((u, v) => u - v) };
  });
  const polished = polish(n, k, out, rand, steps);
  return { rounds: polished, cost: scheduleCost(n, k, polished) };
}

/**
 * Improves a schedule by swapping two players inside one round (who partners
 * whom, who plays whom, which court; or who sits out), keeping the swap when
 * the night gets no worse and, early on, now and then when it does (simulated
 * annealing). Partner repeats weigh much more than a lopsided sit-out list,
 * and that much more than opponent repeats, so a perfect partner rotation is
 * never given up; the best night seen is returned.
 */
function polish(n: number, k: number, rounds: ScheduleRound<number>[], rand: () => number, steps: number): ScheduleRound<number>[] {
  if (steps <= 0 || k === 0 || rounds.length === 0) return rounds;
  // slots[r][4 * match + 0..3]: a0 a1 b0 b1; match index = court - 1.
  const slots = rounds.map((r) => r.matches.flatMap((m) => [m.a[0], m.a[1], m.b[0], m.b[1]]));
  const partner = new Int16Array(n * n);
  const opp = new Int16Array(n * n);
  const court = new Int16Array(n * k);
  const tot = { p: 0, o: 0, c: 0 };
  const bump = (arr: Int16Array, idx: number, d: 1 | -1, key: "p" | "o" | "c") => {
    if (d === 1) {
      tot[key] += 2 * arr[idx] + 1;
      arr[idx] += 1;
    } else {
      arr[idx] -= 1;
      tot[key] -= 2 * arr[idx] + 1;
    }
  };
  const pairKey = (x: number, y: number) => (x < y ? x * n + y : y * n + x);
  const apply = (s: number[], d: 1 | -1) => {
    for (let mi = 0; mi < k; mi++) {
      const [a0, a1, b0, b1] = [s[4 * mi], s[4 * mi + 1], s[4 * mi + 2], s[4 * mi + 3]];
      bump(partner, pairKey(a0, a1), d, "p");
      bump(partner, pairKey(b0, b1), d, "p");
      for (const x of [a0, a1]) for (const y of [b0, b1]) bump(opp, pairKey(x, y), d, "o");
      for (const x of [a0, a1, b0, b1]) bump(court, x * k + mi, d, "c");
    }
  };
  for (const s of slots) apply(s, 1);
  // Who sits out: how unevenly they are shared, and how often someone sits two rounds running.
  const byes = rounds.map((r) => r.byes.slice());
  let spreadSq = 0;
  let backToBack = 0;
  const countByes = () => {
    const c = new Int16Array(n);
    let back = 0;
    byes.forEach((b, r) => {
      for (const p of b) {
        c[p] += 1;
        if (r > 0 && byes[r - 1].includes(p)) back += 1;
      }
    });
    let lo = Infinity;
    let hi = 0;
    for (let i = 0; i < n; i++) {
      lo = Math.min(lo, c[i]);
      hi = Math.max(hi, c[i]);
    }
    spreadSq = (hi - lo) ** 2;
    backToBack = back;
  };
  countByes();
  const trueCost = () => tot.p * 1e6 + spreadSq * 1e5 + backToBack * 1e4 + tot.o * 1e2 + tot.c;
  const searchCost = () => tot.p * 80 + spreadSq * 300 + backToBack * 20 + tot.o * 10 + tot.c;
  let best = trueCost();
  let bestSlots = slots.map((s) => s.slice());
  let bestByes = byes.map((b) => b.slice());
  const sitting = byes.map((b, r) => (b.length > 0 ? r : -1)).filter((r) => r >= 0);
  const t0 = 30;
  for (let step = 0; step < steps; step++) {
    const temp = Math.max(0.2, t0 * (1 - step / steps) ** 2);
    const r = Math.floor(rand() * slots.length);
    const s = slots[r];
    const before = searchCost();
    let undo: () => void;
    if (sitting.length > 0 && rand() < 0.25) {
      // Someone who sits out takes the place of someone who plays, and the other way round.
      const rr = sitting[Math.floor(rand() * sitting.length)];
      const sl = slots[rr];
      const bi = Math.floor(rand() * byes[rr].length);
      const si = Math.floor(rand() * sl.length);
      apply(sl, -1);
      [sl[si], byes[rr][bi]] = [byes[rr][bi], sl[si]];
      apply(sl, 1);
      countByes();
      undo = () => {
        apply(sl, -1);
        [sl[si], byes[rr][bi]] = [byes[rr][bi], sl[si]];
        apply(sl, 1);
        countByes();
      };
    } else {
      // Two different sides of 4k places (a side is two places), one place from each.
      const sides = k * 2;
      const si = Math.floor(rand() * sides);
      let sj = Math.floor(rand() * (sides - 1));
      if (sj >= si) sj += 1;
      const i = 2 * si + (rand() < 0.5 ? 0 : 1);
      const j = 2 * sj + (rand() < 0.5 ? 0 : 1);
      apply(s, -1);
      [s[i], s[j]] = [s[j], s[i]];
      apply(s, 1);
      undo = () => {
        apply(s, -1);
        [s[i], s[j]] = [s[j], s[i]];
        apply(s, 1);
      };
    }
    const delta = searchCost() - before;
    if (delta <= 0 || rand() < Math.exp(-delta / temp)) {
      const c = trueCost();
      if (c < best) {
        best = c;
        bestSlots = slots.map((q) => q.slice());
        bestByes = byes.map((b) => b.slice());
      }
    } else {
      undo();
    }
  }
  return rounds.map((r, ri) => ({
    ...r,
    byes: bestByes[ri].slice().sort((u, v) => u - v),
    matches: r.matches.map((m, mi) => {
      const q = bestSlots[ri];
      return { court: m.court, a: [q[4 * mi], q[4 * mi + 1]] as [number, number], b: [q[4 * mi + 2], q[4 * mi + 3]] as [number, number] };
    }),
  }));
}

function canonical(quads: Quad[]): number[][][] {
  return quads
    .map(([p, q]) => [p.slice().sort((x, y) => x - y), q.slice().sort((x, y) => x - y)].sort((x, y) => x[0] - y[0]))
    .sort((x, y) => x[0][0] - y[0][0]);
}

/** A court (0-based) for each match: the assignment where its players have used those courts least. */
function assignCourts(quads: Quad[], used: Int16Array, k: number): number[] {
  const cost = (mi: number, court: number) => {
    let s = 0;
    for (const p of [...quads[mi][0], ...quads[mi][1]]) s += used[p * k + court] * 2 + 1;
    return s;
  };
  if (k <= 6) {
    let best = Infinity;
    let bestAssign: number[] = [];
    const cur: number[] = [];
    const taken = new Array<boolean>(k).fill(false);
    const go = (i: number, c: number) => {
      if (c >= best) return;
      if (i === k) {
        best = c;
        bestAssign = cur.slice();
        return;
      }
      for (let court = 0; court < k; court++) {
        if (taken[court]) continue;
        taken[court] = true;
        cur.push(court);
        go(i + 1, c + cost(i, court));
        cur.pop();
        taken[court] = false;
      }
    };
    go(0, 0);
    return bestAssign;
  }
  const taken = new Set<number>();
  return quads.map((_, i) => {
    let best = -1;
    for (let court = 0; court < k; court++) if (!taken.has(court) && (best === -1 || cost(i, court) < cost(i, best))) best = court;
    taken.add(best);
    return best;
  });
}

type Tally = { partner: Int16Array; opp: Int16Array; byes: Int16Array; court: Int16Array; backToBack: number };

function tally(n: number, k: number, rounds: ScheduleRound<number>[]): Tally {
  const t: Tally = { partner: new Int16Array(n * n), opp: new Int16Array(n * n), byes: new Int16Array(n), court: new Int16Array(n * Math.max(k, 1)), backToBack: 0 };
  let previous = new Set<number>();
  for (const r of rounds) {
    for (const m of r.matches) {
      t.partner[m.a[0] * n + m.a[1]] += 1;
      t.partner[m.b[0] * n + m.b[1]] += 1;
      for (const x of m.a) for (const y of m.b) t.opp[Math.min(x, y) * n + Math.max(x, y)] += 1;
      for (const p of [...m.a, ...m.b]) t.court[p * k + (m.court - 1)] += 1;
    }
    for (const b of r.byes) {
      t.byes[b] += 1;
      if (previous.has(b)) t.backToBack += 1;
    }
    previous = new Set(r.byes);
  }
  return t;
}

function scheduleCost(n: number, k: number, rounds: ScheduleRound<number>[]): number {
  const t = tally(n, k, rounds);
  let partnerSq = 0;
  let oppSq = 0;
  for (let x = 0; x < n; x++) {
    for (let y = x + 1; y < n; y++) {
      const p = t.partner[x * n + y] + t.partner[y * n + x];
      partnerSq += p * p;
      const o = t.opp[x * n + y];
      oppSq += o * o;
    }
  }
  let byeLo = Infinity;
  let byeHi = 0;
  for (let i = 0; i < n; i++) {
    byeLo = Math.min(byeLo, t.byes[i]);
    byeHi = Math.max(byeHi, t.byes[i]);
  }
  let courtSq = 0;
  for (const c of t.court) courtSq += c * c;
  return partnerSq * 1e6 + (byeHi - byeLo) ** 2 * 1e5 + t.backToBack * 1e4 + oppSq * 1e2 + courtSq;
}

/** The numbers worth showing about a schedule (and testing). */
export function scheduleStats<P extends PlayerId>(players: readonly P[], courts: number, rounds: readonly ScheduleRound<P>[]): ScheduleStats {
  const n = players.length;
  const k = courtsInUse(n, courts);
  const index = new Map(players.map((p, i) => [p, i]));
  const at = (p: P) => index.get(p) as number;
  const mapped: ScheduleRound<number>[] = rounds.map((r) => ({
    round: r.round,
    byes: r.byes.map(at),
    matches: r.matches.map((m) => ({ court: m.court, a: [at(m.a[0]), at(m.a[1])], b: [at(m.b[0]), at(m.b[1])] })),
  }));
  const t = tally(n, k, mapped);
  let partnerRepeats = 0;
  let maxPartnerCount = 0;
  let opponentRepeats = 0;
  let maxOpponentCount = 0;
  for (let x = 0; x < n; x++) {
    for (let y = x + 1; y < n; y++) {
      const p = t.partner[x * n + y] + t.partner[y * n + x];
      partnerRepeats += Math.max(0, p - 1);
      maxPartnerCount = Math.max(maxPartnerCount, p);
      const o = t.opp[x * n + y];
      opponentRepeats += Math.max(0, o - 1);
      maxOpponentCount = Math.max(maxOpponentCount, o);
    }
  }
  let byesMin = Infinity;
  let byesMax = 0;
  for (let i = 0; i < n; i++) {
    byesMin = Math.min(byesMin, t.byes[i]);
    byesMax = Math.max(byesMax, t.byes[i]);
  }
  let courtSpread = 0;
  for (let c = 0; c < k; c++) {
    let lo = Infinity;
    let hi = 0;
    for (let i = 0; i < n; i++) {
      lo = Math.min(lo, t.court[i * k + c]);
      hi = Math.max(hi, t.court[i * k + c]);
    }
    courtSpread = Math.max(courtSpread, hi - lo);
  }
  return { rounds: rounds.length, courtsUsed: k, partnerRepeats, maxPartnerCount, opponentRepeats, maxOpponentCount, byesMin: n ? byesMin : 0, byesMax, backToBackByes: t.backToBack, courtSpread };
}

export type ScheduleError = "players_invalid" | "players_duplicate" | "courts_invalid" | "rounds_invalid";

/** Why an input can't be scheduled, or null. */
export function scheduleProblem(input: Pick<ScheduleInput, "players" | "courts" | "rounds">): ScheduleError | null {
  const L = ROTATION_LIMITS;
  const n = input.players.length;
  if (n < L.minPlayers || n > L.maxPlayers) return "players_invalid";
  if (new Set(input.players).size !== n) return "players_duplicate";
  if (!Number.isInteger(input.courts) || input.courts < L.minCourts || input.courts > L.maxCourts) return "courts_invalid";
  if (input.rounds !== undefined && (!Number.isInteger(input.rounds) || input.rounds < L.minRounds || input.rounds > L.maxRounds)) return "rounds_invalid";
  return null;
}

/**
 * The schedule for a night. Throws RangeError for an input `scheduleProblem`
 * names (check first); never for a valid one.
 */
export function generateSchedule<P extends PlayerId>(input: ScheduleInput<P>): Schedule<P> {
  const problem = scheduleProblem(input);
  if (problem) throw new RangeError(problem);
  const { players, courts } = input;
  const n = players.length;
  const rounds = input.rounds ?? defaultRounds(n);
  const attempts = Math.max(1, input.attempts ?? (n > 16 ? 3 : 6));
  const steps = Math.max(0, input.steps ?? Math.min(30000, 6000 + 1000 * n));
  const base = hashSeed(input.seed ?? 1);
  let best: Built | null = null;
  for (let a = 0; a < attempts; a++) {
    const built = build(n, courts, rounds, prng((base + Math.imul(a + 1, 0x9e3779b1)) >>> 0), steps);
    if (!best || built.cost < best.cost) best = built;
  }
  const out: ScheduleRound<P>[] = best!.rounds.map((r) => ({
    round: r.round,
    byes: r.byes.map((i) => players[i]),
    matches: r.matches.map((m) => ({ court: m.court, a: [players[m.a[0]], players[m.a[1]]], b: [players[m.b[0]], players[m.b[1]]] })),
  }));
  return { rounds: out, stats: scheduleStats(players, courts, out) };
}
