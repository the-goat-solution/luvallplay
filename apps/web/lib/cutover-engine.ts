// The rules of the automatic cutover (the sunset plan,
// docs/superpowers/plans/2026-12-02-three-wolves-sunset.md §5, and the
// owner's answers D1–D5 of 2 Dec 2026): when the daily job moves Three
// Wolves' members one stage further from the website's /profile pages to the
// players' app, and which of the two member emails goes out.
//
// Pure: no database, no clock, no environment. lib/cutover-run.ts gathers the
// inputs and acts on the decision; tests/cutover-engine.test.ts holds the
// rules to account.
//
// The rules, in the owner's words:
// - Nothing starts before both stores have approved the app (D1): stage 1
//   needs both store links set AND the start date (PLAYER_APP_CUTOVER_START)
//   that the owner or Claude sets on approval day, reached.
// - A stage moves on a morning with no play session (the club plays on
//   Wednesday and Friday evenings, and any other day with a session in the
//   calendar), never from 24 Dec to 4 Jan, at most one stage a day, and not
//   before its earliest date (D2): stage 2 Tue 5 Jan 2027, stage 3 Thu 7 Jan,
//   stage 4 Mon 11 Jan. Removing the old pages' code (4b) is a pull request
//   from Mon 18 Jan, never the job's.
// - Stage 2 goes by itself once at least 60% of the club's recently active
//   members use the app (D4): "recently active" is seen anywhere (the
//   website or the app) in the last 30 days; "use the app", seen in the app
//   in the last 30 days (lib/surface-seen.ts records where, once a day).
// - Members are emailed by the job (D5): the invitation at stage 1, and
//   "My profile opens the app from <date>" 2 to 3 days before stage 2. The
//   date in that email is fixed when it is first sent (once the 60% is
//   reached) and stage 2 then keeps it, so what members were told happens.
// - PLAYER_APP_CUTOVER=hold freezes everything; PLAYER_APP_STAGE (the
//   owner's hand) wins over the stored stage and the job then does nothing.
// - A stage whose code isn't in this build yet (STAGE_BUILT) is never
//   reached, and its email never sent: members are only told what happens.
import type { CutoverStage } from "./app-cutover.ts";

export type DateKey = string; // YYYY-MM-DD, the club's calendar day
type NextStage = 1 | 2 | 3 | 4;

/** Each stage's earliest day and its least distance (days) from the stage before. */
export const STAGE_DATES: Record<NextStage, { earliest: DateKey | null; minDaysAfterPrevious: number }> = {
  1: { earliest: null, minDaysAfterPrevious: 0 },
  // A week of invitations before the pages move.
  2: { earliest: "2027-01-05", minDaysAfterPrevious: 7 },
  3: { earliest: "2027-01-07", minDaysAfterPrevious: 2 },
  4: { earliest: "2027-01-11", minDaysAfterPrevious: 4 },
};

/** From this day the pull request that removes the old pages (stage 4b) may be merged, by hand. */
export const REMOVAL_FROM: DateKey = "2027-01-18";

/**
 * Whether each stage's own code is in this build. The job never moves into a
 * stage that would change nothing (and never tells members about it).
 * Stage 2 is the /profile forward (plan task T2.1) and stage 4 the closed
 * routes (T4.1), both in apps/web/proxy.ts with lib/cutover-routes.ts. A new
 * stage starts false here and is set true in the change that builds it.
 */
export const STAGE_BUILT: Record<NextStage, boolean> = { 1: true, 2: true, 3: true, 4: true };

/** Stage 2's gate: the share of recently active members already in the app (and the same, as people read it). */
export const APP_SHARE_NEEDED = 0.6;
export const APP_PERCENT_NEEDED = 60;
/** Fewer recently active members than this is too few to judge by (one person in the app would be 100%). */
export const MIN_ACTIVE_MEMBERS = 10;
/** Stage 2 waits while more than 1 member in this many couldn't be emailed the day (given up on). */
export const MAX_UNDELIVERABLE_IN = 10;
/** The "pages move" email goes out this many days before stage 2. */
export const NOTICE_DAYS = { min: 2, max: 3 } as const;

export type CutoverEmailKind = "invite" | "pages_move";

