// Telling people about open matches (build sheet item 1.6, module `polls`;
// docs/NOTIFICATIONS.md). Five events, each sent by the caller AFTER the change
// committed and only by the call that made it (a retry that finds nothing to
// change returns no event, so nobody is told twice):
//
//   published  every active member of the club (push: a game needs a player,
//              and the notice opens the game with a Join button)
//   joined     the poster only (Inbox: nothing to answer)
//   full       everyone in it but the person whose join filled it (Inbox)
//   left       everyone still in it (Inbox)
//   cancelled  everyone who had joined (push: they would otherwise turn up)
//   slotOpen   a FULL game got a slot back: the club members not in it (push: a
//              slot needs someone to take it). Claimed once per 30 minutes
//              (`slot_freed_notified_at`), so joining and leaving a full game
//              over and over, or a retry, tells the club once.
//
// All use the "roster" kind, so a person's own "Tell me about" switch rules the
// push (off until they turn it on). Every notice opens
// /c/<club>/open-matches/<id>: a screen that SHOWS the game with a Join button.
// Opening it never joins (a GET changes nothing); the person's own tap does.
//
// Who is never told: the person who did it; anyone who isn't an active member
// with a live account of this club; anyone blocked either way with the actor,
// or suspended (the same RECEIVER rule as lib/polls/notify.ts). Receivers are
// read from the database at send time, so someone who left a moment ago isn't
// told. Nothing is sent when the club's polls module is off (`moduleOn`).
// Best effort: it never throws, and a failure here never fails the action.
import { clubShortName } from "../club-brand";
import type { NotifyInput } from "../notify-player";
import { notifyPlayer } from "../notify-player";
import { RECEIVER, actorName, short, whenLine } from "../polls/notify.ts";
import { notBlockedSql } from "../moderation/blocks.ts";
import type { Db } from "../polls/store.ts";

export type OpenMatchEvent =
  | { type: "published"; clubId: number; clubSlug: string; matchId: number; actorId: number }
  | { type: "joined"; clubId: number; clubSlug: string; matchId: number; actorId: number; nowFull: boolean }
  | { type: "left"; clubId: number; clubSlug: string; matchId: number; actorId: number }
  | { type: "cancelled"; clubId: number; clubSlug: string; matchId: number; actorId: number }
  | { type: "slotOpen"; clubId: number; clubSlug: string; matchId: number; actorId: number };

export type OpenMatchNotifyDeps = {
  notify?: (playerId: number, input: NotifyInput) => Promise<unknown>;
  clubName?: () => string;
  /** Whether the club has the polls module on (and the deployment allows it). Default: yes (the endpoints already checked). */
  moduleOn?: () => Promise<boolean>;
};

/** The most people one "a game needs players" notice goes to (a club has dozens; this is a seatbelt). */
export const PUBLISH_FAN_OUT = 500;

