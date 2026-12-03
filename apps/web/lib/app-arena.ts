// The players' app Arena (/api/v1/app/clubs/{club}/arena): the website's
// snapshot (lib/arena-state.ts) and the same actions as its POST /api/arena,
// from the same functions in lib/arena-db.ts.
import type { BodyOf } from "@luvallplay/api/contract";
import {
  ArenaError,
  T,
  acceptChallenge,
  askToPair,
  challengePlayer,
  declineChallenge,
  loadWorld,
  resolveTarget,
  singlesBlocker,
  answerAfterGame,
  callOffChallenge,
  cancelChallenge,
  cancelPairRequest,
  checkInNow,
  confirmScore,
  createPairCode,
  createPairInvite,
  disputeScore,
  enterPairCode,
  enterScore,
  invalidateWorld,
  joinPairInvite,
  leavePair,
  markRankSeen,
  postChallenge,
  renamePair,
  respondPairRequest,
} from "./arena-db";
import { buildArenaState, type ArenaState } from "./arena-state";
import { sql } from "./database";
import { hiddenFrom, hideInArena } from "./moderation/club-content.ts";
import { arenaReach } from "./arena-notify";
import { pairAskBlocker } from "./ranks";

export type ArenaAction = BodyOf<"arena.action">;
type Code = { code: string; expiresAt: string } | null;
export type ArenaResult = { ok: true; code: Code; state: ArenaState } | { ok: false; code: string };

/**
 * The board as this person sees it; polling may get a copy up to 3 s old
 * (their own status is always fresh). Players they blocked in the club (or
 * in Social) show without their pair's name and their challenges' notes.
 */
export async function arenaState(playerId: number, clubId: number | null): Promise<ArenaState> {
  const [state, hidden] = await Promise.all([buildArenaState({ id: playerId }, { maxAgeMs: 3000 }), hiddenFrom(sql, { clubId, viewerId: playerId })]);
  return hideInArena(state, hidden.all);
}

async function run(playerId: number, a: ArenaAction): Promise<Code> {
  switch (a.action) {
    case "pair_code": return createPairCode(playerId);
    case "pair_enter": await enterPairCode(playerId, a.code); return null;
    case "pair_invite": return createPairInvite(playerId);
    case "pair_join": await joinPairInvite(playerId, a.code); return null;
    case "checkin_now": await checkInNow(playerId, a.id); return null;
    case "pair_respond": await respondPairRequest(playerId, a.accept, a.from ? (await resolveTarget(personRef(a.from))) ?? -1 : undefined); return null;
    case "pair_cancel": await cancelPairRequest(playerId); return null;
    case "pair_leave": await leavePair(playerId); return null;
    case "pair_rename": await renamePair(playerId, a.name); return null;
    case "post": await postChallenge(playerId, a.days, a.note ?? ""); return null;
    case "cancel": await cancelChallenge(playerId, a.id); return null;
    case "accept": await acceptChallenge(playerId, a.id); return null;
    case "call_off": await callOffChallenge(playerId, a.id); return null;
    case "score": await enterScore(playerId, a.id, { posting: a.posting, accepting: a.accepting }); return null;
    case "retired": await enterScore(playerId, a.id, { retiredBy: a.retiredBy }); return null;
    case "confirm": await confirmScore(playerId, a.id); return null;
    case "dispute": await disputeScore(playerId, a.id, a.note ?? ""); return null;
    case "after": await answerAfterGame(playerId, a.id, a.keep, a.again); return null;
    case "rank_seen": await markRankSeen(playerId); return null;
    case "challenge_player": await challengePlayer(playerId, personRef(a.to), a.note ?? ""); return null;
    case "decline": await declineChallenge(playerId, a.id); return null;
    case "pair_ask": await askToPair(playerId, personRef(a.to)); return null;
  }
}