export type CutoverState = {
  stage: CutoverStage;
  /** The club's day each stage was reached. */
  reached: Partial<Record<`${NextStage}`, DateKey>>;
  /** The stage-2 day members were told, and the day the email started going out. */
  pagesMove: { date: DateKey; announcedOn: DateKey } | null;
};

export const EMPTY_STATE: CutoverState = { stage: 0, reached: {}, pagesMove: null };

export type CutoverEnv = {
  /** PLAYER_APP_URL is a valid address. */
  appUrl: boolean;
  /** Both store links are set (NEXT_PUBLIC_APP_STORE_URL and NEXT_PUBLIC_PLAY_STORE_URL). */
  storeLinks: boolean;
  /** PLAYER_APP_CUTOVER_START: the day both stores approved; null when unset or not a date. */
  startDate: DateKey | null;
  /** PLAYER_APP_CUTOVER=hold. */
  hold: boolean;
  /** PLAYER_APP_STAGE, the owner's hand. */
  override: CutoverStage | null;
  /** CUTOVER_EMAILS=send; otherwise the emails are a dry run (logged, never sent). */
  sendEmails: boolean;
};

export type CutoverInputs = {
  today: DateKey;
  env: CutoverEnv;
  state: CutoverState;
  /** Is there a play session on this day? */
  isPlayDay: (day: DateKey) => boolean;
  /** Recently active members, and how many of them use the app. */
  usage: { active: number; inApp: number };
  /** Members each email is still to go to. */
  pending: Record<CutoverEmailKind, number>;
  /** The "pages move" email: members given up on (3 failed tries) of all it went or goes to. */
  undeliverable?: { gaveUp: number; total: number };
  /** How many member emails one run sends. */
  batch: number;
  built?: Record<NextStage, boolean>;
};

export type CutoverDecision = {
  /** The stage in force (the owner's hand, else the stored one; 0 without the app's address). */
  stage: CutoverStage;
  /** off: no app address. override: the owner's PLAYER_APP_STAGE. hold: frozen. auto: the job decides. */
  mode: "off" | "override" | "hold" | "auto";
  /** The stage to move to today, if any. */
  advanceTo: NextStage | null;
  /** Start the "pages move" email today, naming this day for stage 2. */
  announce: { date: DateKey } | null;
  /** The member emails to send today, in this order. */
  send: CutoverEmailKind[];
  /** Why the next stage isn't today, in plain words. Empty when it moves today or there is none. */
  waiting: string[];
  /** The next stage and the first day it could happen (null: not known yet, e.g. waiting for the 60%). */
  next: { stage: NextStage; earliest: DateKey | null } | null;
  share: { active: number; inApp: number; percent: number | null; met: boolean };
};

// ── Days ─────────────────────────────────────────────────────────────────────

const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export function isDateKey(v: unknown): v is DateKey {
  return typeof v === "string" && DATE.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);
}

