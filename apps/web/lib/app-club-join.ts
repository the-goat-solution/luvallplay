// The players' app's joining endpoints (/api/v1/app/clubs/{club}/join...,
// build sheet item 1.2): who is asking, then lib/club-join/store.ts. The club
// is the one in the path, which the wrapper has checked is this deployment's
// (lib/app-api.ts). Owner and admin rights are the club's own (club_roles
// through getAccess, packages/auth's isClubAdmin), checked here on the server
// for every admin read and write; the app's buttons only follow them.
import { isClubAdmin, type Access } from "@luvallplay/auth";
import type { BodyOf, QueryOf } from "@luvallplay/api/contract";
import { after } from "next/server";
import { getAccess } from "./admin-roles";
import { fail } from "./app-api";
import { clubIdOf } from "./app-club-moderation";
import type { ClubConfig } from "./club-config";
import { sql } from "./database";
import type { Player } from "./player-db";
import { adminView, decide, joinOrAsk, joinState, setJoinSettings, withdraw, type Club } from "./club-join/store.ts";
import { tellAboutJoin, type JoinEvent } from "./club-join/notify.ts";
import { forgetPrivacy } from "./club-join/guard.ts";

const STATUS: Record<string, number> = {
  forbidden: 403,
  invite_only: 403,
  request_only: 403,
  blocked: 403,
  not_requestable: 403,
  not_found: 404,
  no_request: 404,
  already_member: 409,
  already_pending: 409,
  decided: 409,
  too_soon: 429,
  message_too_long: 400,
};
const refuse = (code: string) => fail(STATUS[code] ?? 400, code);

/** The role that decides: the club's own owner or admin; a platform admin counts as an admin. */
const managingRole = (a: Access): string | null => (isClubAdmin(a) ? (a.role === "owner" ? "owner" : "admin") : null);

async function who(player: Player, club: ClubConfig): Promise<{ club: Club; role: string | null } | ReturnType<typeof fail>> {
  const id = await clubIdOf(club);
  if (id === null) return fail(404, "not_found");
  const access = await getAccess(sql, player.id, player.email);
  return { club: { id, slug: club.slug }, role: managingRole(access) };
}

/** Tells the people an event concerns, after the answer is sent (nobody waits for it). */
function tellLater(event: JoinEvent): void {
  if (!process.env.POSTGRES_URL) return;
  const work = () => tellAboutJoin(sql, event).then(() => undefined);
  try {
    after(work);
  } catch {
    // outside a request
    void work();
  }
}

export async function clubJoinState(player: Player, club: ClubConfig, query: QueryOf<"clubs.joinState">) {
  const w = await who(player, club);
  if (!("club" in w)) return w;
  return joinState(sql, w.club, player.id, query.invite, w.role !== null);
}

export async function clubJoin(player: Player, club: ClubConfig, body: BodyOf<"clubs.join">) {
  const w = await who(player, club);
  if (!("club" in w)) return w;
  const r = await joinOrAsk(sql, w.club, player.id, body, w.role !== null);
  if (!r.ok) return refuse(r.code);
  if (r.value.requestId !== null) tellLater({ type: "requested", requestId: r.value.requestId, clubId: w.club.id, clubSlug: club.slug, clubName: club.name, actorId: player.id });
  return r.value.state;
}

export async function clubJoinWithdraw(player: Player, club: ClubConfig) {
  const w = await who(player, club);
  if (!("club" in w)) return w;
  const r = await withdraw(sql, w.club, player.id, w.role !== null);
  return r.ok ? r.value : refuse(r.code);
}

export async function clubJoinRequests(player: Player, club: ClubConfig) {
  const w = await who(player, club);
  if (!("club" in w)) return w;
  if (!w.role) return fail(403, "forbidden");
  return adminView(sql, w.club);
}

export async function clubJoinDecide(player: Player, club: ClubConfig, id: number, body: BodyOf<"clubs.joinDecide">) {
  const w = await who(player, club);
  if (!("club" in w)) return w;
  const r = await decide(sql, w.club, player.id, w.role, id, body.decision);
  if (!r.ok) return refuse(r.code);
  tellLater({ type: "decided", requestId: id, clubId: w.club.id, clubSlug: club.slug, clubName: club.name, actorId: player.id, approved: r.value.approved });
  return r.value.view;
}

export async function clubJoinSettings(player: Player, club: ClubConfig, body: BodyOf<"clubs.joinSettings">) {
  const w = await who(player, club);
  if (!("club" in w)) return w;
  const r = await setJoinSettings(sql, w.club, w.role, body);
  if (!r.ok) return refuse(r.code);
  forgetPrivacy();
  return r.value;
}
