// The pairs ladder: the few decisions the card makes that are not drawing. Pure, so
// they are tested without a browser (tests/ladder-logic.test.ts).
import type { LadderKey } from "@luvallplay/i18n/ladder";
import type { LadderChallenge, LadderMe, LadderPair } from "./data.ts";

/** The server's refusal codes, each in the words that say what to do about it. Anything else is "that did not work". */
const ERRORS: Record<string, LadderKey> = {
  not_member: "err_not_member",
  forbidden: "err_forbidden",
  suspended: "err_suspended",
  not_found: "err_not_found",
  already_paired: "err_already_paired",
  partner_paired: "err_partner_paired",
  partner_not_member: "err_partner_not_member",
  blocked: "err_blocked",
  ladder_full: "err_ladder_full",
  no_pair: "err_no_pair",
  not_active: "err_not_active",
  not_above: "err_not_above",
  too_far: "err_too_far",
  busy: "err_busy",
  defender_busy: "err_defender_busy",
  cooldown: "err_cooldown",
  not_pending: "err_not_pending",
  too_late: "err_too_late",
  players_invalid: "err_players_invalid",
  same_player: "err_same_player",
  bad_player: "err_bad_player",
  name_invalid: "err_name_invalid",
  paused: "err_paused",
  defender_paused: "err_defender_paused",
  defender_resting: "err_defender_resting",
  already_paused: "err_already_paused",
  has_accepted: "err_has_accepted",
  limit: "err_limit",
  confirm_cancel: "err_confirm_cancel",
};

export function ladderErrorKey(err: unknown): LadderKey {
  const code = (err as { code?: string } | null)?.code ?? "";
  return ERRORS[code] ?? "err_failed";
}

type Say = (key: LadderKey, vars?: Record<string, string | number>) => string;

/** A pair's name as shown: its own name, else "A & B"; a person the server hid is "A player", the person looking is "(you)". */
export function pairLabel(p: LadderPair, t: Say): string {
  if (p.name) return p.name;
  const one = (x: LadderPair["players"][number] | undefined) => (x?.name ?? t("placeholder_name")) + (x?.you ? ` (${t("you")})` : "");
  return t("pair_names", { a: one(p.players[0]), b: one(p.players[1]) });
}

/** The pair a challenge is against, from the side the person is on (the challenged pair when they are on neither). */
export function otherSide(c: LadderChallenge): LadderPair {
  return c.side === "defender" ? c.challenger : c.defender;
}

/** A date for "answer by ...": the day in the person's own calendar ("" if it can't be read). */
export function dayOf(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

/** A pause length typed into the form: a whole number of days from 1 to `max`, else null. */
export function pauseDays(raw: string, max: number): number | null {
  const s = raw.trim();
  if (!/^\d{1,3}$/.test(s)) return null;
  const n = Number(s);
  return n >= 1 && n <= max ? n : null;
}

/** The day a pause of `days` days started at `from` ends, as the person's own date ("" if unreadable). */
export function returnDay(from: Date, days: number): string {
  return dayOf(new Date(from.getTime() + days * 86_400_000).toISOString());
}

/** What the pause section of the person's own pair shows: the way to pause, why it can't be used now, or that the pair is paused. */
export type PauseView = { kind: "paused" } | { kind: "none" } | { kind: "accepted" } | { kind: "limit" } | { kind: "form"; pending: number };
export function pauseView(me: LadderMe, now: Date): PauseView {
  const until = me.pair.pausedUntil;
  if (until && new Date(until).getTime() > now.getTime()) return { kind: "paused" };
  const info = me.pause;
  if (!info) return { kind: "none" };
  if (info.blocked === "has_accepted") return { kind: "accepted" };
  if (info.blocked === "limit") return { kind: "limit" };
  return { kind: "form", pending: info.pending };
}

/** A decided challenge as one sentence: which words, and who is the winner and the loser in them. */
export function resultLine(c: LadderChallenge): { key: LadderKey; winner: LadderPair; loser: LadderPair } {
  if (c.status === "played" || (c.status === "lapsed" && c.forfeit)) {
    const winnerIsDefender = c.winner === "defender";
    return { key: c.forfeit ? "recent_forfeit" : "recent_won", winner: winnerIsDefender ? c.defender : c.challenger, loser: winnerIsDefender ? c.challenger : c.defender };
  }
  // A decline past the defender's free ones gave the challenger its place (`swapped`, no game, no winner).
  const key: LadderKey = c.status === "declined" ? (c.swapped ? "status_declined_place" : "status_declined") : c.status === "lapsed" ? "status_lapsed" : c.status === "expired" ? "status_expired" : "status_cancelled";
  return { key, winner: c.challenger, loser: c.defender };
}