export function addDays(day: DateKey, n: number): DateKey {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(from: DateKey, to: DateKey): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

const later = (a: DateKey | null, b: DateKey | null): DateKey | null => (a === null ? b : b === null ? a : a > b ? a : b);

/** 24 December to 4 January: no stage moves (the holidays; R5). */
export function inHolidayFreeze(day: DateKey): boolean {
  const md = day.slice(5);
  return md >= "12-24" || md <= "01-04";
}

/** A day a stage may move on: no play session that day, and not in the holiday freeze. */
export function isSwitchDay(day: DateKey, isPlayDay: (d: DateKey) => boolean): boolean {
  return !inHolidayFreeze(day) && !isPlayDay(day);
}

/** The first switch day on or after `from` (looks a year ahead at most). */
export function firstSwitchDay(from: DateKey, isPlayDay: (d: DateKey) => boolean): DateKey {
  let d = from;
  for (let i = 0; i < 366 && !isSwitchDay(d, isPlayDay); i++) d = addDays(d, 1);
  return d;
}

// ── Settings ─────────────────────────────────────────────────────────────────

/**
 * The cutover's settings from the deployment's environment. `storeLinks` is
 * passed in already checked (lib/store-links.ts): a link that isn't a real
 * store address doesn't count.
 */
export function readCutoverEnv(
  env: Record<string, string | undefined>,
  checked: { appUrl: boolean; storeLinks: boolean; override: CutoverStage | null },
): CutoverEnv {
  const start = env.PLAYER_APP_CUTOVER_START?.trim() ?? "";
  return {
    appUrl: checked.appUrl,
    storeLinks: checked.storeLinks,
    startDate: isDateKey(start) ? start : null,
    hold: env.PLAYER_APP_CUTOVER?.trim().toLowerCase() === "hold",
    override: checked.override,
    sendEmails: env.CUTOVER_EMAILS?.trim().toLowerCase() === "send",
  };
}

/** A stored state as read back from the database: anything malformed counts as not there. */
export function parseCutoverState(value: unknown): CutoverState {
  if (!value || typeof value !== "object") return { ...EMPTY_STATE, reached: {} };
  const v = value as Record<string, unknown>;
  const stage = [0, 1, 2, 3, 4].includes(v.stage as number) ? (v.stage as CutoverStage) : 0;
  const reached: CutoverState["reached"] = {};
  const r = (v.reached && typeof v.reached === "object" ? v.reached : {}) as Record<string, unknown>;
  for (const k of ["1", "2", "3", "4"] as const) if (isDateKey(r[k])) reached[k] = r[k] as DateKey;
  const pm = v.pagesMove as Record<string, unknown> | null | undefined;
  const pagesMove = pm && isDateKey(pm.date) && isDateKey(pm.announcedOn) ? { date: pm.date as DateKey, announcedOn: pm.announcedOn as DateKey } : null;
  return { stage, reached, pagesMove };
}

// ── The decision ─────────────────────────────────────────────────────────────

export function appShare(usage: { active: number; inApp: number }): CutoverDecision["share"] {
  const percent = usage.active > 0 ? Math.round((usage.inApp / usage.active) * 100) : null;
  const met = usage.active >= MIN_ACTIVE_MEMBERS && usage.inApp / usage.active >= APP_SHARE_NEEDED;
  return { active: usage.active, inApp: usage.inApp, percent, met };
}

/** The earliest day stage `n` may happen, from its own date and the day the stage before was reached. */
function earliestFor(n: NextStage, state: CutoverState, startDate: DateKey | null): DateKey | null {
  if (n === 1) return startDate;
  const prev = state.reached[`${(n - 1) as NextStage}`] ?? null;
  return later(STAGE_DATES[n].earliest, prev ? addDays(prev, STAGE_DATES[n].minDaysAfterPrevious) : null);
}

/** The day the "pages move" email would name if it went out today: the first switch day at least 2 days ahead, on or after stage 2's earliest. */
export function plannedPagesMoveDate(today: DateKey, state: CutoverState, isPlayDay: (d: DateKey) => boolean): DateKey {
  return firstSwitchDay(later(earliestFor(2, state, null), addDays(today, NOTICE_DAYS.min))!, isPlayDay);
}

export function decideCutover(input: CutoverInputs): CutoverDecision {
  const { today, env, state, isPlayDay, pending } = input;
  const built = input.built ?? STAGE_BUILT;
  const share = appShare(input.usage);
  const stage: CutoverStage = !env.appUrl ? 0 : (env.override ?? state.stage);
  const mode: CutoverDecision["mode"] = !env.appUrl ? "off" : env.override !== null ? "override" : env.hold ? "hold" : "auto";
  const waiting: string[] = [];
  const decision: CutoverDecision = { stage, mode, advanceTo: null, announce: null, send: [], waiting, next: null, share };

  if (state.stage >= 4) {
    if (mode === "auto") waiting.push(`All stages done. The pull request that removes the old pages may be merged from ${REMOVAL_FROM}.`);
    return decision;
  }
  const n = (state.stage + 1) as NextStage;
  decision.next = { stage: n, earliest: earliestFor(n, state, env.startDate) };
  if (mode === "off") {
    waiting.push("PLAYER_APP_URL is not set: the cutover is off.");
    return decision;
  }
  if (mode === "override") {
    waiting.push(`PLAYER_APP_STAGE=${env.override} is set by hand: the job changes nothing until it is removed.`);
    return decision;
  }
  if (mode === "hold") {
    waiting.push("PLAYER_APP_CUTOVER=hold: the job is frozen.");
    return decision;
  }

  // ── Can stage n happen today? ─────────────────────────────────────────────
  const why: string[] = [];
  const movedToday = Object.values(state.reached).includes(today);
  if (!built[n]) why.push(`Stage ${n}'s code isn't in this build yet.`);
  if (n === 1) {
    if (!env.storeLinks) why.push("Both store links (NEXT_PUBLIC_APP_STORE_URL and NEXT_PUBLIC_PLAY_STORE_URL) aren't set: the stores haven't approved the app yet.");
    if (!env.startDate) why.push("PLAYER_APP_CUTOVER_START (the day the stores approved) isn't set.");
  }
  const earliest = decision.next.earliest;
  if (earliest && today < earliest) why.push(`Not before ${earliest}.`);
  if (inHolidayFreeze(today)) why.push("No changes from 24 December to 4 January.");
  else if (isPlayDay(today)) why.push("There's a play session today.");
  if (movedToday) why.push("A stage already moved today.");
  if (n === 2) {
    const pm = state.pagesMove;
    if (!pm) why.push(share.met ? "Members haven't been told the date yet." : `Waiting for ${APP_PERCENT_NEEDED}% of recently active members to use the app.`);
    else {
      if (today < pm.date) why.push(`Members were told ${pm.date}.`);
      if (daysBetween(pm.announcedOn, today) < NOTICE_DAYS.min) why.push(`Members were told on ${pm.announcedOn}: at least ${NOTICE_DAYS.min} days' notice.`);
      if (pending.pages_move > 0) why.push(`The "pages move" email is still to go to ${pending.pages_move} member(s).`);
      const u = input.undeliverable;
      if (u && u.gaveUp * MAX_UNDELIVERABLE_IN > u.total) {
        why.push(`${u.gaveUp} of ${u.total} members couldn't be emailed the day (more than 1 in ${MAX_UNDELIVERABLE_IN}): check their addresses before the pages move.`);
      }
    }
  }
  // The state as it will be after today's move, if any.
  let cur = state;
  if (why.length === 0) {
    decision.advanceTo = n;
    cur = { ...state, stage: n, reached: { ...state.reached, [n]: today } };
    decision.next = n < 4 ? { stage: (n + 1) as NextStage, earliest: earliestFor((n + 1) as NextStage, cur, env.startDate) } : null;
  } else waiting.push(...why);
  const now = cur.stage;

  // ── The "pages move" email: once the 60% is there, 2 to 3 days before ────
  if (now === 1 && !built[2]) {
    decision.next = { stage: 2, earliest: null };
  } else if (now === 1 && !state.pagesMove) {
    const planned = plannedPagesMoveDate(today, cur, isPlayDay);
    decision.next = { stage: 2, earliest: planned };
    // A long list takes more than one day's batch: start that much earlier.
    const extraDays = Math.max(0, Math.ceil(pending.pages_move / Math.max(1, input.batch)) - 1);
    if (share.met && daysBetween(today, planned) <= NOTICE_DAYS.max + extraDays) {
      if (env.sendEmails) decision.announce = { date: planned };
      else waiting.push(`Would tell members that My profile opens the app from ${planned}, but CUTOVER_EMAILS isn't "send" (dry run).`);
    }
  } else if (now === 1 && state.pagesMove) {
    decision.next = { stage: 2, earliest: later(state.pagesMove.date, earliestFor(2, cur, null)) };
  }

  // ── Member emails today ───────────────────────────────────────────────────
  // Invitations wait out the holidays (24 Dec–4 Jan) with the stages; the "pages move" email doesn't (it names a day after them).
  if (now === 1 && pending.invite > 0 && !inHolidayFreeze(today)) decision.send.push("invite");
  if (now === 1 && (state.pagesMove || decision.announce) && pending.pages_move > 0) decision.send.push("pages_move");
  if (decision.send.length && !env.sendEmails && !waiting.some((w) => w.includes("dry run"))) {
    waiting.push(`Member emails are a dry run: set CUTOVER_EMAILS=send to send them.`);
  }
  return decision;
}
