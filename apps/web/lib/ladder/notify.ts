// Telling people about the pairs ladder and challenge matches (build sheet
// item 2.8, module `polls`; docs/NOTIFICATIONS.md). Every change that affects
// another person tells them, sent by the caller AFTER the change committed and
// only by the call that made it (a repeat that finds nothing to change returns
// no event, so nobody is told twice):
//
//   pairInvited         the person asked to be a pair (a push: it needs an answer)
//   pairAnswered        the person who asked (Inbox: yes or no)
//   pairEnded           the other player (Inbox); both players when an admin
//                       ended it or a player left the club
//   challenged          both players of the challenged pair (a push: it needs an
//                       answer within 7 days; it says that silence gives the
//                       challenger their place, and so would a decline once the
//                       pair is past its free one)
//   challengeAnswered   both players of the challenging pair (Inbox: accepted,
//                       with the game to play, or declined); on a yes the
//                       answering person's partner too (Inbox); on a decline that
//                       gave up the place, the challengers and the decliner's
//                       partner (Inbox, a "result": who is where now)
//   challengeCancelled  the other pair (taken back, or a pair left the ladder,
//                       or an admin cancelled it)
//   challengeLapsed     both pairs, system (Inbox: nobody answered; a forfeit win
//                       for the challenger, or nothing moved)
//   challengeExpired    both pairs, system (Inbox: the accepted game wasn't played in time)
//   challengeSettled    all four players, system (Inbox: who won, whether the pairs
//                       swapped, the bonus points)
//   challengeReminder   both players of the challenged pair, once, when under 2 days
//                       are left to answer (a push: the place is at stake). Said
//                       plainly: if nobody answers, the challenger takes your place.
//                       The challenge's issuer is the actor, so anyone blocked
//                       either way with them is not told, as for `challenged`.
//   playReminder        all four players, once, when under 2 days are left to play
//                       an accepted game (a push too: it is a nudge; nobody's place is at
//                       stake, the challenge just ends). System, like the expiry it warns of.
//   pairPaused          the other player of the pair (Inbox): your partner paused the pair until <date>
//   pauseEnded          the other player when it was ended early; both players when it ran out (Inbox): the pair
//                       is back, and nobody can challenge it for 3 days
//   challengeCancelled  (why: "paused") the OTHER pair only: the pair paused for a holiday, your challenge was cancelled,
//                       nobody moves, no points; says plainly why and until when
//   seasonEnded         both players of every pair on the season's final table, once, system (Inbox, a "result"):
//                       "The season ended: you finished #N with X points; points are back to zero, places are kept"
//
// The two reminders are claimed by the sweep in the same UPDATE that checks the
// challenge is still open (store.ts), so a retried or parallel run sends neither
// twice; the notice re-checks the status when it is built, so one for a challenge
// that was answered a moment ago says nothing.
//
// Pair and challenge notices use the "challenge" kind (the person's own "Tell me
// about" switch rules the push, off until they turn it on); lapses, expiries,
// places given up by a decline and results use the "result" kind. Every notice opens /c/<club>/play (the Play page, where the ladder card is).
//
// Who is never told: the person who did it; anyone who isn't an active member
// with a live account of this club; anyone blocked either way with the actor, or
// suspended (the same RECEIVER rule as lib/polls/notify.ts). System events have
// no actor (id 0), so all of their players are told. A person the receiver has
// blocked (or who blocked them), or whose account is gone, is named "a player" in
// the text. Receivers are read from the database at send time. Nothing is sent
// when the club's polls module is off (`moduleOn`). Best effort: it never
// throws, and a failure here never fails the action.
import { DISPLAY_NAME_SQL } from "@luvallplay/core/stats-periods";
import { LADDER_RULES } from "@luvallplay/core/ladder";
import { clubLocale, clubShortName } from "../club-brand";
import { CLUB_TIME_ZONE } from "../constants";
import type { NotifyInput } from "../notify-player";
import { notifyPlayer } from "../notify-player";
import { blockedEitherWay } from "../moderation/blocks.ts";
import { RECEIVER, actorName } from "../polls/notify.ts";
import type { Db } from "../polls/store.ts";
import { declineGivesPlace, type LadderEvent } from "./store.ts";

export type LadderNotifyEvent = LadderEvent & { clubId: number; clubSlug: string };

