// The Mexicano pairing function (3-week build sheet item 2.6): who partners
// whom, who plays whom, on which court, and who sits out, in ONE round, made
// from the table after the round before.
//
// Pure and deterministic: the same players, courts, earlier rounds, table and
// seed always give the same round. Sport-neutral. It plans a single round
// because Mexicano cannot be planned ahead: round N + 1 depends on how round N
// was scored. The caller (lib/rotation/store.ts) asks for the next round only
// once the previous one is done, and stores the answer in the same rows an
// Americano night uses (event -> rounds -> matches).
//
// The classic Mexicano rules:
//   - Round 1 is seeded: by `levels` when given (strongest first), otherwise
//     a shuffle that depends only on the seed.
//   - From round 2 the players are ranked by the table (standings.ts), best
//     first, and cut into groups of four: 1st to 4th on court 1, 5th to 8th on
//     court 2, and so on.
//   - Within a group the strongest pairs with the weakest: 1st + 4th against
//     2nd + 3rd. That keeps each match close.
//   - Two people who partnered in the round just played don't partner again
//     when the group has a fair alternative: 1st + 3rd against 2nd + 4th, then
//     1st + 2nd against 3rd + 4th (the first of these that avoids a repeat,
//     fewest earlier partnerships first). Within any group of four at least
//     two of the three ways to split it avoid a repeat, so there always is one.
//   - More players than four to a court: the rest sit out. Whoever has sat out
//     least sits out next, never two rounds running while someone else could
//     take the turn, so sit-outs differ by at most one. Standings play no part
//     in who sits out.
//   - Players level on the table (the same rank) are ordered by a hash of the
//     seed, the round and the player, so a tie is never settled by who was
//     picked first, yet the same night always comes out the same.
import { courtsInUse } from "./rules.ts";
import { scheduleProblem, type PlayerId, type ScheduleError, type ScheduleMatch, type ScheduleRound } from "./schedule.ts";

export type MexicanoInput<P extends PlayerId = PlayerId> = {
  /** Everyone in the night, in the order they were picked. */
  players: readonly P[];
  courts: number;
  /** The rounds already planned, in order, round 1 first. The new round is the next one. */
  previous: readonly ScheduleRound<P>[];
  /** The table after the previous round (core `standings`): best first, `rank` shared by players level. Required from round 2. */
  standings?: readonly { player: P; rank: number }[];
  /** Round 1 only: a strength for some players (a level or a rating); higher plays on the first court. Players without one come after those with one. */
  levels?: ReadonlyMap<P, number>;
  /** Any number or string; the same seed gives the same round. Default 1. */
  seed?: number | string;
};

export type MexicanoError = ScheduleError | "standings_required";

/** What is wrong with the request, or null. Round 2 on needs the table. */
export function mexicanoProblem(input: Pick<MexicanoInput, "players" | "courts" | "previous" | "standings">): MexicanoError | null {
  const base = scheduleProblem({ players: input.players, courts: input.courts, rounds: input.previous.length + 1 });
  if (base) return base;
  if (input.previous.length > 0 && !input.standings) return "standings_required";
  return null;
}

function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  // One more mix so that near-identical strings (player 1, player 2) land far apart.
  h ^= h >>> 16;
  h = Math.imul(h, 0x45d9f3b) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

const pairKey = (x: PlayerId, y: PlayerId): string => (String(x) < String(y) ? `${x}|${y}` : `${y}|${x}`);

/** The three ways to split a group of four (best first by standing) into two pairs, the classic one first. */
const SPLITS: readonly (readonly [readonly [number, number], readonly [number, number]])[] = [
  [[0, 3], [1, 2]],
  [[0, 2], [1, 3]],
  [[0, 1], [2, 3]],
];

/** The next round of a Mexicano night. Throws a RangeError when the request is not valid (see `mexicanoProblem`). */
export function planMexicanoRound<P extends PlayerId>(input: MexicanoInput<P>): ScheduleRound<P> {
  const problem = mexicanoProblem(input);
  if (problem) throw new RangeError(`Mexicano round: ${problem}`);
  const { players, previous } = input;
  const round = previous.length + 1;
  const seed = String(input.seed ?? 1);
  const tie = new Map(players.map((p) => [p, hash(`${seed}|${round}|${String(p)}`)]));
  const index = new Map(players.map((p, i) => [p, i]));
  const k = courtsInUse(players.length, input.courts);

  // Who sits out: the ones who have sat out least; not the ones who sat out last round while others could.
  const byes = new Map<P, number>(players.map((p) => [p, 0]));
  for (const r of previous) for (const p of r.byes) byes.set(p, (byes.get(p) ?? 0) + 1);
  const lastByes = new Set<P>(previous.length > 0 ? previous[previous.length - 1].byes : []);
  const sitting = players.length - 4 * k;
  const order = [...players].sort((x, y) => byes.get(x)! - byes.get(y)! || Number(lastByes.has(x)) - Number(lastByes.has(y)) || tie.get(x)! - tie.get(y)! || index.get(x)! - index.get(y)!);
  const sitOut = new Set(order.slice(0, sitting));
  const sitters = players.filter((p) => sitOut.has(p));

  // Who is ranked where.
  const playing = players.filter((p) => !sitOut.has(p));
  let ranked: P[];
  if (round === 1) {
    const level = (p: P) => input.levels?.get(p);
    ranked = [...playing].sort((x, y) => {
      const lx = level(x);
      const ly = level(y);
      if (lx !== undefined && ly !== undefined && lx !== ly) return ly - lx;
      if ((lx === undefined) !== (ly === undefined)) return lx === undefined ? 1 : -1;
      return tie.get(x)! - tie.get(y)! || index.get(x)! - index.get(y)!;
    });
  } else {
    const rank = new Map<P, number>(input.standings!.map((s) => [s.player, s.rank]));
    const at = (p: P) => rank.get(p) ?? Number.POSITIVE_INFINITY;
    ranked = [...playing].sort((x, y) => at(x) - at(y) || tie.get(x)! - tie.get(y)! || index.get(x)! - index.get(y)!);
  }

  // Who partnered whom, last round and over the night.
  const lastPartners = new Set<string>();
  const partnered = new Map<string, number>();
  previous.forEach((r, i) => {
    for (const m of r.matches) {
      for (const pair of [m.a, m.b]) {
        const key = pairKey(pair[0], pair[1]);
        partnered.set(key, (partnered.get(key) ?? 0) + 1);
        if (i === previous.length - 1) lastPartners.add(key);
      }
    }
  });

  const matches: ScheduleMatch<P>[] = [];
  for (let c = 0; c < k; c++) {
    const g = ranked.slice(c * 4, c * 4 + 4);
    const cost = (split: (typeof SPLITS)[number]) => {
      const pairs = split.map(([x, y]) => pairKey(g[x], g[y]));
      return { immediate: pairs.filter((key) => lastPartners.has(key)).length, earlier: pairs.reduce((sum, key) => sum + (partnered.get(key) ?? 0), 0) };
    };
    let pick = 0;
    if (cost(SPLITS[0]).immediate > 0) {
      let best: { immediate: number; earlier: number } | null = null;
      for (let s = 1; s < SPLITS.length; s++) {
        const here = cost(SPLITS[s]);
        if (!best || here.immediate < best.immediate || (here.immediate === best.immediate && here.earlier < best.earlier)) {
          best = here;
          pick = s;
        }
      }
    }
    const [[a1, a2], [b1, b2]] = SPLITS[pick];
    matches.push({ court: c + 1, a: [g[a1], g[a2]], b: [g[b1], g[b2]] });
  }
  return { round, matches, byes: sitters };
}
