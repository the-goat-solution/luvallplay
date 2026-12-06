// The players' app's pairs ladder and challenge matches (/api/v1/app/clubs/{club}/ladder,
// module `polls`, build sheet item 2.8): who is asking, then lib/ladder/store.ts,
// then (after the answer, only for a change this call made) lib/ladder/notify.ts.
// The club is the one in the path, which the wrapper has checked is this
// deployment's, has the module on and is open to this person (lib/app-api.ts).
// Only active members of the club use it.
//
// The store's views carry person ids for the admin console; this file maps them
// to the API's shapes explicitly, so an id never reaches a player. The one place
// ids are sent is the partner picker (a member you may ask to be your partner).
//
// The ladder also moves when a challenge game's result is validated
// (`ladderAfterResult`, called by lib/app-match-results.ts after a change that
// may have validated one) and when a challenge lapses (`sweep`, run when the
// ladder is read and nightly by /api/cron/ladder).
import { LADDER_RULES } from "@luvallplay/core/ladder";
import type { BodyOf, QueryOf } from "@luvallplay/api/contract";
import { isClubAdmin } from "@luvallplay/auth";
import { after } from "next/server";
import { getAccess } from "./admin-roles";
import { fail } from "./app-api";
import { clubIdOf } from "./app-club-moderation";
import type { ClubConfig } from "./club-config";
import { enabledModules } from "./club-modules";
import { sql } from "./database";
import { tellAboutLadder, type LadderNotifyEvent } from "./ladder/notify.ts";
import {
  answerChallenge, answerPair, cancelChallenge, endPause, issueChallenge, leavePair, listPartners, loadLadder, proposePair, settleAfterResult, startPause, sweepDue, sweepLadder,
  type ChallengeView, type Db, type LadderEvent, type LadderView, type PairView, type Pool, type SeasonView, type Viewer,
} from "./ladder/store.ts";
import type { Player } from "./player-db";
import { isMember } from "./ladder/store.ts";

const pool = sql as unknown as Pool & Db;

/** Tells people after the answer is sent, and only for changes this call made. Not while polls is off for the club. Never throws. */
export function tellLater(clubId: number, clubSlug: string, events: readonly LadderEvent[]): void {
  if (events.length === 0) return;
  const work = async () => {
    for (const e of events) await tellAboutLadder(sql, { ...e, clubId, clubSlug } as LadderNotifyEvent, { moduleOn: async () => (await enabledModules(sql)).has("polls") });
  };
  try {
    after(work);
  } catch {
    // outside a request (a script, a test): as soon as the change is committed
    void work();
  }
}

/** Codes that aren't a 400 (something wrong with what was sent). */
const STATUS: Record<string, number> = {
  forbidden: 403,
  not_member: 403,
  suspended: 403,
  not_found: 404,
  already_paired: 409,
  partner_paired: 409,
  partner_not_member: 409,
  blocked: 409,
  ladder_full: 409,
  no_pair: 409,
  not_active: 409,
  busy: 409,
  defender_busy: 409,
  cooldown: 409,
  not_pending: 409,
  too_late: 409,
  players_invalid: 409,
  paused: 409,
  defender_paused: 409,
  defender_resting: 409,
  already_paused: 409,
  has_accepted: 409,
  limit: 409,
  confirm_cancel: 409,
  not_active_pair: 409,
};
const refuse = (code: string) => fail(STATUS[code] ?? 400, code);

/** The club's id and who is asking; a person who isn't an active member of the club is refused. */
async function who(player: Player, club: ClubConfig): Promise<{ clubId: number; viewer: Viewer } | ReturnType<typeof fail>> {
  const clubId = await clubIdOf(club);
  if (clubId === null) return fail(404, "not_found");
  const [access, member] = await Promise.all([getAccess(sql, player.id, player.email), isMember(sql, clubId, player.id)]);
  if (!member) return fail(403, "not_member");
  return { clubId, viewer: { playerId: player.id, admin: isClubAdmin(access) } };
}

const person = (p: PairView["players"][number]) => ({ name: p.name, you: p.you });
const pair = (p: PairView) => ({
  id: p.id, name: p.name, position: p.position, status: p.status, players: p.players.map(person), points: p.points, wins: p.wins, losses: p.losses, mine: p.mine, canChallenge: p.canChallenge,
  pausedUntil: p.pausedUntil, protectedUntil: p.protectedUntil,
});
const season = (s: SeasonView) => ({ endedAt: s.endedAt, lines: s.lines.map((l) => ({ position: l.position, points: l.points, name: l.name, players: l.players.map(person), mine: l.mine })) });
const challenge = (c: ChallengeView) => ({
  id: c.id, status: c.status, challenger: pair(c.challenger), defender: pair(c.defender), issuedAt: c.issuedAt, respondBy: c.respondBy, playBy: c.playBy, settledAt: c.settledAt,
  openMatchId: c.openMatchId, winner: c.winner, forfeit: c.forfeit, swapped: c.swapped, bonus: c.bonus, side: c.side, canAnswer: c.canAnswer, canCancel: c.canCancel,
  declineCostsPlace: c.declineCostsPlace,
});
const rules = {
  maxReach: LADDER_RULES.maxReach, respondDays: LADDER_RULES.respondDays, playDays: LADDER_RULES.playDays, winBonus: LADDER_RULES.winBonus, forfeitCooldownDays: LADDER_RULES.forfeitCooldownDays, declineCooldownDays: LADDER_RULES.declineCooldownDays,
  freeDeclines: LADDER_RULES.freeDeclines, declineWindowDays: LADDER_RULES.declineWindowDays, rematchCooldownDays: LADDER_RULES.rematchCooldownDays,
  pauseMaxDays: LADDER_RULES.pauseMaxDays, pausesPerYear: LADDER_RULES.pausesPerYear, pauseGraceDays: LADDER_RULES.pauseGraceDays,
};