/** One action, then the fresh board. A rule the Arena refuses comes back as its code (409). */
export async function arenaAction(playerId: number, clubId: number | null, action: ArenaAction): Promise<ArenaResult> {
  invalidateWorld();
  try {
    const code = await run(playerId, action);
    invalidateWorld();
    const [state, hidden] = await Promise.all([buildArenaState({ id: playerId }), hiddenFrom(sql, { clubId, viewerId: playerId })]);
    return { ok: true, code: code ?? null, state: hideInArena(state, hidden.all) };
  } catch (err) {
    invalidateWorld();
    if (err instanceof ArenaError) return { ok: false, code: err.code };
    throw err;
  }
}

/** A person named in a request: an account id (a rank card) or a Social public id (a Social profile). */
export function personRef(who: string): { playerId?: number; publicId?: string } {
  return /^\d{1,10}$/.test(who) ? { playerId: Number(who) } : { publicId: who };
}

export type ArenaPerson = {
  isMe: boolean;
  partner: boolean;
  /** The singles challenge waiting or under way between the two (`mine`: the viewer sent it). */
  singles: { id: number; status: "open" | "accepted" | "live" | "awaiting" | "disputed"; mine: boolean } | null;
  /** Why the viewer can't send them a singles challenge now (an Arena code), or null. */
  singlesBlocker: string | null;
  /** A team-up request waiting between the two: the viewer sent it, or received it. */
  pairAsk: "sent" | "received" | null;
  /** Why the viewer can't ask them to team up now, or null. */
  pairBlocker: string | null;
};

/**
 * Where the viewer stands with one person in the Arena, for the buttons on that person's profile or rank
 * card ("Challenge to a singles game (1v1)", "Team up"): what is waiting between them and what isn't
 * allowed. Null when there's no such person in the club, or they can't deal with each other (blocked,
 * suspended): the buttons aren't offered. It names no one: the screen already shows who it is.
 */
export async function arenaPerson(viewerId: number, who: string): Promise<ArenaPerson | null> {
  const to = await resolveTarget(personRef(who));
  if (!to) return null;
  if (to === viewerId) return { isMe: true, partner: false, singles: null, singlesBlocker: "own", pairAsk: null, pairBlocker: "own" };
  const reach = await arenaReach(sql, viewerId, to);
  if (reach !== "ok") return null;
  const [world, asks, today] = await Promise.all([
    loadWorld(),
    sql.query(
      `SELECT owner_id, consumed_by FROM ${T.codes} WHERE purpose = 'pair' AND status = 'requested' AND expires_at > NOW()
         AND ((consumed_by = $1 AND owner_id = $2) OR (consumed_by = $2 AND owner_id = $1)) ORDER BY id DESC LIMIT 1;`,
      [viewerId, to],
    ),
    sql.query(`SELECT count(*)::int AS n FROM ${T.codes} WHERE purpose = 'pair' AND consumed_by = $1 AND consumed_at > NOW() - INTERVAL '1 day';`, [viewerId]),
  ]);
  const mine = world.activePairOf.get(viewerId);
  const theirs = world.activePairOf.get(to);
  const partner = Boolean(mine && mine.id === theirs?.id);
  const under = ["open", "accepted", "live", "awaiting", "disputed"];
  const between = world.challenges.find(
    (c) =>
      c.format === "singles" &&
      under.includes(c.status) &&
      ((c.postingPlayers[0] === viewerId && (c.invitedPlayer === to || c.acceptingPlayers?.[0] === to)) ||
        (c.postingPlayers[0] === to && (c.invitedPlayer === viewerId || c.acceptingPlayers?.[0] === viewerId))),
  );
  const ask = asks.rows[0];
  const pairAsk = ask ? (ask.consumed_by === viewerId ? "sent" : "received") : null;
  return {
    isMe: false,
    partner,
    singles: between ? { id: between.id, status: between.status as "open", mine: between.postingPlayers[0] === viewerId } : null,
    singlesBlocker: singlesBlocker(world, viewerId, to, reach),
    pairAsk,
    pairBlocker: pairAskBlocker({
      reach,
      partners: partner,
      busy: [mine, theirs].some((p) => p && world.challenges.some((c) => ["accepted", "live", "awaiting", "disputed"].includes(c.status) && (c.postingPair === p.id || c.acceptingPair === p.id))),
      asksToday: today.rows[0]?.n ?? 0,
      alreadyAsked: pairAsk === "sent",
    }),
  };
}
