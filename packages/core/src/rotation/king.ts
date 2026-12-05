// The King of the Court pairing function (3-week build sheet item 2.7): who is
// on which court, who partners whom and who sits out, in ONE round, made from
// how the round before was scored. Pure and deterministic (the same players,
// courts, earlier rounds and seed always give the same round) and sport-neutral.
//
// King of the Court, as this club runs it:
//   - The courts are ranked. Court 1 is the "King" court (the top); the highest
//     numbered court in use is the bottom.
//   - Every round, every court plays ONE game (doubles, four to a court, played
//     to the night's points per match, like every other rotation format).
//   - The winners of a court move UP one court; the winners of the top court
//     stay on it. The losers move DOWN one court; the losers of the bottom court
//     stay on it. So every court ends up with four players again: the winners
//     from the court below and the losers from the court above (on the top court,
//     the winners of courts 1 and 2; on the bottom court, the losers of the
//     last two courts).
//   - The four who meet on a court are then paired again, by the club's rule:
//     FRESH PARTNERS EVERY ROUND (the default, and the only rule built). Of the
//     three ways to split four players into two pairs, the one that repeats the
//     fewest partners from the round just played wins; then the fewest partners
//     repeated over the night; then the fewest repeated opponents; a seeded
//     hash settles what is left. The other common rule, "keep the winners
//     together and split the losers", needs a stored setting and is not built.
//   - A drawn game still has to send two players up and two down. It is settled
//     for the side whose two players have scored more points so far tonight
//     (before this game); if that is level too, by a seeded coin that depends
//     only on the seed, the round and the court.
//   - More players than four to a court: the rest wait (a "bye" is recorded, as
//     in every format). Whoever has waited fewest times plays; players who sat
//     out last round play first when others are level (the longest-waiting come
//     on), so waits differ by at most one over the night. Someone who comes on
//     takes the place of someone who steps off: the court place of a player who
//     steps off is taken over, so the movement rule above stays exact for
//     everybody who plays two rounds running.
//   - Round 1 is seeded: by `levels` when given (strongest on the King court),
//     otherwise by a shuffle that depends only on the seed.
//   - The night ends after the planned rounds, or when the admin ends it (the
//     time limit is the admin's call). The final standing (`kingStandings`) is
//     by the court a player reached (the one they would play on next, after
//     their last game: winners moved up, losers down), then points scored,
//     then wins, then point difference; players level on all of those share a
//     rank and are listed in the event's own player order. Someone who never
//     played is placed after everyone who did.
//
// Singles: the rotation tables hold two on a side (rotation_match_players, two
// per side), so King of the Court is doubles only, like Americano and Mexicano.
//
// The caller (lib/rotation/store.ts) asks for the next round only once the
// previous one is done and stores the answer in the same rows the other
// formats use (event -> rounds -> matches). Social results never move ratings.
import { courtsInUse } from "./rules.ts";
import { scheduleProblem, type PlayerId, type ScheduleError, type ScheduleMatch, type ScheduleRound } from "./schedule.ts";
import { standings, type StandingRow } from "./standings.ts";

/** A match with its two side scores (null until it is scored). */
export type KingMatch<P extends PlayerId = PlayerId> = ScheduleMatch<P> & { scoreA: number | null; scoreB: number | null };
export type KingRound<P extends PlayerId = PlayerId> = { round: number; matches: KingMatch<P>[]; byes: P[] };

export type KingInput<P extends PlayerId = PlayerId> = {
  /** Everyone in the night, in the order they were picked. */
  players: readonly P[];
  courts: number;
  /** The rounds already played, in order, round 1 first, every match scored. The new round is the next one. */
  previous: readonly KingRound<P>[];
  /** Round 1 only: a strength for some players (a level or a rating); higher starts on the King court. Players without one come after those with one. */
  levels?: ReadonlyMap<P, number>;
  /** Any number or string; the same seed gives the same round. Default 1. */
  seed?: number | string;
};

