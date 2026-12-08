// The players' app's open matches (/api/v1/app/clubs/{club}/open-matches,
// module `polls`): who is asking, then lib/open-matches/store.ts. The club is
// the one in the path, which the wrapper has checked is this deployment's, has
// the module on and is open to this person (lib/app-api.ts). Only active
// members of the club use it; a club admin is not special here (they see
// names, as in polls), and only a game's poster can cancel it.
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
import { cancelOpenMatch, createOpenMatch, getOpenMatch, isMember, joinOpenMatch, leaveOpenMatch, listOpenMatches, type Viewer } from "./open-matches/store.ts";
import { tellAboutOpenMatches, type OpenMatchEvent } from "./open-matches/notify.ts";

/**
 * Tells people (lib/open-matches/notify.ts) after the answer is sent, and only
 * for a change that this call made. Not while polls is off for the club. Never throws.
 */
function tell(event: OpenMatchEvent): void {
  const work = async () => {
    await tellAboutOpenMatches(sql, event, { moduleOn: async () => (await enabledModules(sql)).has("polls") });
  };
  try {
    after(work);
  } catch {
    // outside a request (a script, a test): as soon as the change is committed
    void work();
  }
}

/** Codes that aren't a 400 (a bad game). */
const STATUS: Record<string, number> = {
  forbidden: 403,
  not_member: 403,
  suspended: 403,
  not_found: 404,
  already_in: 409,
  full: 409,
  started: 409,
  cancelled: 409,
  not_in: 409,
  poster: 409,
  too_many: 409,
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

export async function openMatchesList(player: Player, club: ClubConfig) {
  const w = await who(player, club);
  if (!("clubId" in w)) return w;
  return { matches: await listOpenMatches(sql, w.clubId, w.viewer) };
}

export async function openMatchesGet(player: Player, club: ClubConfig, id: number) {
  const w = await who(player, club);
  if (!("clubId" in w)) return w;
  const match = await getOpenMatch(sql, w.clubId, id, w.viewer);
  return match ? { match } : fail(404, "not_found");
}

export async function openMatchesCreate(player: Player, club: ClubConfig, body: BodyOf<"openMatches.create">) {
  const w = await who(player, club);
  if (!("clubId" in w)) return w;
  const r = await createOpenMatch(sql, w.clubId, w.viewer, body);
  if (!r.ok) return refuse(r.code);
  tell({ type: "published", clubId: w.clubId, clubSlug: club.slug, matchId: r.value.id, actorId: player.id });
  return { match: r.value };
}

export async function openMatchesJoin(player: Player, club: ClubConfig, id: number) {
  const w = await who(player, club);
  if (!("clubId" in w)) return w;
  const r = await joinOpenMatch(sql, w.clubId, id, w.viewer);
  if (!r.ok) return refuse(r.code);
  tell({ type: "joined", clubId: w.clubId, clubSlug: club.slug, matchId: id, actorId: player.id, nowFull: r.value.nowFull });
  return { match: r.value.match };
}

export async function openMatchesLeave(player: Player, club: ClubConfig, id: number) {
  const w = await who(player, club);
  if (!("clubId" in w)) return w;
  const r = await leaveOpenMatch(sql, w.clubId, id, w.viewer);
  if (!r.ok) return refuse(r.code);
  tell({ type: "left", clubId: w.clubId, clubSlug: club.slug, matchId: id, actorId: player.id });
  // A full game with a slot again: the club members not in it may want it (item 1.7).
  if (r.value.wasFull) tell({ type: "slotOpen", clubId: w.clubId, clubSlug: club.slug, matchId: id, actorId: player.id });
  return { match: r.value.match };
}

export async function openMatchesCancel(player: Player, club: ClubConfig, id: number) {
  const w = await who(player, club);
  if (!("clubId" in w)) return w;
  const r = await cancelOpenMatch(sql, w.clubId, id, w.viewer);
  if (!r.ok) return refuse(r.code);
  if (r.value.changed) tell({ type: "cancelled", clubId: w.clubId, clubSlug: club.slug, matchId: id, actorId: player.id });
  return { match: r.value.match };
}
