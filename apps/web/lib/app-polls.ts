// The players' app's availability polls (/api/v1/app/clubs/{club}/polls,
// module `polls`): who is asking, then lib/polls/store.ts. The club is the
// one in the path, which the wrapper has checked is this deployment's and
// has the module on (lib/app-api.ts). Admin rights are the club's own
// (club_roles through getAccess, packages/auth's isClubAdmin), checked here
// on the server for every write; the app's buttons only follow them.
import { isClubAdmin } from "@luvallplay/auth";
import type { BodyOf } from "@luvallplay/api/contract";
import { getAccess } from "./admin-roles";
import { fail } from "./app-api";
import { clubIdOf } from "./app-club-moderation";
import type { ClubConfig } from "./club-config";
import { sql } from "./database";
import type { Player } from "./player-db";
import { after } from "next/server";
import { enabledModules } from "./club-modules";
import { closePollOnce, createPoll, getPoll, isMember, listPolls, vote, type Viewer } from "./polls/store.ts";
import { buildPollLineup, getLineup, joinLineup, publishLineupOnce, withdrawFromLineup } from "./polls/lineup-store.ts";
import { tellAboutPolls, type PollEvent } from "./polls/notify.ts";

/**
 * Tells people (lib/polls/notify.ts) after the answer is sent, and only for a
 * change that this call made. Not while polls is off for the club. Never throws.
 */
function tell(event: PollEvent): void {
  const work = async () => {
    await tellAboutPolls(sql, event, { moduleOn: async () => (await enabledModules(sql)).has("polls") });
  };
  try {
    after(work);
  } catch {
    // outside a request (a script, a test): as soon as the change is committed
    void work();
  }
}

/** Codes that aren't a 400 (a bad poll or bad answers). */
const STATUS: Record<string, number> = {
  forbidden: 403,
  not_member: 403,
  not_found: 404,
  poll_closed: 409,
  option_started: 409,
  // Lineups (item 1.4).
  no_lineup: 404,
  not_in_lineup: 404,
  poll_open: 409,
  published: 409,
  not_published: 409,
  started: 409,
  already_in: 409,
  already_out: 409,
  conflict: 409,
};
const refuse = (code: string) => fail(STATUS[code] ?? 400, code);

/** The club's id and who is asking; a person who is neither an active member nor an admin of the club is refused. */
async function who(player: Player, club: ClubConfig): Promise<{ clubId: number; viewer: Viewer } | ReturnType<typeof fail>> {
  const clubId = await clubIdOf(club);
  if (clubId === null) return fail(404, "not_found");
  const [access, member] = await Promise.all([getAccess(sql, player.id, player.email), isMember(sql, clubId, player.id)]);
  const admin = isClubAdmin(access);
  if (!member && !admin) return fail(403, "not_member");
  return { clubId, viewer: { playerId: player.id, admin } };
}

export async function pollsList(player: Player, club: ClubConfig) {
  const w = await who(player, club);
  if (!("clubId" in w)) return w;
  return { polls: await listPolls(sql, w.clubId, w.viewer), canManage: w.viewer.admin };
}

export async function pollsGet(player: Player, club: ClubConfig, id: number) {
  const w = await who(player, club);
  if (!("clubId" in w)) return w;
  const poll = await getPoll(sql, w.clubId, id, w.viewer);
  return poll ? { poll, canManage: w.viewer.admin } : fail(404, "not_found");
}

export async function pollsCreate(player: Player, club: ClubConfig, body: BodyOf<"polls.create">) {
  const w = await who(player, club);
  if (!("clubId" in w)) return w;
  const r = await createPoll(sql, w.clubId, w.viewer, body);
  if (!r.ok) return refuse(r.code);
  tell({ type: "opened", clubId: w.clubId, pollId: r.value.id, actorId: player.id, title: r.value.title, firstStartsAt: r.value.firstStartsAt, options: r.value.options.length });
  return { poll: r.value, canManage: true };
}

export async function pollsVote(player: Player, club: ClubConfig, id: number, body: BodyOf<"polls.vote">) {
  const w = await who(player, club);
  if (!("clubId" in w)) return w;
  const r = await vote(sql, w.clubId, id, w.viewer, body.votes);
  return r.ok ? { poll: r.value, canManage: w.viewer.admin } : refuse(r.code);
}

export async function pollsClose(player: Player, club: ClubConfig, id: number) {
  const w = await who(player, club);
  if (!("clubId" in w)) return w;
  const r = await closePollOnce(sql, w.clubId, id, w.viewer);
  if (!r.ok) return refuse(r.code);
  if (r.value.closedNow) {
    const best = r.value.poll.options.find((o) => o.best);
    tell({ type: "closed", clubId: w.clubId, pollId: id, actorId: player.id, title: r.value.poll.title, bestStartsAt: best?.startsAt ?? null });
  }
  return { poll: r.value.poll, canManage: true };
}

// ── Lineups with a waiting list (item 1.4): lib/polls/lineup-store.ts ──

export async function lineupGet(player: Player, club: ClubConfig, id: number) {
  const w = await who(player, club);
  if (!("clubId" in w)) return w;
  const r = await getLineup(sql, w.clubId, id, w.viewer);
  return r.ok ? { lineup: r.value, canManage: w.viewer.admin, promoted: null } : refuse(r.code);
}

export async function lineupBuild(player: Player, club: ClubConfig, id: number, body: BodyOf<"polls.lineupBuild">) {
  const w = await who(player, club);
  if (!("clubId" in w)) return w;
  const r = await buildPollLineup(sql, w.clubId, id, w.viewer, body);
  return r.ok ? { lineup: r.value, canManage: true, promoted: null } : refuse(r.code);
}

export async function lineupPublish(player: Player, club: ClubConfig, id: number) {
  const w = await who(player, club);
  if (!("clubId" in w)) return w;
  const r = await publishLineupOnce(sql, w.clubId, id, w.viewer);
  if (!r.ok) return refuse(r.code);
  if (r.value.publishedNow) {
    const poll = await getPoll(sql, w.clubId, id, w.viewer);
    tell({ type: "lineup", clubId: w.clubId, pollId: id, actorId: player.id, title: poll?.title ?? "" });
  }
  return { lineup: r.value.lineup, canManage: true, promoted: null };
}

export async function lineupWithdraw(player: Player, club: ClubConfig, id: number, body: BodyOf<"polls.lineupWithdraw">) {
  const w = await who(player, club);
  if (!("clubId" in w)) return w;
  const r = await withdrawFromLineup(sql, w.clubId, id, w.viewer, body.playerId);
  if (!r.ok) return refuse(r.code);
  if (r.value.promoted !== null) tell({ type: "spot", clubId: w.clubId, pollId: id, actorId: player.id, playerId: r.value.promoted });
  return { lineup: r.value.lineup, canManage: w.viewer.admin, promoted: r.value.promoted };
}

export async function lineupJoin(player: Player, club: ClubConfig, id: number) {
  const w = await who(player, club);
  if (!("clubId" in w)) return w;
  const r = await joinLineup(sql, w.clubId, id, w.viewer);
  return r.ok ? { lineup: r.value.lineup, canManage: w.viewer.admin, promoted: null } : refuse(r.code);
}