export type KingError = ScheduleError | "scores_required";

/** What is wrong with the request, or null. Round 2 on needs every earlier match scored. */
export function kingProblem(input: Pick<KingInput, "players" | "courts" | "previous">): KingError | null {
  const base = scheduleProblem({ players: input.players, courts: input.courts, rounds: input.previous.length + 1 });
  if (base) return base;
  for (const r of input.previous) for (const m of r.matches) if (m.scoreA === null || m.scoreB === null) return "scores_required";
  return null;
}

function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x45d9f3b) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

const pairKey = (x: PlayerId, y: PlayerId): string => (String(x) < String(y) ? `${x}|${y}` : `${y}|${x}`);

/** The court a player plays on next: up one for a winner (the top court stays), down one for a loser (the bottom court stays). `courts` is how many are in use. */
export function kingNextCourt(court: number, won: boolean, courts: number): number {
  return won ? Math.max(1, court - 1) : Math.min(courts, court + 1);
}

/** Which way a player moves after a game: "up", "down", or "stay" (a winner on the top court, a loser on the bottom one). */
export function kingMove(court: number, won: boolean, courts: number): "up" | "down" | "stay" {
  const next = kingNextCourt(court, won, courts);
  return next < court ? "up" : next > court ? "down" : "stay";
}

/**
 * Who won a scored match: "a" or "b". A draw goes to the side whose two players
 * have scored more points before this match (`before`), then to a seeded coin
 * (round and court). Null while the match has no score.
 */
export function kingWinner<P extends PlayerId>(m: KingMatch<P>, round: number, before: (p: P) => number, seed: number | string = 1): "a" | "b" | null {
  if (m.scoreA === null || m.scoreB === null) return null;
  if (m.scoreA !== m.scoreB) return m.scoreA > m.scoreB ? "a" : "b";
  const a = before(m.a[0]) + before(m.a[1]);
  const b = before(m.b[0]) + before(m.b[1]);
  if (a !== b) return a > b ? "a" : "b";
  return hash(`${String(seed)}|coin|${round}|${m.court}`) % 2 === 0 ? "a" : "b";
}

/** Each match of a round with the winners and losers, in court order, given the points everyone had scored before it. */
function resolveRound<P extends PlayerId>(r: KingRound<P>, before: ReadonlyMap<P, number>, seed: number | string) {
  return r.matches.map((m) => {
    const side = kingWinner(m, r.round, (p) => before.get(p) ?? 0, seed);
    if (!side) return { court: m.court, winners: null, losers: null };
    return { court: m.court, winners: side === "a" ? m.a : m.b, losers: side === "a" ? m.b : m.a };
  });
}

/** Adds a round's scored points to a running total per player. */
function addPoints<P extends PlayerId>(total: Map<P, number>, r: KingRound<P>): void {
  for (const m of r.matches) {
    if (m.scoreA === null || m.scoreB === null) continue;
    for (const p of m.a) total.set(p, (total.get(p) ?? 0) + m.scoreA);
    for (const p of m.b) total.set(p, (total.get(p) ?? 0) + m.scoreB);
  }
}

/** The three ways to split a group of four into two pairs. */
const SPLITS: readonly (readonly [readonly [number, number], readonly [number, number]])[] = [
  [[0, 3], [1, 2]],
  [[0, 2], [1, 3]],
  [[0, 1], [2, 3]],
];

