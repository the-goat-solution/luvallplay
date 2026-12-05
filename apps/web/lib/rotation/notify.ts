// Telling people about rotating-partner nights (build sheet item 2.3, module
// `round-robin`; docs/NOTIFICATIONS.md). Two events, each sent by the caller
// AFTER the change committed and only by the call that made it (starting a
// round that was already started, or finishing a finished night, is refused or
// changes nothing, so nobody is told twice):
//
//   roundStarted  every player of the night, once: those on a court are told
//                 their court, their partner and their opponents (push: they
//                 must walk to the court); those sitting the round out are told
//                 so (Inbox only: nothing to do). On a King of the Court night
//                 the notice also says how the player got there: moved up a
//                 court, moved down, or stays (the top court's winners, the
//                 bottom court's losers); nothing about it in round 1 or on
//                 coming back from sitting out
//   finished      every player: the night is over and where they came out
//                 (Inbox only; King of the Court: the court they reached too)
//
// Both use the "roster" kind, so a person's own "Tell me about" switch rules the
// push (off until they turn it on). Every notice opens /c/<club>/play, where the
// night's card shows the leaderboard and "my next match". A GET never changes
// anything there; the admin enters every score.
//
// Who is never told: the admin who did it (they are running the night), anyone
// who isn't an active member with a live account of this club, anyone blocked
// either way with the admin, or suspended (the same RECEIVER rule as polls).
// A partner or opponent the receiver has blocked (or who blocked them), or whose
// account is gone, is named "a player" in the text. Receivers are read from the
// database at send time. Nothing is sent when the club's round-robin module is
// off (`moduleOn`). Best effort: it never throws, and a failure here never fails
// the action.
import { DISPLAY_NAME_SQL } from "@luvallplay/core/stats-periods";
import { clubShortName } from "../club-brand";
import type { NotifyInput } from "../notify-player";
import { notifyPlayer } from "../notify-player";
import { notBlockedSql } from "../moderation/blocks.ts";
import { RECEIVER, actorName, short } from "../polls/notify.ts";
import type { Db } from "../polls/store.ts";
import { getForAdmin } from "./store.ts";

export type RotationEvent =
  | { type: "roundStarted"; clubId: number; clubSlug: string; eventId: number; round: number; actorId: number }
  | { type: "finished"; clubId: number; clubSlug: string; eventId: number; actorId: number };

export type RotationNotifyDeps = {
  notify?: (playerId: number, input: NotifyInput) => Promise<unknown>;
  clubName?: () => string;
  /** Whether the club has the round-robin module on (and the deployment allows it). Default: yes. */
  moduleOn?: () => Promise<boolean>;
};