/** A full game's slot-freed notice goes out at most once in this long (minutes). */
export const SLOT_FREED_COOLDOWN_MINUTES = 30;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The notices for one event: who gets which. The database is only read; sending is the caller's. */
export async function openMatchNotices(db: Db, event: OpenMatchEvent, { clubName = clubShortName }: Pick<OpenMatchNotifyDeps, "clubName"> = {}): Promise<{ to: number; input: NotifyInput }[]> {
  const head = (
    await db.query(`SELECT starts_at, slots, filled, place, level, cancelled_at, created_by FROM open_matches WHERE tenant_id = $1 AND id = $2`, [event.clubId, event.matchId])
  ).rows[0];
  if (!head) return [];
  const startsAt = new Date(head.starts_at as string).toISOString();
  const free = Math.max(0, Number(head.slots) - Number(head.filled));
  const where = `${whenLine(startsAt)}${head.place ? `, ${String(head.place)}` : ""}`;
  const actor = await actorName(db, event.actorId);
  const club = clubName();
  const path = `/c/${event.clubSlug}/open-matches/${event.matchId}`;
  const base = { kind: "roster", clubName: club, ...(actor ? { actor } : {}), path, group: `open-match:${event.matchId}` } as const;
  const who = actor ?? "Someone";

  if (event.type === "published") {
    // A game that is already full, cancelled or begun needs no one.
    if (head.cancelled_at || Date.parse(startsAt) <= Date.now() || free === 0) return [];
    const people = await db.query(`SELECT DISTINCT cm.user_id FROM club_members cm WHERE ${RECEIVER} LIMIT ${PUBLISH_FAN_OUT}`, [event.clubId, event.actorId]);
    const input: NotifyInput = {
      ...base,
      type: "openMatch",
      title: actor ? `${actor} needs ${plural(free, "more player", "more players")}` : "A game needs players",
      body: `${where}${head.level ? `. Level: ${String(head.level)}` : ""}. Tap to join.`,
      preview: short(where, 100),
    };
    return people.rows.map((r) => ({ to: Number(r.user_id), input }));
  }

  if (event.type === "slotOpen") {
    // Only a game that still has a free slot, is not cancelled and has not begun needs anyone.
    if (head.cancelled_at || Date.parse(startsAt) <= Date.now() || free === 0) return [];
    // Claim the notice: one UPDATE decides who sends, so a retry or a join-and-leave loop tells the club once.
    const claimed = await db.query(
      `UPDATE open_matches SET slot_freed_notified_at = now()
        WHERE tenant_id = $1 AND id = $2 AND cancelled_at IS NULL AND starts_at > now() AND filled < slots
          AND (slot_freed_notified_at IS NULL OR slot_freed_notified_at < now() - interval '${SLOT_FREED_COOLDOWN_MINUTES} minutes')
        RETURNING id`,
      [event.clubId, event.matchId],
    );
    if (!claimed.rows[0]) return [];
    // Members who can see the game (not blocked either way with its poster), who are not in it, never the person who left.
    const people = await db.query(
      `SELECT DISTINCT cm.user_id FROM club_members cm
        WHERE ${RECEIVER} AND ${notBlockedSql("$3", "cm.user_id")}
          AND NOT EXISTS (SELECT 1 FROM open_match_players mp WHERE mp.tenant_id = $1 AND mp.match_id = $4 AND mp.player_id = cm.user_id)
        LIMIT ${PUBLISH_FAN_OUT}`,
      [event.clubId, event.actorId, Number(head.created_by), event.matchId],
    );
    // The person who left is not named: they gave a slot back, they did not announce it.
    const input: NotifyInput = {
      kind: "roster",
      clubName: club,
      path,
      group: base.group,
      type: "openMatchSlot",
      title: "A spot opened in a game",
      body: `${where}. ${plural(free, "slot is", "slots are")} free. Tap to join.`,
      preview: short(where, 100),
    };
    return people.rows.map((r) => ({ to: Number(r.user_id), input }));
  }

  // The others in the game: its players, active members with live accounts, never the actor, blocked or suspended.
  const inGame = async (onlyPoster: boolean) =>
    (
      await db.query(
        `SELECT DISTINCT mp.player_id AS user_id
           FROM open_match_players mp
           JOIN open_matches m ON m.tenant_id = mp.tenant_id AND m.id = mp.match_id
           JOIN club_members cm ON cm.tenant_id = mp.tenant_id AND cm.user_id = mp.player_id
          WHERE mp.match_id = $3 AND ${RECEIVER}${onlyPoster ? " AND mp.player_id = m.created_by" : ""}`,
        [event.clubId, event.actorId, event.matchId],
      )
    ).rows.map((r) => Number(r.user_id));

  if (event.type === "joined" && !event.nowFull) {
    const to = await inGame(true);
    const input: NotifyInput = { ...base, type: "openMatchJoined", title: `${who} joined your match`, body: `${where}. ${plural(free, "slot", "slots")} left.`, push: false };
    return to.map((id) => ({ to: id, input }));
  }
  if (event.type === "joined") {
    const to = await inGame(false);
    const input: NotifyInput = { ...base, type: "openMatchFull", title: "Your match is full", body: `${where}. Everyone is in, see you there.`, push: false };
    return to.map((id) => ({ to: id, input }));
  }
  if (event.type === "left") {
    const to = await inGame(false);
    const input: NotifyInput = { ...base, type: "openMatchLeft", title: `${who} left the match`, body: `${where}. ${plural(free, "slot is", "slots are")} open again.`, push: false };
    return to.map((id) => ({ to: id, input }));
  }
  // cancelled: those who had joined (the poster did it, so is never in the list).
  const to = await inGame(false);
  const input: NotifyInput = { ...base, type: "openMatchCancelled", title: `${who} cancelled the match`, body: `${where} is off.` };
  return to.map((id) => ({ to: id, input }));
}

/** Works out and sends the notices for one event; returns how many people were told. Never throws. */
export async function tellAboutOpenMatches(db: Db, event: OpenMatchEvent, deps: OpenMatchNotifyDeps = {}): Promise<number> {
  try {
    if (deps.moduleOn && !(await deps.moduleOn())) return 0;
    const notices = await openMatchNotices(db, event, deps);
    const send = deps.notify ?? notifyPlayer;
    let told = 0;
    for (const n of notices) {
      try {
        await send(n.to, n.input);
        told++;
      } catch (err) {
        console.error("[open-matches] notice failed:", err instanceof Error ? err.message : "unknown error");
      }
    }
    return told;
  } catch (err) {
    console.error("[open-matches] notices failed:", err instanceof Error ? err.message : "unknown error");
    return 0;
  }
}