/** The ladder in the API's shape. */
export const ladderBody = (v: LadderView) => ({
  rules,
  pairs: v.pairs.map(pair),
  me: v.me ? { pair: pair(v.me.pair), proposedByMe: v.me.proposedByMe, pause: v.me.pause } : null,
  open: v.open.map(challenge),
  recent: v.recent.map(challenge),
  lastSeason: v.lastSeason ? season(v.lastSeason) : null,
});

/** Lapses and expiries that are due, and pairs that lost a player, are settled before the ladder is read (so it never shows a challenge that is already over). */
async function sweepFirst(club: ClubConfig, clubId: number): Promise<void> {
  try {
    if (await sweepDue(sql, clubId)) tellLater(clubId, club.slug, (await sweepLadder(pool, clubId)).events);
  } catch (e) {
    // The read still works; the nightly job tries again.
    console.error("[ladder] sweep failed:", e instanceof Error ? e.message : "unknown error");
  }
}

export async function ladderGet(player: Player, club: ClubConfig) {
  const w = await who(player, club);
  if (!("clubId" in w)) return w;
  await sweepFirst(club, w.clubId);
  return ladderBody(await loadLadder(sql, w.clubId, w.viewer));
}

export async function ladderPartners(player: Player, club: ClubConfig, query: QueryOf<"ladder.partners">) {
  const w = await who(player, club);
  if (!("clubId" in w)) return w;
  return { partners: await listPartners(sql, w.clubId, w.viewer, query.q ?? null) };
}

/** One change of the ladder: the refusal, or the ladder as it stands (and the notices, for what this call changed). */
async function changed(
  player: Player,
  club: ClubConfig,
  run: (clubId: number, viewer: Viewer) => Promise<{ ok: true; value: { events: LadderEvent[] } } | { ok: false; code: string }>,
) {
  const w = await who(player, club);
  if (!("clubId" in w)) return w;
  const r = await run(w.clubId, w.viewer);
  if (!r.ok) return refuse(r.code);
  tellLater(w.clubId, club.slug, r.value.events);
  return ladderBody(await loadLadder(sql, w.clubId, w.viewer));
}

export const ladderPairCreate = (player: Player, club: ClubConfig, body: BodyOf<"ladder.pairCreate">) =>
  changed(player, club, (clubId, viewer) => proposePair(pool, clubId, viewer.playerId, { partnerId: body.partnerId, name: body.name ?? null }));

export const ladderPairAnswer = (player: Player, club: ClubConfig, id: number, body: BodyOf<"ladder.pairAnswer">) =>
  changed(player, club, (clubId, viewer) => answerPair(pool, clubId, viewer.playerId, id, body.accept));

export const ladderPairLeave = (player: Player, club: ClubConfig, id: number) => changed(player, club, (clubId, viewer) => leavePair(pool, clubId, viewer, id));

/** `days` 1 to 21 starts a holiday pause; 0 ends the one that is going. */
export const ladderPause = (player: Player, club: ClubConfig, id: number, body: BodyOf<"ladder.pause">) =>
  changed(player, club, (clubId, viewer) =>
    body.days === 0 ? endPause(pool, clubId, viewer.playerId, id) : startPause(pool, clubId, viewer.playerId, id, { days: body.days, confirmCancel: body.confirmCancel === true }),
  );

export const ladderChallengeCreate = (player: Player, club: ClubConfig, body: BodyOf<"ladder.challengeCreate">) =>
  changed(player, club, (clubId, viewer) => issueChallenge(pool, clubId, viewer.playerId, body.defenderPairId));

export const ladderChallengeAnswer = (player: Player, club: ClubConfig, id: number, body: BodyOf<"ladder.challengeAnswer">) =>
  changed(player, club, (clubId, viewer) => answerChallenge(pool, clubId, viewer.playerId, id, body.accept));

export const ladderChallengeCancel = (player: Player, club: ClubConfig, id: number) => changed(player, club, (clubId, viewer) => cancelChallenge(pool, clubId, viewer, id));

/**
 * A result may have just become validated (a confirm, an admin's word, an entry
 * where the club asks for nobody's word): if it is the result of a ladder
 * challenge's game, settle the challenge (the pairs swap if the challenger won,
 * the bonus points). Idempotent and best effort: it never throws, and a failure
 * here never fails the result's own change (the nightly sweep finds the
 * challenge again: a result already validated settles it on the next call).
 */
export async function ladderAfterResult(clubId: number, clubSlug: string, resultId: number): Promise<void> {
  try {
    if (!(await enabledModules(sql)).has("polls")) return;
    const done = await settleAfterResult(pool, clubId, resultId);
    tellLater(clubId, clubSlug, done.events);
  } catch (e) {
    console.error("[ladder] settling a result failed:", e instanceof Error ? e.message : "unknown error");
  }
}
