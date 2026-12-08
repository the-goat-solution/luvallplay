// Telling people about joining a club (build sheet item 1.2; docs/NOTIFICATIONS.md):
// - a new join request: the club's owners and admins (kind roster, type join_request);
// - a decision: the person who asked (kind roster, type join_answer).
//
// Every notice goes through notifyPlayer (lib/notify-player.ts), so the person's
// own choices rule: push only when they turned the roster kind on, a message in
// the Inbox's Notifications conversation unless they turned that off.
//
// What makes a notice safe to send, checked here for the person who would
// RECEIVE it:
// - never the one who acted (an admin who asked to join their own club, an
//   admin deciding);
// - a live account, not suspended (the same test the request list uses);
// - for an admin, the asker is not blocked by them or the other way round
//   (Social and Marketplace blocks, and a block made from a card in this
//   club): an admin who blocked someone isn't told about them. Other admins
//   still are, so a request is never lost.
// - the request is still what the notice says (still open, or decided that way).
// Each event is sent once: the caller fires it once, after the write committed.
//
// Best effort: it never throws, and a failure here never fails the action.
import { notifyPlayer, type NotifyInput } from "../notify-player";
import { notBlockedSql } from "../moderation/blocks.ts";
import { notSuspendedSql } from "../moderation/suspensions.ts";
import { DISPLAY_NAME_SQL } from "@luvallplay/core/stats-periods";
import { snippet } from "../social/notify.ts";

export type Db = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> };

export type JoinEvent =
  | { type: "requested"; requestId: number; clubId: number; clubSlug: string; clubName: string; actorId: number }
  | { type: "decided"; requestId: number; clubId: number; clubSlug: string; clubName: string; actorId: number; approved: boolean };

export type Notice = { to: number; input: NotifyInput };

/** The notices for one event (none when nobody should hear). The database is only read; sending is the caller's. */
export async function joinNotices(db: Db, event: JoinEvent): Promise<Notice[]> {
  if (event.type === "requested") {
    const req = await db.query(
      `SELECT jr.message, ${DISPLAY_NAME_SQL} AS name
         FROM club_join_requests jr JOIN players p ON p.id = jr.player_id AND p.deleted_at IS NULL
        WHERE jr.tenant_id = $1 AND jr.id = $2 AND jr.player_id = $3 AND jr.status = 'pending'`,
      [event.clubId, event.requestId, event.actorId],
    );
    const r = req.rows[0];
    if (!r) return [];
    const name = String(r.name ?? "");
    // Owners and admins of this club, live and not suspended, who haven't blocked the asker (nor been blocked by them).
    const admins = await db.query(
      `SELECT DISTINCT a.id FROM club_roles cr JOIN players a ON a.id = cr.player_id AND a.deleted_at IS NULL
        WHERE cr.tenant_id = $1 AND cr.role IN ('owner', 'admin') AND a.id <> $2
          AND ${notSuspendedSql("a.id", "social")}
          AND ${notBlockedSql("$2", "a.id")}
        ORDER BY a.id`,
      [event.clubId, event.actorId],
    );
    const note = r.message ? snippet(r.message, 140) : "";
    return admins.rows.map((a) => ({
      to: Number(a.id),
      input: {
        kind: "roster",
        type: "join_request",
        clubName: event.clubName,
        title: `${name} asked to join ${event.clubName}`,
        body: note || "Tap to approve or decline.",
        ...(note ? { preview: snippet(note, 100) } : {}),
        actor: name,
        // Settings holds the club's requests with either navigation (screens/settings).
        path: "/settings",
        // Later requests replace this one on the phone instead of stacking.
        group: `join:club:${event.clubId}`,
      },
    }));
  }

  const { rows } = await db.query(
    `SELECT jr.player_id FROM club_join_requests jr JOIN players p ON p.id = jr.player_id AND p.deleted_at IS NULL
      WHERE jr.tenant_id = $1 AND jr.id = $2 AND jr.status = $3 AND jr.decided_by = $4 AND jr.player_id <> $4
        AND ${notSuspendedSql("p.id", "social")}`,
    [event.clubId, event.requestId, event.approved ? "approved" : "declined", event.actorId],
  );
  const to = rows[0] ? Number(rows[0].player_id) : null;
  if (to === null) return [];
  return [
    {
      to,
      input: {
        kind: "roster",
        type: "join_answer",
        clubName: event.clubName,
        title: event.approved ? `You're in: ${event.clubName} said yes` : `${event.clubName} didn't take your request`,
        body: event.approved ? "Tap to open the club." : "You can ask again in a week, or ask the club for its invite link.",
        // The admin's name is never shown: the answer is the club's.
        path: `/c/${event.clubSlug}`,
      },
    },
  ];
}

export type JoinNotifyDeps = { notify?: (playerId: number, input: NotifyInput) => Promise<unknown> };

/** Works out and sends the notices for one event. Never throws; answers how many were sent. */
export async function tellAboutJoin(db: Db, event: JoinEvent, deps: JoinNotifyDeps = {}): Promise<number> {
  try {
    const notices = await joinNotices(db, event);
    let sent = 0;
    for (const n of notices) {
      try {
        await (deps.notify ?? notifyPlayer)(n.to, n.input);
        sent++;
      } catch (err) {
        console.error("[club-join] notice failed:", err instanceof Error ? err.message : "unknown error");
      }
    }
    return sent;
  } catch (err) {
    console.error("[club-join] notices failed:", err instanceof Error ? err.message : "unknown error");
    return 0;
  }
}