const list = (names: string[]) => (names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

/** The notices for one event: who gets which. The database is only read; sending is the caller's. */
export async function rotationNotices(db: Db, event: RotationEvent, { clubName = clubShortName }: Pick<RotationNotifyDeps, "clubName"> = {}): Promise<{ to: number; input: NotifyInput }[]> {
  const head = (await db.query(`SELECT title, status, format FROM rotation_events WHERE tenant_id = $1 AND id = $2`, [event.clubId, event.eventId])).rows[0];
  if (!head) return [];
  const title = String(head.title);
  const king = head.format === "king_of_court";
  const club = clubName();
  const actor = await actorName(db, event.actorId);
  const base = { kind: "roster", clubName: club, ...(actor ? { actor } : {}), path: `/c/${event.clubSlug}/play`, group: `rotation:${event.eventId}` } as const;

  if (event.type === "finished") {
    if (head.status !== "finished") return [];
    const view = await getForAdmin(db, event.clubId, event.eventId, event.actorId);
    if (!view) return [];
    const told = await db.query(
      `SELECT DISTINCT ep.player_id AS user_id FROM rotation_event_players ep JOIN club_members cm ON cm.tenant_id = ep.tenant_id AND cm.user_id = ep.player_id
        WHERE ep.event_id = $3 AND ${RECEIVER}`,
      [event.clubId, event.actorId, event.eventId],
    );
    return told.rows.flatMap((r) => {
      const to = Number(r.user_id);
      const row = view.standings.find((s) => s.person.id === to);
      if (!row) return [];
      const ord = `${row.rank}${row.rank === 1 ? "st" : row.rank === 2 ? "nd" : row.rank === 3 ? "rd" : "th"}`;
      // King of the Court: the table is by the court reached, so say which one (court 1 is the King court).
      const where = king && row.court !== null ? (row.court === 1 ? " on the King court" : ` on court ${row.court}`) : "";
      const place = row.played > 0 ? `You finished ${ord}${where} with ${row.pointsFor} points.` : "Thanks for coming.";
      const input: NotifyInput = { ...base, type: "rotationFinished", title: `${title} is over`, body: `${place} Tap to see the final table.`, preview: short(place, 100), push: false };
      return [{ to, input }];
    });
  }

  // roundStarted: one notice per player of the round, read from the stored plan.
  const round = (await db.query(`SELECT id, status FROM rotation_rounds WHERE tenant_id = $1 AND event_id = $2 AND round_no = $3`, [event.clubId, event.eventId, event.round])).rows[0];
  if (!round || round.status === "pending") return [];
  const playing = await db.query(
    `SELECT mp.player_id AS user_id, mp.match_id, mt.court_no
       FROM rotation_match_players mp
       JOIN rotation_matches mt ON mt.tenant_id = mp.tenant_id AND mt.id = mp.match_id
       JOIN club_members cm ON cm.tenant_id = mp.tenant_id AND cm.user_id = mp.player_id
      WHERE mp.round_id = $3 AND ${RECEIVER}`,
    [event.clubId, event.actorId, round.id],
  );
  const out: { to: number; input: NotifyInput }[] = [];
  const label = `Round ${event.round}`;
  for (const r of playing.rows) {
    const to = Number(r.user_id);
    // The other three in the match, named only when the receiver may see them.
    const others = (
      await db.query(
        `SELECT mp.player_id, mp.side,
                CASE WHEN p.deleted_at IS NULL AND ${notBlockedSql("$2", "mp.player_id")} THEN ${DISPLAY_NAME_SQL} END AS name
           FROM rotation_match_players mp JOIN players p ON p.id = mp.player_id
          WHERE mp.tenant_id = $1 AND mp.match_id = $3 AND mp.player_id <> $2
          ORDER BY mp.side, mp.player_id`,
        [event.clubId, to, r.match_id],
      )
    ).rows;
    const mine = (await db.query(`SELECT side FROM rotation_match_players WHERE tenant_id = $1 AND match_id = $2 AND player_id = $3`, [event.clubId, r.match_id, to])).rows[0];
    const nameOf = (o: Record<string, unknown>) => String(o.name ?? "").trim() || "a player";
    const partner = others.filter((o) => o.side === mine?.side).map(nameOf);
    const against = others.filter((o) => o.side !== mine?.side).map(nameOf);
    // King of the Court: how they got here from the court they played last round (none in round 1 or after sitting out).
    let moved = "";
    if (king && event.round > 1) {
      const was = (
        await db.query(
          `SELECT mt.court_no FROM rotation_match_players mp
             JOIN rotation_matches mt ON mt.tenant_id = mp.tenant_id AND mt.id = mp.match_id
             JOIN rotation_rounds rr ON rr.tenant_id = mp.tenant_id AND rr.id = mp.round_id
            WHERE mp.tenant_id = $1 AND rr.event_id = $2 AND rr.round_no = $3 AND mp.player_id = $4`,
          [event.clubId, event.eventId, event.round - 1, to],
        )
      ).rows[0];
      if (was) {
        const from = Number(was.court_no);
        const now = Number(r.court_no);
        moved = now < from ? `You moved up from court ${from}. ` : now > from ? `You moved down from court ${from}. ` : now === 1 ? "You stay on the King court. " : `You stay on court ${now}. `;
      }
    }
    const input: NotifyInput = {
      ...base,
      type: "rotationRound",
      title: `${label}: court ${Number(r.court_no)}${king && Number(r.court_no) === 1 ? " (King court)" : ""}`,
      body: `${title}. ${moved}You play with ${list(partner)} against ${list(against)}.`,
      preview: short(`${moved}Court ${Number(r.court_no)} with ${list(partner)}`, 100),
    };
    out.push({ to, input });
  }
  const resting = await db.query(
    `SELECT b.player_id AS user_id FROM rotation_byes b JOIN club_members cm ON cm.tenant_id = b.tenant_id AND cm.user_id = b.player_id
      WHERE b.round_id = $3 AND ${RECEIVER}`,
    [event.clubId, event.actorId, round.id],
  );
  for (const r of resting.rows) {
    const input: NotifyInput = { ...base, type: "rotationRound", title: `${label}: you sit this one out`, body: `${title}. Take a breather, you are not on a court this round.`, push: false };
    out.push({ to: Number(r.user_id), input });
  }
  return out;
}

/** Works out and sends the notices for one event; returns how many people were told. Never throws. */
export async function tellAboutRotation(db: Db, event: RotationEvent, deps: RotationNotifyDeps = {}): Promise<number> {
  try {
    if (deps.moduleOn && !(await deps.moduleOn())) return 0;
    const notices = await rotationNotices(db, event, deps);
    const send = deps.notify ?? notifyPlayer;
    let told = 0;
    for (const n of notices) {
      try {
        await send(n.to, n.input);
        told++;
      } catch (err) {
        console.error("[rotation] notice failed:", err instanceof Error ? err.message : "unknown error");
      }
    }
    return told;
  } catch (err) {
    console.error("[rotation] notices failed:", err instanceof Error ? err.message : "unknown error");
    return 0;
  }
}
