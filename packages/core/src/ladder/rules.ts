// The pairs ladder and challenge matches (3-week build sheet item 2.8; module
// `polls`, whose recorded results it plays through): the pure rules.
//
// The model:
//   pair -> ladder position (1 is the top) -> challenge -> a game -> a result
// Two players of a club register as a standing PAIR (the partner says yes). The
// club's active pairs sit on one ranked LADDER. A pair may CHALLENGE a pair up
// to `maxReach` places above it. The challenged pair accepts, declines or lets
// it lapse. An accepted challenge becomes an ordinary open game of the four
// players, and its result is entered and validated through the existing result
// flow (match_results, item 1.5), so it moves ratings like any validated game.
// When that result is validated: if the challenger won, the two pairs swap
// places and the winners get `winBonus` ladder points.
//
// Ladder points are the ladder's own tally (the sum of the bonuses a pair has
// won in the current season). They are not Wolf Points and nothing here changes a
// rating: ratings read only the validated result itself.
//
// A pair away on holiday can PAUSE for up to `pauseMaxDays`, at most `pausesPerYear`
// times in `pauseWindowDays`: while paused nobody can challenge it and it cannot
// challenge, its place is kept and the nightly job leaves it alone; afterwards
// nobody can challenge it for `pauseGraceDays`. The club admin can END THE
// SEASON once a year: the final table is saved, points go back to zero, places
// are kept (the suggested date is `seasonEnd`; nothing ends a season by itself).
//
// Nobody can sit on a place by refusing to play: a challenge left unanswered
// lapses as a forfeit, and a pair may decline only `freeDeclines` challenges in
// `declineWindowDays` before a decline gives the challenger its place. Nobody
// can farm places either: a pair climbs without playing at most once in
// `forfeitCooldownDays`, and two pairs that just played wait
// `rematchCooldownDays` before challenging each other again.
//
// The numbers were chosen for small recreational clubs (mostly social doubles,
// one or two club nights a week, no chat: people arrange games in person) from
// how real squash, tennis, badminton and pickleball club ladders run. Each one,
// why, and what to revisit with data: docs/plans/pairs-ladder-rules.md. They
// are in one place so changing one is a one-line change.

export const LADDER_RULES = {
  /** A pair may challenge a pair at most this many places above it (the commonest club rule; keeps games roughly even). */
  maxReach: 3,
  /** The challenged pair has this many days to answer before the challenge lapses (always spans a club night). */
  respondDays: 7,
  /** After a challenge is accepted the pairs have this many days to play and enter the result, or it expires (nobody moves). Two club nights for four people. */
  playDays: 14,
  /** A pair that has not answered (or, once accepted, not played) is told once, when this many days or fewer are left before the deadline. */
  remindDays: 2,
  /** Ladder points a pair earns for winning a PLAYED challenge as the challenger. A forfeit or a given-up place earns none. Never a rating. */
  winBonus: 10,
  /**
   * A pair climbs WITHOUT PLAYING (a challenge that lapsed as a forfeit, or one
   * whose defender gave up the place by declining too often) at most once in
   * this many days. Stops a pair farming places from absent pairs, or from
   * friends who decline on purpose. Otherwise the challenge just ends and
   * nobody moves. (The name stays for the API's `rules`.)
   */
  forfeitCooldownDays: 30,
  /** After a pair declines, the same challenger may not challenge it again for this many days. */
  declineCooldownDays: 7,
  /** A pair may decline this many challenges in `declineWindowDays` at no cost (a holiday, an injury, a busy week). */
  freeDeclines: 1,
  /** The window free declines count in. A further decline in it gives the challenger the place (a swap, no points, not a win or a loss). */
  declineWindowDays: 30,
  /** After two pairs PLAY a challenge, neither may challenge the other again for this many days (no instant rematch: play other pairs). */
  rematchCooldownDays: 7,
  /** A pair may pause (a holiday, an injury) for at most this many days at a time. */
  pauseMaxDays: 21,
  /** A pair may start at most this many pauses in `pauseWindowDays` (rolling, counted by the same two players, not by pair id). */
  pausesPerYear: 2,
  /** The rolling window the pauses are counted in: 12 months. */
  pauseWindowDays: 365,
  /** After a pause ends (by its date, or early) nobody may challenge the pair for this many days. The pair itself may challenge at once. */
  pauseGraceDays: 3,
  /** The date the club's season is suggested to end each year (month 1-12, day). The admin ends the season by hand; nothing runs by itself. */
  seasonEnd: { month: 12, day: 1 },
  /** A club's ladder holds at most this many pairs (the database allows positions 1 to 200). */
  maxPairs: 200,
  /** A pair's optional name is 1 to this many characters (the database checks the same). */
  nameMax: 40,
} as const;

