// Telling people about memberships paid in cash, and about members changing
// or cancelling theirs (docs/NOTIFICATIONS.md). All of the payment kind:
// - an ask to pay cash: the club's owners and admins, who confirm it
//   (type cashRequest, push: it needs an answer);
// - the decision: the member who asked (cashConfirmed / cashRejected);
// - a member changing plan or day, or turning auto-renew off: the club's
//   owners and admins (type membershipChange, Inbox only: nothing to answer).
//
// Every notice goes through notifyPlayer (lib/notify-player.ts), so the
// person's own choices rule: push only when they turned the payment kind on,
// a message in the Inbox's Notifications conversation unless they turned it off.
//
// Checked here for the person who would RECEIVE it, as lib/club-join/notify.ts:
// - never the one who acted (an admin asking to pay cash in their own club
//   isn't told about it; an admin confirming their own ask isn't told);
// - a live account, not suspended;
// - for an admin, the member is not blocked by them or the other way round.
//   Other admins still are, so an ask is never lost;
// - the ask is still what the notice says (still open, or decided that way by
//   this admin).
// Each event is sent once: the caller fires it once, after the write committed.
//
// Best effort: it never throws, and a failure here never fails the action.
import { DISPLAY_NAME_SQL } from "@luvallplay/core/stats-periods";
import { notifyPlayer, type NotifyInput } from "../notify-player";
import { notBlockedSql } from "../moderation/blocks.ts";
import { notSuspendedSql } from "../moderation/suspensions.ts";
import type { Db } from "./store.ts";
import { weekdayPlural } from "../club-brand";
import type { MembershipDay } from "../constants";

export type CashEvent =
  | { type: "asked"; requestId: number; clubId: number; clubName: string; actorId: number; money: (cents: number) => string }
  | { type: "decided"; requestId: number; clubId: number; clubName: string; actorId: number; confirmed: boolean; periodStart?: string | null }
  | { type: "changed"; clubId: number; clubName: string; actorId: number; change: "cancel" | "change" | "resume"; plan: "monthly" | "quarterly"; day: MembershipDay; from: string | null };

export type Notice = { to: number; input: NotifyInput };

const PLAN: Record<string, string> = { monthly: "Monthly", quarterly: "Quarterly" };

