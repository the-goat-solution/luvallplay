// The Arena's person-to-person notices (docs/NOTIFICATIONS.md, "The Arena"): what one player does
// that concerns one other, sent from lib/arena-db.ts after the change committed and after the answer.
//
//   singles_sent      a singles (1v1) challenge sent to you        challenge / challengeSingles  push + Inbox
//   singles_answered  the person you challenged accepted           challenge / challengeAnswer   push + Inbox
//                     ... or declined                              challenge / challengeAnswer   Inbox only
//   pair_asked        someone asks you to team up (from your profile or rank card)
//                                                                  challenge / pairRequest       push + Inbox
//   pair_answered     the person you asked teamed up with you      challenge / pairAnswer        push + Inbox
//                     ... or said no                               challenge / pairAnswer        Inbox only
//
// All are the "challenge" kind, so the person's own "Tell me about: Challenges" switch rules the push.
// Every notice opens the Arena (/arena), where the answer buttons are: opening it never answers.
//
// Who is never told (arenaReach, read again when the notice is sent, not only when the action was
// taken): the person who did it; anyone who isn't an active member with a live account of the club;
// anyone blocked either way with the actor (Social, the Marketplace or a club card); a suspended
// person, or a notice from a suspended one. Best effort: it never throws, and a failure here never
// fails the action.
import { after } from "next/server";
import { DISPLAY_NAME_SQL } from "@luvallplay/core/stats-periods";
import type { Reach } from "@luvallplay/core/ranks";
import { clubShortName } from "./club-brand";
import { notBlockedSql } from "./moderation/blocks.ts";
import { notSuspendedSql } from "./moderation/suspensions.ts";
import { notifyPlayer, type NotifyInput } from "./notify-player";
import { defaultTenantSlug } from "./tenant-members";

export type Db = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> };

export type ArenaNoticeEvent =
  | { type: "singles_sent"; actorId: number; to: number; challengeId: number }
  | { type: "singles_answered"; actorId: number; to: number; challengeId: number; accepted: boolean }
  | { type: "pair_asked"; actorId: number; to: number }
  | { type: "pair_answered"; actorId: number; to: number; accepted: boolean };

/**
 * Whether `from` and `to` may deal with each other in the Arena: `to` is an active member of the club
 * with a live account, neither has blocked the other, and neither is suspended. The same answer for the
 * action (challenging, asking to team up, accepting) and for the notice it sends.
 */
export async function arenaReach(db: Db, from: number, to: number, club: string = defaultTenantSlug()): Promise<Reach> {
  if (from === to) return "self";
  const { rows } = await db.query(
    `SELECT ${notBlockedSql("$1", "p.id")} AS unblocked,
            (${notSuspendedSql("p.id", "social")} AND NOT EXISTS (SELECT 1 FROM players a WHERE a.id = $1 AND NOT ${notSuspendedSql("a.id", "social")})) AS unsuspended
       FROM players p
      WHERE p.id = $2 AND p.deleted_at IS NULL
        AND EXISTS (SELECT 1 FROM club_members cm JOIN tenants t ON t.id = cm.tenant_id WHERE cm.user_id = p.id AND cm.status = 'active' AND t.slug = $3)`,
    [from, to, club],
  );
  const r = rows[0];
  if (!r) return "not_found";
  if (!r.unblocked) return "blocked";
  if (!r.unsuspended) return "suspended";
  return "ok";
}

async function nameOf(db: Db, playerId: number): Promise<string | null> {
  const r = (await db.query(`SELECT ${DISPLAY_NAME_SQL} AS name FROM players p WHERE p.id = $1 AND p.deleted_at IS NULL`, [playerId])).rows[0];
  const name = String(r?.name ?? "").trim();
  return name || null;
}

/** The notice for one event and who gets it, or null when nobody should be told. The database is only read. */
export async function arenaNotice(db: Db, event: ArenaNoticeEvent, { clubName = clubShortName, club }: { clubName?: () => string; club?: string } = {}): Promise<{ to: number; input: NotifyInput } | null> {
  if (event.actorId === event.to) return null;
  if ((await arenaReach(db, event.actorId, event.to, club)) !== "ok") return null;
  const actor = await nameOf(db, event.actorId);
  const who = actor ?? "Someone";
  const base = { kind: "challenge" as const, clubName: clubName(), path: "/arena", ...(actor ? { actor } : {}) };
  switch (event.type) {
    case "singles_sent":
      return {
        to: event.to,
        input: {
          ...base,
          type: "challengeSingles",
          title: `${who} challenged you to a singles game (1v1)`,
          body: "One game to 21, just the two of you. Accept or decline in the Arena.",
          group: `arena:challenge:${event.challengeId}`,
        },
      };
    case "singles_answered":
      return {
        to: event.to,
        input: event.accepted
          ? { ...base, type: "challengeAnswer", title: `${who} accepted your singles challenge`, body: "Agree a time and place, then check in when you meet.", group: `arena:challenge:${event.challengeId}` }
          : { ...base, type: "challengeAnswer", title: `${who} declined your singles challenge`, body: "No points lost. There are other rivals in the Arena.", group: `arena:challenge:${event.challengeId}`, push: false },
      };
    case "pair_asked":
      return {
        to: event.to,
        input: { ...base, type: "pairRequest", title: `${who} wants to team up`, body: "Play doubles challenges together. Accept or decline in the Arena.", group: `arena:pair:${event.actorId}:${event.to}` },
      };
    case "pair_answered":
      return {
        to: event.to,
        input: event.accepted
          ? { ...base, type: "pairAnswer", title: `${who} teamed up with you`, body: "You're a pair now. Put yourselves up for a doubles challenge in the Arena.", group: `arena:pair:${event.to}:${event.actorId}` }
          : { ...base, type: "pairAnswer", title: `${who} said no to teaming up`, body: "No hard feelings. You can ask someone else.", group: `arena:pair:${event.to}:${event.actorId}`, push: false },
      };
  }
}

/** The preview deployments' test tables (lib/arena-db.ts PREFIX): their games tell nobody. */
const sandbox = () => (process.env.ARENA_TABLE_PREFIX ?? (process.env.VERCEL_ENV === "preview" ? "pv_" : "")) !== "";

/** Sends the notice for one event after the answer. Never throws. */
export function tellArena(event: ArenaNoticeEvent, deps: { db?: Db; notify?: (playerId: number, input: NotifyInput) => Promise<unknown> } = {}): void {
  if (sandbox() || !process.env.POSTGRES_URL) return;
  const work = async () => {
    try {
      const { sql } = await import("./database");
      const notice = await arenaNotice(deps.db ?? sql, event);
      if (notice) await (deps.notify ?? notifyPlayer)(notice.to, notice.input);
    } catch (err) {
      console.error("[arena] notice failed:", err);
    }
  };
  try {
    after(work);
  } catch {
    // outside a request
    void work();
  }
}