export const PAIR_STATUSES = ["pending", "active", "retired"] as const;
/** pending: the partner has not said yes yet; active: on the ladder; retired: left the ladder (declined, withdrawn, ended, or a player left the club). */
export type PairStatus = (typeof PAIR_STATUSES)[number];

export const CHALLENGE_STATUSES = ["pending", "accepted", "declined", "lapsed", "played", "expired", "cancelled"] as const;
/**
 * pending: waiting for the challenged pair; accepted: they said yes and a game
 * is waiting for its result; declined: they said no (`swapped` when it was past
 * their free declines and gave the challenger their place); lapsed: they never
 * answered (a forfeit win for the challenger if the cooldown allowed it);
 * played: the result was validated; expired: accepted but not played in time;
 * cancelled: the challenger withdrew it, or a pair left the ladder.
 */
export type ChallengeStatus = (typeof CHALLENGE_STATUSES)[number];

/** A challenge that is still going: it holds both its pairs (neither can be in another one). */
export const OPEN_CHALLENGE_STATUSES: readonly ChallengeStatus[] = ["pending", "accepted"];
export const isOpenChallenge = (s: string): boolean => (OPEN_CHALLENGE_STATUSES as readonly string[]).includes(s);

const DAY = 86_400_000;
const at = (from: Date | string | number, days: number): Date => new Date(new Date(from).getTime() + days * DAY);

/** When an unanswered challenge issued at `issuedAt` lapses. */
export const respondBy = (issuedAt: Date | string | number): Date => at(issuedAt, LADDER_RULES.respondDays);
/** When an accepted challenge accepted at `acceptedAt` expires if no result has been validated. */
export const playBy = (acceptedAt: Date | string | number): Date => at(acceptedAt, LADDER_RULES.playDays);

// ── Pairs ───────────────────────────────────────────────────────────────────

export type PairError = "same_player" | "bad_player" | "name_invalid";

/** Two people make a pair; the order is fixed (lower id first) so the same two people are always the same pair. */
export function normalisePair(a: number, b: number): { ok: true; a: number; b: number } | { ok: false; code: PairError } {
  if (!Number.isInteger(a) || !Number.isInteger(b) || a <= 0 || b <= 0) return { ok: false, code: "bad_player" };
  if (a === b) return { ok: false, code: "same_player" };
  return a < b ? { ok: true, a, b } : { ok: true, a: b, b: a };
}

/** A pair's optional name: trimmed, 1 to `nameMax` characters, or null for none. */
export function cleanPairName(raw: string | null | undefined): { ok: true; name: string | null } | { ok: false; code: PairError } {
  if (raw === null || raw === undefined) return { ok: true, name: null };
  const name = raw.replace(/\s+/g, " ").trim();
  if (name === "") return { ok: true, name: null };
  return [...name].length > LADDER_RULES.nameMax ? { ok: false, code: "name_invalid" } : { ok: true, name };
}

// ── Challenging ─────────────────────────────────────────────────────────────

export type ReachError = "not_above" | "too_far";

/** Whether the pair at `from` may challenge the pair at `to` (1 is the top): only a pair above, and no more than `maxReach` places. */
export function reachProblem(from: number, to: number): ReachError | null {
  if (!(to < from)) return "not_above";
  return from - to > LADDER_RULES.maxReach ? "too_far" : null;
}

/** The positions a pair at `from` may challenge, nearest first (the one just above, then up to maxReach). */
export function reachablePositions(from: number): number[] {
  const out: number[] = [];
  for (let d = 1; d <= LADDER_RULES.maxReach; d++) if (from - d >= 1) out.push(from - d);
  return out;
}

/** After a decline the same challenger waits `declineCooldownDays` to challenge that pair again. True when it still has to wait. */
export function inDeclineCooldown(declinedAt: Date | string | number | null, now: Date): boolean {
  return declinedAt !== null && now.getTime() < at(declinedAt, LADDER_RULES.declineCooldownDays).getTime();
}

/** After two pairs played a challenge (either way round), neither challenges the other for `rematchCooldownDays`. True when it still has to wait. */
export function inRematchCooldown(lastPlayedAt: Date | string | number | null, now: Date): boolean {
  return lastPlayedAt !== null && now.getTime() < at(lastPlayedAt, LADDER_RULES.rematchCooldownDays).getTime();
}

/** The start of the window a pair's declines are counted in (declines answered at or after it count). */
export const declineWindowStart = (now: Date): Date => at(now, -LADDER_RULES.declineWindowDays);

