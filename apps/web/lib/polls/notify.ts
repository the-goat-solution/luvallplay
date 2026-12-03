// Telling people about polls and lineups (build sheet item 1.7, module `polls`;
// docs/NOTIFICATIONS.md). Four events, each sent by the caller AFTER the change
// committed and only by the call that made the change (a retry that finds
// nothing to change returns no event, so nobody is told twice):
//
//   poll opened      every active member (push: it needs an answer)
//   poll closed      members who answered, with the best time (Inbox only)
//   lineup published the people on it and on the waiting list, each with their
//                    own place (Inbox only)
//   spot opened      the person who moved up from the waiting list onto a court
//                    (push: it needs a response, take the place or leave it)
//
// All use the "roster" kind, so a person's own "Tell me about" switch rules the
// push. Result notices are not repeated here: a match result is the Arena's
// ("result" kind, lib/arena-db.ts); a poll has no result of its own.
//
// Who is never told: the person who did it; anyone who isn't an active member
// with a live account of this club (a junior has no account and no member row);
// anyone blocked either way with the actor, or suspended (the same helpers
// Community uses: notBlockedSql, notSuspendedSql). Receivers are read from the
// database at send time, so someone who left a moment ago isn't told.
// Nothing is sent when the club's polls module is off (`moduleOn`).
//
// Best effort: it never throws, and a failure here never fails the action.
import { DISPLAY_NAME_SQL } from "@luvallplay/core/stats-periods";
import { notifyPlayer, type NotifyInput } from "../notify-player";
import { clubLocale, clubShortName } from "../club-brand";
import { CLUB_TIME_ZONE } from "../constants";
import { notBlockedSql } from "../moderation/blocks.ts";
import { notSuspendedSql } from "../moderation/suspensions.ts";
import type { Db } from "./store.ts";

export type PollEvent =
  | { type: "opened"; clubId: number; pollId: number; actorId: number; title: string; firstStartsAt: string; options: number }
  | { type: "closed"; clubId: number; pollId: number; actorId: number; title: string; bestStartsAt: string | null }
  | { type: "lineup"; clubId: number; pollId: number; actorId: number; title: string }
  | { type: "spot"; clubId: number; pollId: number; actorId: number; playerId: number };

export type PollNotifyDeps = {
  notify?: (playerId: number, input: NotifyInput) => Promise<unknown>;
  clubName?: () => string;
  /** Whether the club has the polls module on (and the deployment allows it). Default: yes (the endpoints already checked). */
  moduleOn?: () => Promise<boolean>;
};

/** "Tue 8 Dec, 7:00 pm" in the club's time zone. */
export function whenLine(iso: string): string {
  // Built from parts, so the wording doesn't move with the runtime's locale data.
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat(clubLocale(), { timeZone: CLUB_TIME_ZONE, weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true })
      .formatToParts(new Date(iso))
      .map((p) => [p.type, p.value]),
  );
  return `${parts.weekday} ${parts.day} ${parts.month}, ${parts.hour}:${parts.minute} ${String(parts.dayPeriod).toLowerCase()}`;
}

