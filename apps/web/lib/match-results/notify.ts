// Telling people about recorded game results (build sheet item 1.5, module
// `polls`; docs/NOTIFICATIONS.md). Five events, each sent by the caller AFTER
// the change committed and only by the call that made it (a retry that finds
// nothing to change returns no event, so nobody is told twice):
//
//   entered    the other side. Where the club asks for their word: a push, it
//              needs an answer (confirm or dispute). Otherwise the Inbox only,
//              with the way to dispute. The entering person's partner: Inbox.
//   confirmed  the side that entered it (Inbox: it counts now)
//   disputed   the side that entered it (Inbox) and the club's owners and
//              admins (a push: an admin has to settle it)
//   withdrawn  the other side (Inbox: the score they were asked about is off)
//   settled    everyone who played, but the admin (Inbox: validated or voided)
//
// All use the "result" kind, so a person's own "Tell me about" switch rules the
// push (off until they turn it on). Every notice opens
// /c/<club>/open-matches/<game>: the game's page, where the result is shown with
// its Confirm and Dispute buttons. Opening it never changes anything.
//
// Who is never told: the person who did it; anyone who isn't an active member
// with a live account of this club; anyone blocked either way with the actor, or
// suspended (the same RECEIVER rule as lib/polls/notify.ts). Receivers are read
// from the database at send time. Nothing is sent when the club's polls module
// is off (`moduleOn`). Best effort: it never throws, and a failure here never
// fails the action.
import { clubShortName } from "../club-brand";
import type { NotifyInput } from "../notify-player";
import { notifyPlayer } from "../notify-player";
import { notBlockedSql } from "../moderation/blocks.ts";
import { notSuspendedSql } from "../moderation/suspensions.ts";
import { RECEIVER, actorName, short } from "../polls/notify.ts";
import type { Db } from "../polls/store.ts";

export type ResultEvent =
  | { type: "entered"; clubId: number; clubSlug: string; resultId: number; actorId: number }
  | { type: "confirmed"; clubId: number; clubSlug: string; resultId: number; actorId: number }
  | { type: "disputed"; clubId: number; clubSlug: string; resultId: number; actorId: number }
  | { type: "withdrawn"; clubId: number; clubSlug: string; resultId: number; actorId: number }
  | { type: "settled"; clubId: number; clubSlug: string; resultId: number; actorId: number; outcome: "validate" | "void" };

export type ResultNotifyDeps = {
  notify?: (playerId: number, input: NotifyInput) => Promise<unknown>;
  clubName?: () => string;
  /** Whether the club has the polls module on (and the deployment allows it). Default: yes (the endpoints already checked). */
  moduleOn?: () => Promise<boolean>;
};

/** "21–15, 18–21, 21–19": the games with the receiver's own side first. */
export function scoreLine(games: readonly (readonly [number, number])[], side: "a" | "b"): string {
  return games.map(([a, b]) => (side === "a" ? `${a}–${b}` : `${b}–${a}`)).join(", ");
}