/**
 * What declining a challenge does, for a defender that has already declined
 * `declinesInWindow` challenges since `declineWindowStart(now)`:
 * - "free": within its free declines; nobody moves;
 * - "gives_place": past its free declines, so the challenger takes its place
 *   (a swap, no points, no win or loss). Not when the challenger already
 *   climbed without playing in the last `forfeitCooldownDays`, or no longer
 *   stands below it: then the decline just stands ("free").
 */
export function declineOutcome(o: { declinesInWindow: number; lastFreeClimbAt: Date | string | number | null; challengerBelow: boolean; now: Date }): "free" | "gives_place" {
  if (o.declinesInWindow < LADDER_RULES.freeDeclines || !o.challengerBelow) return "free";
  return lapseOutcome(o.lastFreeClimbAt, o.now) === "forfeit" ? "gives_place" : "free";
}

// ── Lapsing ─────────────────────────────────────────────────────────────────

/**
 * Whether the one reminder of a deadline is due: the deadline is still ahead
 * but at most `remindDays` away, nobody was reminded yet, and the window was
 * longer than the reminder's own (a challenge given 2 days or less in all has
 * nothing to warn about: the person was told the deadline when it started).
 * The store claims the reminder with the same test in one UPDATE, so a retried
 * or parallel run cannot send it twice; this is the rule it mirrors.
 */
export function reminderDue(o: { deadline: Date | string | number; startedAt: Date | string | number; remindedAt: Date | string | number | null; now: Date }): boolean {
  const window = LADDER_RULES.remindDays * 86_400_000;
  const deadline = new Date(o.deadline).getTime();
  const now = o.now.getTime();
  return o.remindedAt === null && deadline > now && deadline - now <= window && deadline - new Date(o.startedAt).getTime() > window;
}

/** A pending challenge is overdue once its answer window has passed. */
export const pendingOverdue = (respondByAt: Date | string | number, now: Date): boolean => now.getTime() >= new Date(respondByAt).getTime();
/** An accepted challenge is overdue once its play window has passed. */
export const acceptedOverdue = (playByAt: Date | string | number, now: Date): boolean => now.getTime() >= new Date(playByAt).getTime();

/**
 * What a challenge nobody answered becomes: a forfeit win for the challenger
 * (the pairs swap, no bonus points) unless the challenger already climbed
 * without playing (a forfeit, or a place a decline gave up) in the last
 * `forfeitCooldownDays`, in which case it just lapses and nobody moves.
 */
export function lapseOutcome(lastForfeitWinAt: Date | string | number | null, now: Date): "forfeit" | "void" {
  if (lastForfeitWinAt === null) return "forfeit";
  return now.getTime() >= at(lastForfeitWinAt, LADDER_RULES.forfeitCooldownDays).getTime() ? "forfeit" : "void";
}

// ── Winning ─────────────────────────────────────────────────────────────────

/** What a settled challenge changes: whether the two pairs swap places and how many ladder points the winner earns (a forfeit earns none). */
export function settlement(o: { challengerWon: boolean; forfeit: boolean }): { swap: boolean; bonus: number } {
  return { swap: o.challengerWon, bonus: o.challengerWon && !o.forfeit ? LADDER_RULES.winBonus : 0 };
}

/**
 * Which of the two pairs won a validated result. `winner` is the result's winning
 * side; `sides` say who was on each. A pair wins when both its players are on the winning side.
 * Null when the result does not line up with the two pairs (someone else played).
 */
export function winningPair(
  winner: "a" | "b",
  sides: { a: readonly number[]; b: readonly number[] },
  challenger: readonly [number, number],
  defender: readonly [number, number],
): "challenger" | "defender" | null {
  const on = (players: readonly number[], pair: readonly [number, number]) => players.length === 2 && pair.every((p) => players.includes(p));
  const w = sides[winner];
  if (on(w, challenger)) return "challenger";
  if (on(w, defender)) return "defender";
  return null;
}

/**
 * The ladder after the two pairs swap: `order` lists pair ids by position
 * (index 0 is position 1). When the challenger is no longer below the defender
 * (the ladder moved while they waited) nothing changes.
 */
export function swapPlaces<T>(order: readonly T[], challenger: T, defender: T): T[] {
  const out = [...order];
  const c = out.indexOf(challenger);
  const d = out.indexOf(defender);
  if (c === -1 || d === -1 || c <= d) return out;
  out[c] = defender;
  out[d] = challenger;
  return out;
}

/** The ladder after a pair leaves it: everyone below moves up one (positions stay 1..n with no gaps). */
export function closeGap<T>(order: readonly T[], leaving: T): T[] {
  return order.filter((x) => x !== leaving);
}

// ── Pausing (a holiday or an injury) ────────────────────────────────────────

export type PauseError = "bad_days" | "already_paused" | "has_accepted" | "limit";

