// The players' app's rotating-partner nights (/api/v1/app/clubs/{club}/rotation,
// module `round-robin`): who is asking, then lib/rotation/store.ts. The club is
// the one in the path, which the wrapper has checked is this deployment's, has
// the module on and is open to this person (lib/app-api.ts). Only active
// members of the club read it. Read only: an admin runs a night from the admin
// console (app/admin/(console)/rotation), never from here.
//
// The store's views carry person ids for the admin console; this file maps them
// to the API's shapes explicitly, so an id never reaches a player.
import { isClubAdmin } from "@luvallplay/auth";
import { getAccess } from "./admin-roles";
import { fail } from "./app-api";
import { clubIdOf } from "./app-club-moderation";
import type { ClubConfig } from "./club-config";
import { sql } from "./database";
import type { Player } from "./player-db";
import { getForApp, isMember, listForApp, type EventSummary, type EventView, type PersonView, type Viewer } from "./rotation/store.ts";

/** The club's id and who is asking; a person who isn't an active member of the club is refused. */
async function who(player: Player, club: ClubConfig): Promise<{ clubId: number; viewer: Viewer } | ReturnType<typeof fail>> {
  const clubId = await clubIdOf(club);
  if (clubId === null) return fail(404, "not_found");
  const [access, member] = await Promise.all([getAccess(sql, player.id, player.email), isMember(sql, clubId, player.id)]);
  if (!member) return fail(403, "not_member");
  return { clubId, viewer: { playerId: player.id, admin: isClubAdmin(access) } };
}

const person = (p: PersonView) => ({ name: p.name, you: p.you });

const summary = (e: EventSummary) => ({
  id: e.id,
  // Apps built before King of the Court only know two formats (the contract may not give them a new value): they get "americano", newer apps read `kind`.
  format: e.format === "king_of_court" ? ("americano" as const) : e.format,
  kind: e.format,
  title: e.title,
  playedOn: e.playedOn,
  // A player only ever sees a night that has started.
  status: e.status === "finished" ? ("finished" as const) : ("live" as const),
  courts: e.courts,
  pointsPerMatch: e.pointsPerMatch,
  roundsPlanned: e.roundsPlanned,
  roundsStarted: e.roundsStarted,
  players: e.players,
  mine: e.mine,
});

const event = (e: EventView) => ({
  ...summary(e),
  standings: e.standings.map((s) => ({ rank: s.rank, person: person(s.person), court: s.court, played: s.played, wins: s.wins, draws: s.draws, losses: s.losses, pointsFor: s.pointsFor, pointsAgainst: s.pointsAgainst, diff: s.diff })),
  rounds: e.rounds.map((r) => ({
    round: r.round,
    status: r.status === "done" ? ("done" as const) : ("live" as const),
    startedAt: r.startedAt ?? "",
    matches: r.matches.map((m) => ({ court: m.court, a: m.a.map(person), b: m.b.map(person), scoreA: m.scoreA, scoreB: m.scoreB, mine: m.mine })),
    byes: r.byes.map(person),
  })),
  me: e.me ? { rank: e.me.rank, next: e.me.next ? { round: e.me.next.round, court: e.me.next.court, partner: person(e.me.next.partner), opponents: e.me.next.opponents.map(person), move: e.me.next.move } : null, sittingOut: e.me.sittingOut } : null,
});

export async function rotationList(player: Player, club: ClubConfig) {
  const w = await who(player, club);
  if (!("clubId" in w)) return w;
  return { events: (await listForApp(sql, w.clubId, w.viewer)).map(summary) };
}

export async function rotationGet(player: Player, club: ClubConfig, id: number) {
  const w = await who(player, club);
  if (!("clubId" in w)) return w;
  const found = await getForApp(sql, w.clubId, id, w.viewer);
  return found ? { event: event(found) } : fail(404, "not_found");
}
