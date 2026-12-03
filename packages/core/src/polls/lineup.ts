// The lineup for one time of an availability poll (build sheet item 1.4,
// module `polls`): who plays, on which court, and the waiting list, in order.
// Pure: no I/O, no clock of its own (every time comes in as an argument).
//
// The rules:
// - Who answered "no" never plays from the poll.
// - Everyone who answered "yes" comes before everyone who answered "maybe";
//   within each, first come, first served: the time of their answer (the
//   last time they changed it), then the lower account id when two are level.
// - The first `courts × perCourt` play, filling court 1, then court 2, ...;
//   everyone after them is on the waiting list, numbered from 1.
// - When someone leaves (a spot frees), the first person waiting takes their
//   place on that court, and everyone behind moves up one.
// - Someone who joins late (they didn't answer yes or maybe in time, or left
//   and came back) goes to the end of the waiting list, or straight onto a
//   court when one has room and nobody is waiting.
// So the waiting list is never longer than zero while a court has room.
import type { PollAnswer, Result } from "./rules.ts";

/** Shared with the database's checks (migration 0042) and the API's schemas. */
export const LINEUP_LIMITS = { courts: 20, perCourt: 8 } as const;

export type LineupSetup = { courts: number; perCourt: number };

/** How someone got onto the lineup: their poll answer, or joining after it was built. */
export const LINEUP_SOURCES = ["yes", "maybe", "late"] as const;
export type LineupSource = (typeof LINEUP_SOURCES)[number];

export const LINEUP_STATUSES = ["playing", "waiting", "withdrawn"] as const;
export type LineupStatus = (typeof LINEUP_STATUSES)[number];

/** One answer for the chosen time: who, what, and when they last changed it. */
export type LineupVote = { playerId: number; answer: PollAnswer; votedAt: string };

export type LineupEntry = {
  playerId: number;
  status: LineupStatus;
  /** The court they play on (1 is the first); only while playing. */
  court: number | null;
  /** Their place in the waiting list (1 is next in); only while waiting. */
  waitPosition: number | null;
  source: LineupSource;
  /** When they answered (or asked to join, when late): the first-come order. */
  joinedAt: string;
};

export type Lineup = { setup: LineupSetup; entries: LineupEntry[] };

export type LineupSetupError = "courts_invalid" | "per_court_invalid";

const fail = <C extends string>(code: C): { ok: false; code: C } => ({ ok: false, code });

/** The number of courts and players per court, or what is wrong with them. */
export function checkLineupSetup(input: { courts: unknown; perCourt: unknown }): Result<LineupSetup, LineupSetupError> {
  const { courts, perCourt } = input;
  if (typeof courts !== "number" || !Number.isInteger(courts) || courts < 1 || courts > LINEUP_LIMITS.courts) return fail("courts_invalid");
  if (typeof perCourt !== "number" || !Number.isInteger(perCourt) || perCourt < 1 || perCourt > LINEUP_LIMITS.perCourt) return fail("per_court_invalid");
  return { ok: true, value: { courts, perCourt } };
}

/** How many play at once. */
export const capacityOf = (setup: LineupSetup): number => setup.courts * setup.perCourt;

const time = (iso: string): number => {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : Number.POSITIVE_INFINITY;
};

/**
 * The people who can play, in the order they get a place: yes before maybe,
 * then by the time of their answer, then by account id. "No" is left out; an
 * account named twice counts once (its first answer in this order).
 */
export function lineupOrder(votes: readonly LineupVote[]): LineupVote[] {
  const rank = (a: PollAnswer) => (a === "yes" ? 0 : 1);
  const sorted = votes
    .filter((v) => v.answer === "yes" || v.answer === "maybe")
    .slice()
    .sort((a, b) => rank(a.answer) - rank(b.answer) || time(a.votedAt) - time(b.votedAt) || a.playerId - b.playerId);
  const seen = new Set<number>();
  return sorted.filter((v) => (seen.has(v.playerId) ? false : (seen.add(v.playerId), true)));
}

/** A lineup from the poll's answers for one time: the first to come play, court by court; the rest wait, in order. */
export function buildLineup(votes: readonly LineupVote[], setup: LineupSetup): Lineup {
  const cap = capacityOf(setup);
  const entries = lineupOrder(votes).map((v, i): LineupEntry => {
    const playing = i < cap;
    return {
      playerId: v.playerId,
      status: playing ? "playing" : "waiting",
      court: playing ? Math.floor(i / setup.perCourt) + 1 : null,
      waitPosition: playing ? null : i - cap + 1,
      source: v.answer === "yes" ? "yes" : "maybe",
      joinedAt: v.votedAt,
    };
  });
  return { setup, entries };
}

/** The waiting list in order (1 first). */
export function waitingList(lineup: Lineup): LineupEntry[] {
  return lineup.entries.filter((e) => e.status === "waiting").sort((a, b) => (a.waitPosition ?? 0) - (b.waitPosition ?? 0));
}