export const short = (text: string, max: number) => {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

/**
 * Members of the club who may be told by `actorId`: active, a live account, not
 * blocked either way with the actor, not suspended. `extra` narrows further
 * (it may use $3 and the alias `cm`).
 */
export const RECEIVER = `cm.tenant_id = $1 AND cm.status = 'active' AND cm.user_id <> $2
     AND EXISTS (SELECT 1 FROM players rp WHERE rp.id = cm.user_id AND rp.deleted_at IS NULL)
     AND ${notBlockedSql("$2", "cm.user_id")} AND ${notSuspendedSql("cm.user_id", "social")}`;

export async function actorName(db: Db, actorId: number): Promise<string | null> {
  const r = (await db.query(`SELECT ${DISPLAY_NAME_SQL} AS name FROM players p WHERE p.id = $1 AND p.deleted_at IS NULL`, [actorId])).rows[0];
  const name = String(r?.name ?? "").trim();
  return name || null;
}

/** The notices for one event: who gets which. The database is only read; sending is the caller's. */
export async function pollNotices(db: Db, event: PollEvent, { clubName = clubShortName }: Pick<PollNotifyDeps, "clubName"> = {}): Promise<{ to: number; input: NotifyInput }[]> {
  const club = clubName();
  const path = `/polls/${event.pollId}`;

  if (event.type === "opened") {
    const [people, actor] = await Promise.all([
      db.query(`SELECT DISTINCT cm.user_id FROM club_members cm WHERE ${RECEIVER}`, [event.clubId, event.actorId]),
      actorName(db, event.actorId),
    ]);
    const input: NotifyInput = {
      kind: "roster",
      type: "poll",
      clubName: club,
      title: actor ? `${actor} asked when you can play` : "When can you play?",
      body: `${short(event.title, 80)}: ${event.options} time${event.options === 1 ? "" : "s"}, from ${whenLine(event.firstStartsAt)}. Tell us which suit you.`,
      preview: short(event.title, 100),
      ...(actor ? { actor } : {}),
      path,
      group: `poll:${event.pollId}`,
    };
    return people.rows.map((r) => ({ to: Number(r.user_id), input }));
  }

  if (event.type === "closed") {
    const [people, actor] = await Promise.all([
      db.query(
        `SELECT DISTINCT cm.user_id FROM club_members cm
          WHERE ${RECEIVER} AND EXISTS (SELECT 1 FROM poll_votes v WHERE v.tenant_id = $1 AND v.poll_id = $3 AND v.player_id = cm.user_id)`,
        [event.clubId, event.actorId, event.pollId],
      ),
      actorName(db, event.actorId),
    ]);
    const input: NotifyInput = {
      kind: "roster",
      type: "pollClosed",
      clubName: club,
      title: `Answers closed: ${short(event.title, 80)}`,
      body: event.bestStartsAt ? `The best time is ${whenLine(event.bestStartsAt)}. The lineup comes next.` : "Nobody could agree on a time yet. The club will be in touch.",
      ...(actor ? { actor } : {}),
      path,
      group: `poll:${event.pollId}`,
      push: false,
    };
    return people.rows.map((r) => ({ to: Number(r.user_id), input }));
  }

  if (event.type === "lineup") {
    const [people, actor] = await Promise.all([
      db.query(
        `SELECT e.player_id, e.status, e.court, e.wait_position, o.starts_at
           FROM poll_lineups l
           JOIN poll_lineup_entries e ON e.tenant_id = l.tenant_id AND e.lineup_id = l.id
           JOIN poll_options o ON o.tenant_id = l.tenant_id AND o.poll_id = l.poll_id AND o.id = l.option_id
           JOIN club_members cm ON cm.tenant_id = e.tenant_id AND cm.user_id = e.player_id
          WHERE l.tenant_id = $1 AND l.poll_id = $3 AND l.published_at IS NOT NULL AND e.status IN ('playing', 'waiting') AND ${RECEIVER}`,
        [event.clubId, event.actorId, event.pollId],
      ),
      actorName(db, event.actorId),
    ]);
    return people.rows.map((r) => {
      const when = whenLine(String(r.starts_at instanceof Date ? r.starts_at.toISOString() : r.starts_at));
      const playing = r.status === "playing";
      return {
        to: Number(r.player_id),
        input: {
          kind: "roster",
          type: "lineup",
          clubName: club,
          title: playing ? "You're in the lineup" : `You're on the waiting list (#${Number(r.wait_position)})`,
          body: playing
            ? `${short(event.title, 80)}: court ${Number(r.court)}, ${when}.`
            : `${short(event.title, 80)}, ${when}. You move up if someone drops out.`,
          preview: short(event.title, 100),
          ...(actor ? { actor } : {}),
          path,
          group: `lineup:${event.pollId}`,
          push: false,
        } satisfies NotifyInput,
      };
    });
  }

  // A spot opened: only the person who now plays, and only if they still are.
  const rows = (
    await db.query(
      `SELECT e.court, o.starts_at, p.title
         FROM poll_lineups l
         JOIN poll_lineup_entries e ON e.tenant_id = l.tenant_id AND e.lineup_id = l.id AND e.player_id = $3
         JOIN poll_options o ON o.tenant_id = l.tenant_id AND o.poll_id = l.poll_id AND o.id = l.option_id
         JOIN polls p ON p.tenant_id = l.tenant_id AND p.id = l.poll_id
         JOIN club_members cm ON cm.tenant_id = e.tenant_id AND cm.user_id = e.player_id
        WHERE l.tenant_id = $1 AND l.poll_id = $4 AND l.published_at IS NOT NULL AND e.status = 'playing' AND o.starts_at > now() AND ${RECEIVER}`,
      [event.clubId, event.actorId, event.playerId, event.pollId],
    )
  ).rows;
  if (!rows[0]) return [];
  return [
    {
      to: event.playerId,
      input: {
        kind: "roster",
        type: "spotOpened",
        clubName: club,
        title: "A spot opened up: you're in",
        body: `${short(String(rows[0].title), 80)}: court ${Number(rows[0].court)}, ${whenLine(String(rows[0].starts_at instanceof Date ? rows[0].starts_at.toISOString() : rows[0].starts_at))}. Can't make it now? Step out so the next person can play.`,
        path,
        group: `lineup:${event.pollId}`,
      },
    },
  ];
}

/** Works out and sends the notices for one event; returns how many people were told. Never throws. */
export async function tellAboutPolls(db: Db, event: PollEvent, deps: PollNotifyDeps = {}): Promise<number> {
  try {
    if (deps.moduleOn && !(await deps.moduleOn())) return 0;
    const notices = await pollNotices(db, event, deps);
    const send = deps.notify ?? notifyPlayer;
    let told = 0;
    for (const n of notices) {
      try {
        await send(n.to, n.input);
        told++;
      } catch (err) {
        console.error("[polls] notice failed:", err instanceof Error ? err.message : "unknown error");
      }
    }
    return told;
  } catch (err) {
    console.error("[polls] notices failed:", err instanceof Error ? err.message : "unknown error");
    return 0;
  }
}