/** The next round of a King of the Court night. Throws a RangeError when the request is not valid (see `kingProblem`). */
export function planKingRound<P extends PlayerId>(input: KingInput<P>): ScheduleRound<P> {
  const problem = kingProblem(input);
  if (problem) throw new RangeError(`King of the Court round: ${problem}`);
  const { players, previous } = input;
  const round = previous.length + 1;
  const seed = String(input.seed ?? 1);
  const tie = new Map(players.map((p) => [p, hash(`${seed}|${round}|${String(p)}`)]));
  const index = new Map(players.map((p, i) => [p, i]));
  const k = courtsInUse(players.length, input.courts);

  // Who waits: the ones who have waited fewest times; of those, the ones who did not wait last round (the longest-waiting come on first).
  const byes = new Map<P, number>(players.map((p) => [p, 0]));
  for (const r of previous) for (const p of r.byes) byes.set(p, (byes.get(p) ?? 0) + 1);
  const lastByes = new Set<P>(previous.length > 0 ? previous[previous.length - 1].byes : []);
  const waiting = players.length - 4 * k;
  const order = [...players].sort((x, y) => byes.get(x)! - byes.get(y)! || Number(lastByes.has(x)) - Number(lastByes.has(y)) || tie.get(x)! - tie.get(y)! || index.get(x)! - index.get(y)!);
  const sitOut = new Set(order.slice(0, waiting));
  const sitters = players.filter((p) => sitOut.has(p));
  const playing = players.filter((p) => !sitOut.has(p));

  // Who is on which court (groups[c] = the four on court c + 1).
  const groups: P[][] = Array.from({ length: k }, () => []);
  if (round === 1) {
    const level = (p: P) => input.levels?.get(p);
    const ranked = [...playing].sort((x, y) => {
      const lx = level(x);
      const ly = level(y);
      if (lx !== undefined && ly !== undefined && lx !== ly) return ly - lx;
      if ((lx === undefined) !== (ly === undefined)) return lx === undefined ? 1 : -1;
      return tie.get(x)! - tie.get(y)! || index.get(x)! - index.get(y)!;
    });
    ranked.forEach((p, i) => groups[Math.floor(i / 4)].push(p));
  } else {
    const last = previous[previous.length - 1];
    const before = new Map<P, number>();
    for (const r of previous.slice(0, -1)) addPoints(before, r);
    const lastCourt = new Map<P, number>();
    const target = new Map<P, number>();
    for (const r of resolveRound(last, before, seed)) {
      const m = last.matches.find((x) => x.court === r.court)!;
      for (const p of [...m.a, ...m.b]) lastCourt.set(p, r.court);
      for (const p of r.winners!) target.set(p, kingNextCourt(r.court, true, k));
      for (const p of r.losers!) target.set(p, kingNextCourt(r.court, false, k));
    }
    // Players who step off leave their court place to a player who comes on (the longest-waiting come on; who gets which place is a seeded draw).
    const stay = playing.filter((p) => target.has(p));
    const coming = playing.filter((p) => !target.has(p)).sort((x, y) => tie.get(x)! - tie.get(y)! || index.get(x)! - index.get(y)!);
    const free = players
      .filter((p) => sitOut.has(p) && target.has(p))
      .map((p) => ({ court: target.get(p)!, key: tie.get(p)!, i: index.get(p)! }))
      .sort((x, y) => x.court - y.court || x.key - y.key || x.i - y.i);
    for (const p of stay) groups[target.get(p)! - 1].push(p);
    coming.forEach((p, i) => groups[free[i].court - 1].push(p));
    // Inside a court the order is by where each player came from, so a split can be judged against it: winners from below, then losers from above.
    for (const g of groups) g.sort((x, y) => (lastCourt.get(y) ?? 0) - (lastCourt.get(x) ?? 0) || tie.get(x)! - tie.get(y)! || index.get(x)! - index.get(y)!);
  }

  // Who partnered and played whom, last round and over the night.
  const lastPartners = new Set<string>();
  const partnered = new Map<string, number>();
  const opposed = new Map<string, number>();
  previous.forEach((r, i) => {
    for (const m of r.matches) {
      for (const pair of [m.a, m.b]) {
        const key = pairKey(pair[0], pair[1]);
        partnered.set(key, (partnered.get(key) ?? 0) + 1);
        if (i === previous.length - 1) lastPartners.add(key);
      }
      for (const x of m.a) for (const y of m.b) opposed.set(pairKey(x, y), (opposed.get(pairKey(x, y)) ?? 0) + 1);
    }
  });

  const matches: ScheduleMatch<P>[] = [];
  groups.forEach((g, c) => {
    let pick = 0;
    if (round > 1) {
      const cost = (s: number) => {
        const [[a1, a2], [b1, b2]] = SPLITS[s];
        const pairs = [pairKey(g[a1], g[a2]), pairKey(g[b1], g[b2])];
        const meet = [g[a1], g[a2]].flatMap((x) => [g[b1], g[b2]].map((y) => opposed.get(pairKey(x, y)) ?? 0));
        return [
          pairs.filter((key) => lastPartners.has(key)).length,
          pairs.reduce((sum, key) => sum + (partnered.get(key) ?? 0), 0),
          meet.reduce((sum, n) => sum + n, 0),
          hash(`${seed}|${round}|${c + 1}|${s}`),
        ];
      };
      let best: number[] | null = null;
      for (let s = 0; s < SPLITS.length; s++) {
        const here = cost(s);
        if (!best) {
          best = here;
          pick = s;
          continue;
        }
        for (let i = 0; i < here.length; i++) {
          if (here[i] === best[i]) continue;
          if (here[i] < best[i]) {
            best = here;
            pick = s;
          }
          break;
        }
      }
    }
    const [[a1, a2], [b1, b2]] = SPLITS[pick];
    matches.push({ court: c + 1, a: [g[a1], g[a2]], b: [g[b1], g[b2]] });
  });
  return { round, matches, byes: sitters };
}