/** Each court, 1 to `courts`, with who plays on it (in the order they got their place). */
export function courtsOf(lineup: Lineup): { court: number; players: LineupEntry[] }[] {
  return Array.from({ length: lineup.setup.courts }, (_, i) => ({
    court: i + 1,
    players: lineup.entries.filter((e) => e.status === "playing" && e.court === i + 1),
  }));
}

/** Places on the courts nobody has taken. */
export function openSpots(lineup: Lineup): number {
  return Math.max(0, capacityOf(lineup.setup) - lineup.entries.filter((e) => e.status === "playing").length);
}

/** Renumbers the waiting list 1, 2, 3 in its current order. */
function renumber(entries: LineupEntry[]): LineupEntry[] {
  const order = entries.filter((e) => e.status === "waiting").sort((a, b) => (a.waitPosition ?? 0) - (b.waitPosition ?? 0));
  const position = new Map(order.map((e, i) => [e.playerId, i + 1]));
  return entries.map((e) => (e.status === "waiting" ? { ...e, waitPosition: position.get(e.playerId)! } : e));
}

/** The court with the most room (the lowest number when level), or null when every court is full. */
function roomiest(lineup: Lineup): number | null {
  let best: { court: number; free: number } | null = null;
  for (const c of courtsOf(lineup)) {
    const free = lineup.setup.perCourt - c.players.length;
    if (free > 0 && (!best || free > best.free)) best = { court: c.court, free };
  }
  return best?.court ?? null;
}

export type FreeSpotError = "not_in_lineup" | "already_out";

/**
 * Someone leaves the lineup (they can't come, or an admin takes them off).
 * If they were playing, the first person waiting takes their place on the
 * same court (`promoted`); if they were waiting, everyone behind them moves
 * up. They stay on the record as withdrawn.
 */
export function freeSpot(lineup: Lineup, playerId: number): Result<{ lineup: Lineup; promoted: number | null }, FreeSpotError> {
  const leaving = lineup.entries.find((e) => e.playerId === playerId);
  if (!leaving) return fail("not_in_lineup");
  if (leaving.status === "withdrawn") return fail("already_out");
  const next = leaving.status === "playing" ? waitingList(lineup)[0] ?? null : null;
  const entries = lineup.entries.map((e): LineupEntry => {
    if (e.playerId === playerId) return { ...e, status: "withdrawn", court: null, waitPosition: null };
    if (next && e.playerId === next.playerId) return { ...e, status: "playing", court: leaving.court, waitPosition: null };
    return e;
  });
  return { ok: true, value: { lineup: { setup: lineup.setup, entries: renumber(entries) }, promoted: next?.playerId ?? null } };
}

export type JoinLateError = "already_in";

/**
 * Someone asks to play after the lineup was built (a late answer, or coming
 * back after leaving). With a court that has room and nobody waiting, they
 * play there; otherwise they go to the end of the waiting list.
 */
export function joinLate(lineup: Lineup, playerId: number, at: string): Result<{ lineup: Lineup; placed: "playing" | "waiting" }, JoinLateError> {
  const known = lineup.entries.find((e) => e.playerId === playerId);
  if (known && known.status !== "withdrawn") return fail("already_in");
  const waiting = waitingList(lineup);
  const court = waiting.length === 0 ? roomiest(lineup) : null;
  const entry: LineupEntry = {
    playerId,
    status: court !== null ? "playing" : "waiting",
    court,
    waitPosition: court !== null ? null : waiting.length + 1,
    source: "late",
    joinedAt: at,
  };
  const entries = known ? lineup.entries.map((e) => (e.playerId === playerId ? entry : e)) : [...lineup.entries, entry];
  return { ok: true, value: { lineup: { setup: lineup.setup, entries }, placed: entry.status === "playing" ? "playing" : "waiting" } };
}

/**
 * Checks a lineup keeps its own rules (for tests and for rows read back):
 * courts within the setup and none over-full, waiting numbered 1..n with no
 * gaps, and nobody waiting while a court has room.
 */
export function lineupProblems(lineup: Lineup): string[] {
  const problems: string[] = [];
  const ids = new Set<number>();
  for (const e of lineup.entries) {
    if (ids.has(e.playerId)) problems.push(`player ${e.playerId} twice`);
    ids.add(e.playerId);
    if ((e.status === "playing") !== (e.court !== null)) problems.push(`player ${e.playerId}: court and status disagree`);
    if ((e.status === "waiting") !== (e.waitPosition !== null)) problems.push(`player ${e.playerId}: waiting place and status disagree`);
    if (e.court !== null && (e.court < 1 || e.court > lineup.setup.courts)) problems.push(`player ${e.playerId}: no court ${e.court}`);
  }
  for (const c of courtsOf(lineup)) if (c.players.length > lineup.setup.perCourt) problems.push(`court ${c.court} over-full`);
  const waiting = waitingList(lineup);
  waiting.forEach((e, i) => {
    if (e.waitPosition !== i + 1) problems.push(`waiting list not numbered 1..n at ${e.playerId}`);
  });
  if (waiting.length > 0 && openSpots(lineup) > 0) problems.push("someone waits while a court has room");
  return problems;
}