export type LadderNotifyDeps = {
  notify?: (playerId: number, input: NotifyInput) => Promise<unknown>;
  clubName?: () => string;
  /** Whether the club has the polls module on (and the deployment allows it). Default: yes. */
  moduleOn?: () => Promise<boolean>;
};

type Row = Record<string, unknown>;
type Pair = { id: number; name: string | null; position: number | null; a: number; b: number };

const pairOf = (r: Row): Pair => ({ id: Number(r.id), name: (r.name as string | null) ?? null, position: r.position === null ? null : Number(r.position), a: Number(r.player_a), b: Number(r.player_b) });

async function loadPair(db: Db, clubId: number, id: number): Promise<Pair | null> {
  const r = (await db.query(`SELECT id, name, position, player_a, player_b FROM ladder_pairs WHERE tenant_id = $1 AND id = $2`, [clubId, id])).rows[0];
  return r ? pairOf(r) : null;
}

async function displayName(db: Db, id: number): Promise<string | null> {
  const r = (await db.query(`SELECT ${DISPLAY_NAME_SQL} AS name FROM players p WHERE p.id = $1 AND p.deleted_at IS NULL`, [id])).rows[0];
  return String(r?.name ?? "").trim() || null;
}

/** A pair as one receiver may name it: its own name, else the two players' names ("a player" for one the receiver has blocked or whose account is gone). */
async function labelFor(db: Db, pair: Pair, receiverId: number): Promise<string> {
  if (pair.name) return pair.name;
  const names: string[] = [];
  for (const id of [pair.a, pair.b]) {
    if (id === receiverId) {
      names.push("you");
      continue;
    }
    const n = (await blockedEitherWay(db, receiverId, id)) ? null : await displayName(db, id);
    names.push(n ?? "a player");
  }
  return names.join(" and ");
}

/** "Tue 29 Dec" in the club's time zone (the day a pause ends: the pair is back from then). */
export function dayLine(iso: string): string {
  // Built from parts, so the wording doesn't move with the runtime's locale data.
  const parts = Object.fromEntries(new Intl.DateTimeFormat(clubLocale(), { timeZone: CLUB_TIME_ZONE, weekday: "short", day: "numeric", month: "short" }).formatToParts(new Date(iso)).map((p) => [p.type, p.value]));
  return `${parts.weekday} ${parts.day} ${parts.month}`;
}