export type KingStandingRow<P extends PlayerId = PlayerId> = StandingRow<P> & {
  /** The court the player reached: where they would play next, after their last game. Null if they never played. 1 is the King court. */
  court: number | null;
};

/**
 * The table of a King of the Court night, best first: the court reached (the
 * King court first), then points scored, then wins, then point difference.
 * Players level on all four share a rank and are listed in the order they were
 * given. Only scored matches count. `seed` must be the night's seed: it settles
 * a drawn game the same way `planKingRound` does, so the court shown here is the
 * court the player is then given.
 */
export function kingStandings<P extends PlayerId>(players: readonly P[], courts: number, rounds: readonly KingRound<P>[], seed: number | string = 1): KingStandingRow<P>[] {
  const k = courtsInUse(players.length, courts);
  const reached = new Map<P, number>();
  const before = new Map<P, number>();
  for (const r of [...rounds].sort((x, y) => x.round - y.round)) {
    for (const res of resolveRound(r, before, seed)) {
      if (!res.winners || !res.losers) continue;
      for (const p of res.winners) reached.set(p, kingNextCourt(res.court, true, k));
      for (const p of res.losers) reached.set(p, kingNextCourt(res.court, false, k));
    }
    addPoints(before, r);
  }
  const table = standings(
    players,
    rounds.flatMap((r) => r.matches),
  );
  const order = new Map(players.map((p, i) => [p, i]));
  const list: KingStandingRow<P>[] = table.map((row) => ({ ...row, court: reached.get(row.player) ?? null }));
  const at = (r: KingStandingRow<P>) => r.court ?? Number.POSITIVE_INFINITY;
  list.sort((x, y) => at(x) - at(y) || y.pointsFor - x.pointsFor || y.wins - x.wins || y.diff - x.diff || order.get(x.player)! - order.get(y.player)!);
  let prev: KingStandingRow<P> | null = null;
  list.forEach((r, i) => {
    const level: boolean = prev !== null && at(prev) === at(r) && prev.pointsFor === r.pointsFor && prev.wins === r.wins && prev.diff === r.diff;
    r.rank = level && prev ? prev.rank : i + 1;
    prev = r;
  });
  return list;
}