/** A club date ("2026-12-11") as "Fri 11 Dec". */
function dateWords(key: string | null | undefined): string {
  if (!key) return "";
  const d = new Date(`${key}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return "";
  const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getUTCDay()];
  const mo = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()];
  return `${wd} ${d.getUTCDate()} ${mo}`;
}

/** The club's owners and admins who may hear about `memberId`: live, not suspended, no block either way, not the actor. */
async function adminsFor(db: Db, clubId: number, memberId: number, actorId: number): Promise<number[]> {
  const { rows } = await db.query(
    `SELECT DISTINCT a.id FROM club_roles cr JOIN players a ON a.id = cr.player_id AND a.deleted_at IS NULL
      WHERE cr.tenant_id = $1 AND cr.role IN ('owner', 'admin') AND a.id <> $3
        AND ${notSuspendedSql("a.id", "social")}
        AND ${notBlockedSql("$2", "a.id")}
      ORDER BY a.id`,
    [clubId, memberId, actorId],
  );
  return rows.map((r) => Number(r.id));
}

async function nameOf(db: Db, playerId: number): Promise<string | null> {
  const { rows } = await db.query(`SELECT ${DISPLAY_NAME_SQL} AS name FROM players p WHERE p.id = $1 AND p.deleted_at IS NULL`, [playerId]);
  return rows[0] ? String(rows[0].name ?? "") : null;
}

/** The notices for one event (none when nobody should hear). The database is only read; sending is the caller's. */
export async function cashNotices(db: Db, event: CashEvent): Promise<Notice[]> {
  if (event.type === "asked") {
    const { rows } = await db.query(
      `SELECT r.plan, r.day, r.kind, r.amount_cents, ${DISPLAY_NAME_SQL} AS name
         FROM membership_cash_requests r JOIN players p ON p.id = r.player_id AND p.deleted_at IS NULL
        WHERE r.tenant_id = $1 AND r.id = $2 AND r.player_id = $3 AND r.status = 'pending'
          AND ${notSuspendedSql("p.id", "social")}`,
      [event.clubId, event.requestId, event.actorId],
    );
    const r = rows[0];
    if (!r) return [];
    const name = String(r.name ?? "");
    const what = `${PLAN[String(r.plan)]} · ${weekdayPlural(String(r.day))}`;
    const admins = await adminsFor(db, event.clubId, event.actorId, event.actorId);
    return admins.map((to) => ({
      to,
      input: {
        kind: "payment",
        type: "cashRequest",
        clubName: event.clubName,
        title: r.kind === "renew" ? `${name} will renew in cash` : `${name} will pay cash to join`,
        body: `${what} · ${event.money(Number(r.amount_cents))}. Confirm once you have the cash.`,
        actor: name,
        // The membership screen holds the club's cash asks for its owners and admins.
        path: "/membership",
        group: `cash:club:${event.clubId}`,
      },
    }));
  }

  if (event.type === "decided") {
    const { rows } = await db.query(
      `SELECT r.player_id, r.plan, r.day FROM membership_cash_requests r JOIN players p ON p.id = r.player_id AND p.deleted_at IS NULL
        WHERE r.tenant_id = $1 AND r.id = $2 AND r.status = $3 AND r.decided_by = $4 AND r.player_id <> $4
          AND ${notSuspendedSql("p.id", "social")}`,
      [event.clubId, event.requestId, event.confirmed ? "confirmed" : "rejected", event.actorId],
    );
    const r = rows[0];
    if (!r) return [];
    const what = `${PLAN[String(r.plan)]} · ${weekdayPlural(String(r.day))}`;
    const from = dateWords(event.periodStart);
    return [
      {
        to: Number(r.player_id),
        input: event.confirmed
          ? {
              kind: "payment",
              type: "cashConfirmed",
              clubName: event.clubName,
              title: `${event.clubName} got your cash: you're a member`,
              body: from ? `${what}, from ${from}.` : `${what}.`,
              path: "/membership",
              group: `cash:request:${event.requestId}`,
            }
          : {
              kind: "payment",
              type: "cashRejected",
              clubName: event.clubName,
              title: `${event.clubName} didn't confirm your cash payment`,
              body: "Your membership wasn't started. Ask the club, or choose another way to pay.",
              path: "/membership",
              group: `cash:request:${event.requestId}`,
            },
      },
    ];
  }

  // A member changed or cancelled their own membership.
  const name = await nameOf(db, event.actorId);
  if (name === null) return [];
  const what = `${PLAN[event.plan]} · ${weekdayPlural(event.day)}`;
  const when = dateWords(event.from);
  const title =
    event.change === "cancel" ? `${name} cancelled their membership` : event.change === "resume" ? `${name} kept their membership` : `${name} changed their membership`;
  const body =
    event.change === "cancel"
      ? `${what}. It won't renew${when ? `; last day ${when}` : ""}.`
      : event.change === "resume"
        ? `${what}. Auto-renew is back on.`
        : `Now ${what}${when ? ` from ${when}` : ""}.`;
  const admins = await adminsFor(db, event.clubId, event.actorId, event.actorId);
  return admins.map((to) => ({
    to,
    input: { kind: "payment", type: "membershipChange", clubName: event.clubName, title, body, actor: name, push: false, group: `membership:player:${event.actorId}` },
  }));
}

export type CashNotifyDeps = { notify?: (playerId: number, input: NotifyInput) => Promise<unknown> };

/** Works out and sends the notices for one event. Never throws; answers how many were sent. */
export async function tellAboutCash(db: Db, event: CashEvent, deps: CashNotifyDeps = {}): Promise<number> {
  try {
    const notices = await cashNotices(db, event);
    let sent = 0;
    for (const n of notices) {
      try {
        await (deps.notify ?? notifyPlayer)(n.to, n.input);
        sent++;
      } catch (e) {
        console.error("[membership-cash] notice failed:", e instanceof Error ? e.message : "unknown error");
      }
    }
    return sent;
  } catch (e) {
    console.error("[membership-cash] notices failed:", e instanceof Error ? e.message : "unknown error");
    return 0;
  }
}