const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : n % 10 === 1 ? "st" : n % 10 === 2 ? "nd" : n % 10 === 3 ? "rd" : "th"}`;

/** The notices for one event: who gets which. The database is only read; sending is the caller's. */
export async function ladderNotices(db: Db, event: LadderNotifyEvent, { clubName = clubShortName }: Pick<LadderNotifyDeps, "clubName"> = {}): Promise<{ to: number; input: NotifyInput }[]> {
  const club = clubName();
  // A reminder is the system's, but it is the challenger's challenge that started it: whoever the receiver blocked (or who blocked them) among the issuer is not told, as when it was issued.
  const issuer = event.type === "challengeReminder" ? Number((await db.query(`SELECT issued_by FROM ladder_challenges WHERE tenant_id = $1 AND id = $2`, [event.clubId, event.challengeId])).rows[0]?.issued_by ?? 0) : event.actorId;
  const actor = event.actorId > 0 ? await actorName(db, event.actorId) : null;
  const who = actor ?? "Someone";
  const path = `/c/${event.clubSlug}/play`;
  const base = { clubName: club, ...(actor ? { actor } : {}), path } as const;
  /** Members who may be told: live, active, not suspended, not blocked either way with the actor. */
  const receivers = async (ids: readonly number[]): Promise<number[]> => {
    const wanted = [...new Set(ids)].filter((id) => id !== issuer);
    if (wanted.length === 0) return [];
    const rows = (await db.query(`SELECT DISTINCT cm.user_id FROM club_members cm WHERE cm.user_id = ANY($3::int[]) AND ${RECEIVER}`, [event.clubId, issuer, wanted])).rows;
    return rows.map((r) => Number(r.user_id)).sort((x, y) => x - y);
  };
  const out: { to: number; input: NotifyInput }[] = [];

  // ── The season ended: every pair on the final table is told where it finished (the system's, so all its players) ──
  if (event.type === "seasonEnded") {
    const lines = (
      await db.query(
        `SELECT r.pair_id, r.position, r.points, lp.player_a, lp.player_b FROM ladder_season_results r JOIN ladder_pairs lp ON lp.tenant_id = r.tenant_id AND lp.id = r.pair_id
          WHERE r.tenant_id = $1 AND r.season_id = $2 ORDER BY r.position`,
        [event.clubId, event.seasonId],
      )
    ).rows;
    for (const l of lines) {
      const points = Number(l.points);
      for (const to of await receivers([Number(l.player_a), Number(l.player_b)]))
        out.push({
          to,
          input: {
            ...base, kind: "result", type: "ladderResult", push: false, group: `ladder-season:${event.seasonId}`,
            title: `The season ended: you finished #${Number(l.position)} with ${points} ${points === 1 ? "point" : "points"}`,
            body: "Points are back to zero; places are kept. You stay where you are on the ladder.",
          },
        });
    }
    return out;
  }

  // ── Pairs ──
  if (event.type === "pairInvited" || event.type === "pairAnswered" || event.type === "pairEnded" || event.type === "pairPaused" || event.type === "pauseEnded") {
    const pair = await loadPair(db, event.clubId, event.pairId);
    if (!pair) return [];
    const others = [pair.a, pair.b];
    const group = `ladder-pair:${pair.id}`;
    if (event.type === "pairInvited") {
      for (const to of await receivers(others)) out.push({ to, input: { ...base, kind: "challenge", type: "ladderPair", group, title: `${who} asked you to be a ladder pair`, body: "Say yes to join the club's pairs ladder together, or no thanks." } });
    } else if (event.type === "pairAnswered") {
      for (const to of await receivers(others)) {
        const placed = event.accepted && pair.position !== null ? ` You start at ${ordinal(pair.position)}.` : "";
        out.push({ to, input: { ...base, kind: "challenge", type: "ladderPair", group, push: false, title: event.accepted ? `${who} said yes to your ladder pair` : `${who} said no to your ladder pair`, body: event.accepted ? `You are on the pairs ladder together.${placed}` : "You can ask someone else." } });
      }
    } else if (event.type === "pairPaused") {
      for (const to of await receivers(others)) out.push({ to, input: { ...base, kind: "challenge", type: "ladderPair", group, push: false, title: `${who} paused your ladder pair until ${dayLine(event.until)}`, body: "Nobody can challenge you and you cannot challenge anyone while it lasts. Your place is kept. Either of you can end the pause early." } });
    } else if (event.type === "pauseEnded") {
      // Early: the other player (the actor knows). Ran out: both.
      const text = event.early
        ? { title: `${who} ended your ladder pause`, body: "You are back on the ladder. Nobody can challenge your pair for 3 days." }
        : { title: "Your ladder pause is over", body: "You are back on the ladder. Nobody can challenge your pair for 3 days; you can challenge a pair above you now." };
      for (const to of await receivers(others)) out.push({ to, input: { ...base, kind: "challenge", type: "ladderPair", group, push: false, ...text } });
    } else {
      const text =
        event.by === "player"
          ? { title: `${who} ended your ladder pair`, body: "You are both off the ladder, and any challenge your pair was in is cancelled. Pick a new partner to come back." }
          : event.by === "admin"
            ? { title: "A club admin took your pair off the ladder", body: "Any challenge your pair was in is cancelled. Pick a partner to come back." }
            : { title: "Your ladder pair has ended", body: "One of you is no longer an active member of the club, so the pair is off the ladder. Any challenge it was in is cancelled." };
      for (const to of await receivers(others)) out.push({ to, input: { ...base, kind: "challenge", type: "ladderPair", group, push: false, ...text } });
    }
    return out;
  }

  // ── Challenges ──
  const c = (await db.query(`SELECT id, challenger_pair_id, defender_pair_id, challenger_position, defender_position, status, forfeit, swapped, bonus, winner_pair_id, open_match_id FROM ladder_challenges WHERE tenant_id = $1 AND id = $2`, [event.clubId, event.challengeId])).rows[0];
  if (!c) return [];
  const challenger = await loadPair(db, event.clubId, Number(c.challenger_pair_id));
  const defender = await loadPair(db, event.clubId, Number(c.defender_pair_id));
  if (!challenger || !defender) return [];
  const group = `ladder-challenge:${Number(c.id)}`;
  const send = async (pair: Pair, other: Pair, input: (otherLabel: string) => Omit<NotifyInput, "clubName" | "path" | "group">, skip: readonly number[] = []) => {
    for (const to of await receivers([pair.a, pair.b])) {
      if (skip.includes(to)) continue;
      out.push({ to, input: { ...base, group, ...input(await labelFor(db, other, to)) } as NotifyInput });
    }
  };

  switch (event.type) {
    case "challenged": {
      // Said up front: what silence costs, and (past the free declines) what a decline costs.
      const costly = c.status === "pending" && (await declineGivesPlace(db, event.clubId, { id: Number(c.id), challengerPairId: challenger.id, defenderPairId: defender.id }, new Date()));
      await send(defender, challenger, (l) => ({
        kind: "challenge", type: "ladderChallenge",
        title: `${l} challenged your pair`,
        body: `They are ${ordinal(Number(c.challenger_position))} on the ladder, you are ${ordinal(Number(c.defender_position))}. Accept or decline within ${LADDER_RULES.respondDays} days; if nobody answers, they take your place.${costly ? ` Your pair already declined a challenge in the last ${LADDER_RULES.declineWindowDays} days, so declining this one also gives them your place.` : ""}`,
      }));
      break;
    }
    case "challengeAnswered":
      if (!event.accepted && c.swapped === true) {
        // A decline past the free ones: the challenger took the place. Both challengers, and the decliner's partner.
        const cNow = (await loadPair(db, event.clubId, challenger.id))?.position;
        const dNow = (await loadPair(db, event.clubId, defender.id))?.position;
        await send(challenger, defender, (l) => ({
          kind: "result", type: "ladderResult", push: false,
          title: `${l} declined: you take their place`,
          body: `They had already declined a challenge in the last ${LADDER_RULES.declineWindowDays} days, so this decline gives up their place.${cNow != null ? ` You are now ${ordinal(cNow)}.` : ""} No ladder points without a game.`,
        }));
        await send(defender, challenger, (l) => ({
          kind: "result", type: "ladderResult", push: false,
          title: `Your pair declined ${l}'s challenge and gave up your place`,
          body: `Your pair had already used its free decline for the last ${LADDER_RULES.declineWindowDays} days.${dNow != null ? ` You are now ${ordinal(dNow)}.` : ""}`,
        }));
      } else if (event.accepted) {
        // Both players of the challenging pair, and the answering person's partner (the game is theirs too).
        await send(challenger, defender, (l) => ({ kind: "challenge", type: "ladderChallenge", push: false, title: `${l} accepted your challenge`, body: `Play the game and enter the score within ${LADDER_RULES.playDays} days. If you win you swap places.` }));
        await send(defender, challenger, (l) => ({ kind: "challenge", type: "ladderChallenge", push: false, title: `Your pair accepted ${l}'s challenge`, body: `Play the game and enter the score within ${LADDER_RULES.playDays} days.` }));
      } else {
        await send(challenger, defender, (l) => ({ kind: "challenge", type: "ladderChallenge", push: false, title: `${l} declined your challenge`, body: `You can challenge them again in ${LADDER_RULES.declineCooldownDays} days, or another pair now.` }));
      }
      break;
    case "challengeCancelled": {
      if (event.why === "paused") {
        // The pair that paused knows (it confirmed); only the OTHER pair is told, and why, in plain words.
        const pausedPair = event.pausedPairId === defender.id ? defender : challenger;
        const other = pausedPair.id === defender.id ? challenger : defender;
        const until = (await db.query(`SELECT paused_until FROM ladder_pairs WHERE tenant_id = $1 AND id = $2`, [event.clubId, pausedPair.id])).rows[0]?.paused_until;
        const back = until ? ` until ${dayLine(new Date(until as string).toISOString())}` : "";
        await send(other, pausedPair, (l) => ({
          kind: "challenge", type: "ladderChallenge", push: false,
          title: `Your challenge was cancelled: ${l} went on a holiday pause`,
          body: `${l} paused their ladder place${back}, so the challenge ended. Nobody moves and nobody gets points. You can challenge another pair now.`,
        }));
        break;
      }
      const text = (l: string) =>
        event.why === "withdrawn"
          ? { title: `${l} took back their challenge`, body: "Nothing changes on the ladder." }
          : event.why === "admin"
            ? { title: "A club admin cancelled a challenge", body: "Nothing changes on the ladder." }
            : { title: "A challenge was cancelled", body: "A pair in it has left the ladder. Nothing changes on the ladder." };
      // Taken back by the challenger: only the defenders hear. Otherwise both pairs, but the actor.
      await send(defender, challenger, (l) => ({ kind: "challenge", type: "ladderChallenge", push: false, ...text(l) }));
      if (event.why !== "withdrawn") await send(challenger, defender, (l) => ({ kind: "challenge", type: "ladderChallenge", push: false, ...text(l) }));
      break;
    }
    case "challengeLapsed": {
      const forfeit = c.forfeit === true;
      await send(challenger, defender, (l) => ({
        kind: "result", type: "ladderResult", push: false,
        title: forfeit ? `${l} didn't answer: you win by forfeit` : `${l} didn't answer your challenge`,
        body: forfeit ? `You swap places and are now ${ordinal(Number(c.defender_position))}. No bonus points for a forfeit.` : `Nothing moves: a pair climbs without playing at most once every ${LADDER_RULES.forfeitCooldownDays} days.`,
      }));
      await send(defender, challenger, (l) => ({
        kind: "result", type: "ladderResult", push: false,
        title: forfeit ? `You didn't answer ${l}'s challenge in time` : `${l}'s challenge to you lapsed`,
        body: forfeit ? `It counts as a forfeit win for them. You swap places and are now ${ordinal(Number(c.challenger_position))}.` : "Nothing moves on the ladder.",
      }));
      break;
    }
    case "challengeExpired":
      await send(challenger, defender, (l) => ({ kind: "result", type: "ladderResult", push: false, title: `Your game against ${l} wasn't played in time`, body: "The challenge has ended and nothing moves on the ladder." }));
      await send(defender, challenger, (l) => ({ kind: "result", type: "ladderResult", push: false, title: `Your game against ${l} wasn't played in time`, body: "The challenge has ended and nothing moves on the ladder." }));
      break;
    case "challengeReminder": {
      // Only while it still waits: answered, withdrawn or lapsed since the sweep claimed it, nothing is left to remind of.
      if (c.status !== "pending") break;
      await send(defender, challenger, (l) => ({
        kind: "challenge", type: "ladderChallenge",
        title: `About 2 days left to answer ${l}'s challenge`,
        body: "If nobody answers, they take your place without playing. Accept or decline before time runs out.",
      }));
      break;
    }
    case "playReminder": {
      if (c.status !== "accepted") break;
      for (const [pair, other] of [[challenger, defender], [defender, challenger]] as const)
        await send(pair, other, (l) => ({ kind: "challenge", type: "ladderChallenge", title: `About 2 days left to play ${l}`, body: "Play your ladder game and enter the score, or the challenge ends and nobody moves." }));
      break;
    }
    case "challengeSettled": {
      const winner = Number(c.winner_pair_id) === challenger.id ? challenger : defender;
      const swapped = c.swapped === true;
      const bonus = Number(c.bonus);
      for (const [pair, other] of [[challenger, defender], [defender, challenger]] as const) {
        const won = winner.id === pair.id;
        const fresh = await loadPair(db, event.clubId, pair.id);
        const place = fresh?.position != null ? ` You are ${ordinal(fresh.position)} on the ladder.` : "";
        await send(pair, other, (l) =>
          won
            ? { kind: "result", type: "ladderResult", push: false, title: `You won the ladder challenge against ${l}`, body: `${swapped ? "You swapped places. " : ""}${bonus > 0 ? `+${bonus} ladder points.` : ""}${place}`.trim() }
            : { kind: "result", type: "ladderResult", push: false, title: `${l} won the ladder challenge`, body: `${swapped ? "You swapped places." : "Your place on the ladder is unchanged."}${place}`.trim() },
        );
      }
      break;
    }
  }
  return out;
}

/** Works out and sends the notices for one event; returns how many people were told. Never throws. */
export async function tellAboutLadder(db: Db, event: LadderNotifyEvent, deps: LadderNotifyDeps = {}): Promise<number> {
  try {
    if (deps.moduleOn && !(await deps.moduleOn())) return 0;
    const notices = await ladderNotices(db, event, deps);
    const send = deps.notify ?? notifyPlayer;
    let told = 0;
    for (const n of notices) {
      try {
        await send(n.to, n.input);
        told++;
      } catch (err) {
        console.error("[ladder] notice failed:", err instanceof Error ? err.message : "unknown error");
      }
    }
    return told;
  } catch (err) {
    console.error("[ladder] notices failed:", err instanceof Error ? err.message : "unknown error");
    return 0;
  }
}
