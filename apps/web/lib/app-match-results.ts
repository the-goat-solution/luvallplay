// The players' app's recorded game results (/api/v1/app/clubs/{club}/...,
// module `polls`, build sheet item 1.5): who is asking, then
// lib/match-results/store.ts, then (after the answer, only for a change this
// call made) lib/match-results/notify.ts. The club is the one in the path,
// which the wrapper has checked is this deployment's, has the module on and is
// open to this person (lib/app-api.ts). Only active members of the club use it.
import { isClubAdmin } from "@luvallplay/auth";
import type { BodyOf } from "@luvallplay/api/contract";
import { after } from "next/server";
import { getAccess } from "./admin-roles";
import { fail } from "./app-api";
import { clubIdOf } from "./app-club-moderation";
import type { ClubConfig } from "./club-config";
import { enabledModules } from "./club-modules";
import { sql } from "./database";
import type { Player } from "./player-db";
import { isMember, type Viewer } from "./open-matches/store.ts";
import { confirmResult, disputeResult, enterResult, problemsText, resolveResult, resultForMatch, withdrawResult, type Change } from "./match-results/store.ts";
import { tellAboutResults, type ResultEvent } from "./match-results/notify.ts";
import { requestRatingRefresh } from "./app-ratings";
import { ladderAfterResult } from "./app-ladder";
import { cleanText, screenText } from "@luvallplay/core/social";

/** Tells people after the answer is sent, and only for a change this call made. Not while polls is off for the club. Never throws. */
function tell(event: ResultEvent): void {
  const work = async () => {
    await tellAboutResults(sql, event, { moduleOn: async () => (await enabledModules(sql)).has("polls") });
  };
  try {
    after(work);
  } catch {
    // outside a request (a script, a test): as soon as the change is committed
    void work();
  }
}

/**
 * A result that may just have become validated: if it is the result of a pairs-ladder challenge (item 2.8), the ladder is settled
 * (lib/ladder/store.ts). After the answer, best effort, never throws; a result of an ordinary game changes nothing.
 */
function settleLadder(clubId: number, clubSlug: string, resultId: number): void {
  const work = () => ladderAfterResult(clubId, clubSlug, resultId);
  try {
    after(work);
  } catch {
    void work();
  }
}

/** Codes that aren't a 400 (something wrong with what was sent). */
const STATUS: Record<string, number> = {
  forbidden: 403,
  not_member: 403,
  suspended: 403,
  not_found: 404,
  not_started: 409,
  cancelled: 409,
  exists: 409,
  wrong_side: 409,
  disputed: 409,
  void: 409,
  already_validated: 409,
  not_entered: 409,
  not_disputed: 409,
};
const refuse = (code: string, message?: string) => fail(STATUS[code] ?? 400, code, message ? { message } : undefined);

/** The club's id and who is asking; a person who isn't an active member of the club is refused. */
async function who(player: Player, club: ClubConfig): Promise<{ clubId: number; viewer: Viewer } | ReturnType<typeof fail>> {
  const clubId = await clubIdOf(club);
  if (clubId === null) return fail(404, "not_found");
  const [access, member] = await Promise.all([getAccess(sql, player.id, player.email), isMember(sql, clubId, player.id)]);
  if (!member) return fail(403, "not_member");
  return { clubId, viewer: { playerId: player.id, admin: isClubAdmin(access) } };
}

export async function resultsForMatch(player: Player, club: ClubConfig, matchId: number) {
  const w = await who(player, club);
  if (!("clubId" in w)) return w;
  const r = await resultForMatch(sql, w.clubId, matchId, w.viewer);
  return r ?? fail(404, "not_found");
}

export async function resultsCreate(player: Player, club: ClubConfig, matchId: number, body: BodyOf<"results.create">) {
  const w = await who(player, club);
  if (!("clubId" in w)) return w;
  const r = await enterResult(sql, w.clubId, matchId, w.viewer, { partnerId: body.partnerId ?? null, games: body.games, target: body.target ?? null, bestOf: body.bestOf ?? null });
  if (!r.ok) return refuse(r.code, r.verdict ? problemsText(r.verdict) : undefined);
  tell({ type: "entered", clubId: w.clubId, clubSlug: club.slug, resultId: r.value.id, actorId: player.id });
  // Where the club asks for nobody's word the result counts at once: a ladder challenge's game is settled now.
  if (r.value.status === "validated") settleLadder(w.clubId, club.slug, r.value.id);
  return { result: r.value };
}

/** One change of a result: the refusal, or the result (and the notice, if this call changed it). */
async function changed(
  player: Player,
  club: ClubConfig,
  run: (clubId: number, viewer: Viewer) => Promise<{ ok: true; value: Change } | { ok: false; code: string }>,
  event: (clubId: number, resultId: number) => ResultEvent,
) {
  const w = await who(player, club);
  if (!("clubId" in w)) return w;
  const r = await run(w.clubId, w.viewer);
  if (!r.ok) return refuse(r.code);
  if (r.value.changed) {
    tell(event(w.clubId, r.value.result.id));
    // Confirming, disputing, withdrawing or settling can make a result start
    // or stop counting for skill ratings (item 2.1). Entering one never does
    // on its own: it counts only once the other side or an admin agrees.
    requestRatingRefresh(w.clubId);
    if (r.value.result.status === "validated") settleLadder(w.clubId, club.slug, r.value.result.id);
  }
  return { result: r.value.result };
}

export const resultsConfirm = (player: Player, club: ClubConfig, id: number) =>
  changed(player, club, (clubId, viewer) => confirmResult(sql, clubId, id, viewer), (clubId, resultId) => ({ type: "confirmed", clubId, clubSlug: club.slug, resultId, actorId: player.id }));

export const resultsDispute = (player: Player, club: ClubConfig, id: number, body: BodyOf<"results.dispute">) => {
  // The note is read by the players and the club's admins: plain text, trimmed, within the database's limit.
  const note = body.note ? cleanText(body.note, 300) : null;
  if (note && !note.ok) return Promise.resolve(fail(400, "note_too_long"));
  if (note && note.ok && screenText(note.text) !== "ok") return Promise.resolve(fail(400, "not_allowed"));
  return changed(
    player, club,
    (clubId, viewer) => disputeResult(sql, clubId, id, viewer, note && note.ok ? note.text : null),
    (clubId, resultId) => ({ type: "disputed", clubId, clubSlug: club.slug, resultId, actorId: player.id }),
  );
};

export const resultsWithdraw = (player: Player, club: ClubConfig, id: number) =>
  changed(player, club, (clubId, viewer) => withdrawResult(sql, clubId, id, viewer), (clubId, resultId) => ({ type: "withdrawn", clubId, clubSlug: club.slug, resultId, actorId: player.id }));

export const resultsResolve = (player: Player, club: ClubConfig, id: number, body: BodyOf<"results.resolve">) =>
  changed(player, club, (clubId, viewer) => resolveResult(sql, clubId, id, viewer, body.outcome), (clubId, resultId) => ({ type: "settled", clubId, clubSlug: club.slug, resultId, actorId: player.id, outcome: body.outcome }));