/** A pause length is a whole number of days, 1 to `pauseMaxDays`. */
export const pauseDaysValid = (days: unknown): days is number => typeof days === "number" && Number.isInteger(days) && days >= 1 && days <= LADDER_RULES.pauseMaxDays;

/** When a pause started at `from` for `days` days ends. */
export const pauseEnd = (from: Date | string | number, days: number): Date => at(from, days);

/** When the pair may be challenged again after a pause that ended at `endedAt`. */
export const graceEnd = (endedAt: Date | string | number): Date => at(endedAt, LADDER_RULES.pauseGraceDays);

/** The start of the rolling window pauses are counted in (pauses started at or after it count). */
export const pauseWindowStart = (now: Date): Date => at(now, -LADDER_RULES.pauseWindowDays);

/** Whether a pair with this pause end date is paused now (the end instant itself is already back). */
export const isPaused = (pausedUntil: Date | string | number | null, now: Date): boolean => pausedUntil !== null && now.getTime() < new Date(pausedUntil).getTime();

/** Whether a pair is in its 3-day grace after a pause: it may not be challenged yet. */
export const inPauseGrace = (graceUntil: Date | string | number | null, now: Date): boolean => graceUntil !== null && now.getTime() < new Date(graceUntil).getTime();

/**
 * Whether a pair may start a pause now, or why not. `acceptedOpen`: it is in an
 * accepted challenge (a game arranged: finish or cancel it first). Pending
 * challenges do not block (they are cancelled, after the person confirms).
 * `startedInWindow`: pauses these two players started since `pauseWindowStart`.
 */
export function pauseProblem(o: { days: number; pausedUntil: Date | string | number | null; acceptedOpen: boolean; startedInWindow: number; now: Date }): PauseError | null {
  if (!pauseDaysValid(o.days)) return "bad_days";
  if (isPaused(o.pausedUntil, o.now)) return "already_paused";
  if (o.acceptedOpen) return "has_accepted";
  if (o.startedInWindow >= LADDER_RULES.pausesPerYear) return "limit";
  return null;
}

/** Why a pause stops the challenge from a pair to a pair, or null: the challenger is paused, the defender is paused, or the defender is in its grace days. */
export function pauseBlocksChallenge(o: { challengerPausedUntil: Date | string | number | null; defenderPausedUntil: Date | string | number | null; defenderGraceUntil: Date | string | number | null; now: Date }): "paused" | "defender_paused" | "defender_resting" | null {
  if (isPaused(o.challengerPausedUntil, o.now)) return "paused";
  if (isPaused(o.defenderPausedUntil, o.now)) return "defender_paused";
  if (inPauseGrace(o.defenderGraceUntil, o.now)) return "defender_resting";
  return null;
}

// ── Seasons ─────────────────────────────────────────────────────────────────

const pad2 = (n: number) => String(n).padStart(2, "0");
const daysIn = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

/** A "MM-DD" setting as month and day, or null when it is not a real calendar day (29 Feb is refused: it would not exist every year). */
export function parseSeasonEnd(raw: unknown): { month: number; day: number } | null {
  const m = typeof raw === "string" ? /^(\d{2})-(\d{2})$/.exec(raw) : null;
  if (!m) return null;
  const month = Number(m[1]);
  const day = Number(m[2]);
  return month >= 1 && month <= 12 && day >= 1 && day <= daysIn(2023, month) ? { month, day } : null;
}

export const formatSeasonEnd = (e: { month: number; day: number }): string => `${pad2(e.month)}-${pad2(e.day)}`;

/**
 * The next date (YYYY-MM-DD) on or after `todayKey` that the season is
 * suggested to end on. `todayKey` is the club's own today (the club clock, never
 * the server's UTC day). The admin ends the season by hand: this only says when.
 */
export function nextSeasonEnd(todayKey: string, end: { month: number; day: number } = LADDER_RULES.seasonEnd): string {
  const year = Number(todayKey.slice(0, 4));
  const thisYear = `${year}-${pad2(end.month)}-${pad2(end.day)}`;
  return todayKey <= thisYear ? thisYear : `${year + 1}-${pad2(end.month)}-${pad2(end.day)}`;
}

/** One pair's line of a season's final table. */
export type SeasonLine = { pairId: number; position: number; points: number };

/** The final table from the pairs as they stand: by position (1 first), each with the points it has now. Ties in points are not broken: the places are the ladder's. */
export function finalStandings<T extends { id: number; position: number | null; points: number }>(pairs: readonly T[]): SeasonLine[] {
  const lines: SeasonLine[] = [];
  for (const p of pairs) if (p.position !== null) lines.push({ pairId: p.id, position: p.position, points: p.points });
  return lines.sort((a, b) => a.position - b.position);
}