/** The notices for one event: who gets which. The database is only read; sending is the caller's. */
export async function resultNotices(db: Db, event: ResultEvent, { clubName = clubShortName }: Pick<ResultNotifyDeps, "clubName"> = {}): Promise<{ to: number; input: NotifyInput }[]> {
  const head = (
    await db.query(`SELECT open_match_id, games, status, confirmation_required, winner FROM match_results WHERE tenant_id = $1 AND id = $2`, [event.clubId, event.resultId])
  ).rows[0];
  if (!head) return [];
  const games = (head.games as [number, number][]).map(([a, b]) => [Number(a), Number(b)] as [number, number]);
  const actor = await actorName(db, event.actorId);
  const who = actor ?? "Someone";
  const club = clubName();
  const path = `/c/${event.clubSlug}/open-matches/${Number(head.open_match_id)}`;
  const base = { kind: "result", clubName: club, ...(actor ? { actor } : {}), path, group: `result:${event.resultId}` } as const;

  // The people on the result, with their side, who may be told by the actor.
  const players = (
    await db.query(
      `SELECT DISTINCT cm.user_id, rp.side
         FROM match_result_players rp JOIN club_members cm ON cm.tenant_id = rp.tenant_id AND cm.user_id = rp.player_id
        WHERE rp.result_id = $3 AND ${RECEIVER}`,
      [event.clubId, event.actorId, event.resultId],
    )
  ).rows.map((r) => ({ id: Number(r.user_id), side: r.side as "a" | "b" }));
  const out: { to: number; input: NotifyInput }[] = [];

  if (event.type === "entered") {
    const waiting = head.status === "entered";
    for (const p of players) {
      const line = scoreLine(games, p.side);
      if (p.side === "b" && waiting) {
        out.push({ to: p.id, input: { ...base, type: "resultConfirm", title: `${who} entered the score`, body: `${line}. Is it right? Confirm it, or say it's wrong.`, preview: short(line, 100) } });
      } else if (p.side === "b") {
        out.push({ to: p.id, input: { ...base, type: "resultSaved", title: `${who} entered the score`, body: `${line} is saved. If it's wrong, open the game and dispute it.`, preview: short(line, 100), push: false } });
      } else {
        out.push({ to: p.id, input: { ...base, type: "resultSaved", title: `${who} entered your score`, body: `${line}${waiting ? ". It counts once the other side confirms." : " is saved."}`, preview: short(line, 100), push: false } });
      }
    }
    return out;
  }

  if (event.type === "confirmed") {
    for (const p of players.filter((x) => x.side === "a")) {
      out.push({ to: p.id, input: { ...base, type: "resultValidated", title: `${who} confirmed the score`, body: `${scoreLine(games, "a")} counts.`, push: false } });
    }
    return out;
  }

  if (event.type === "withdrawn") {
    for (const p of players.filter((x) => x.side === "b")) {
      out.push({ to: p.id, input: { ...base, type: "resultVoided", title: `${who} took the score back`, body: `${scoreLine(games, "b")} is off. You'll hear if a new one is entered.`, push: false } });
    }
    return out;
  }

  if (event.type === "disputed") {
    for (const p of players.filter((x) => x.side === "a")) {
      out.push({ to: p.id, input: { ...base, type: "resultDisputed", title: `${who} says the score is wrong`, body: `${scoreLine(games, "a")} is on hold until a club admin settles it.`, push: false } });
    }
    // The club's owners and admins settle it: live, not suspended, not blocked either way with the one who disputed, not a player already told.
    const admins = await db.query(
      `SELECT DISTINCT a.id FROM club_roles cr JOIN players a ON a.id = cr.player_id AND a.deleted_at IS NULL
        WHERE cr.tenant_id = $1 AND cr.role IN ('owner', 'admin') AND a.id <> $2
          AND ${notSuspendedSql("a.id", "social")}
          AND ${notBlockedSql("$2", "a.id")}
        ORDER BY a.id`,
      [event.clubId, event.actorId],
    );
    const told = new Set(out.map((n) => n.to));
    for (const a of admins.rows) {
      const id = Number(a.id);
      if (told.has(id)) continue;
      out.push({ to: id, input: { ...base, type: "resultDisputed", title: `A score was disputed`, body: `${who} says ${scoreLine(games, "a")} is wrong. Open the game to settle it.` } });
    }
    return out;
  }

  // settled: everyone who played, but the admin who did it.
  const verb = event.outcome === "validate" ? "validated" : "voided";
  for (const p of players) {
    out.push({
      to: p.id,
      input: {
        ...base,
        type: event.outcome === "validate" ? "resultValidated" : "resultVoided",
        title: `A club admin ${verb} the score`,
        body: `${scoreLine(games, p.side)} was ${verb}.`,
        push: false,
      },
    });
  }
  return out;
}

/** Works out and sends the notices for one event; returns how many people were told. Never throws. */
export async function tellAboutResults(db: Db, event: ResultEvent, deps: ResultNotifyDeps = {}): Promise<number> {
  try {
    if (deps.moduleOn && !(await deps.moduleOn())) return 0;
    const notices = await resultNotices(db, event, deps);
    const send = deps.notify ?? notifyPlayer;
    let told = 0;
    for (const n of notices) {
      try {
        await send(n.to, n.input);
        told++;
      } catch (err) {
        console.error("[results] notice failed:", err instanceof Error ? err.message : "unknown error");
      }
    }
    return told;
  } catch (err) {
    console.error("[results] notices failed:", err instanceof Error ? err.message : "unknown error");
    return 0;
  }
}
