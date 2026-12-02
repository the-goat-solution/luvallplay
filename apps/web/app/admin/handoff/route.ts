import { NextResponse } from "next/server";
import { audit, db } from "@/lib/admin-access";
import { consumeHandoffSession, getAccess, hasAdminAccess } from "@/lib/admin-roles";
import { createPlayerSession, sha256 } from "@/lib/player-auth";
import { sql } from "@/lib/database";
import { getPlayerById } from "@/lib/player-db";
import { setPlayerCookies } from "@/lib/player-cookies";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Opens a handoff link (see /api/admin/handoff). Single use, 60 seconds.
// A good link starts a session that keeps the sign-in time of the one that
// asked for the link, so opening admin this way never renews the 12-hour or
// the 5-minute step-up; anything else goes to sign-in.
export async function GET(request: Request) {
  const token = new URL(request.url).searchParams.get("token") ?? "";
  const signIn = NextResponse.redirect(new URL("/login?next=/admin", request.url), 303);
  const handed = await consumeHandoffSession(db, token);
  if (!handed) return signIn;
  const player = await getPlayerById(handed.playerId);
  if (!player) return signIn;
  const access = await getAccess(db, player.id, player.email);
  if (!hasAdminAccess(access)) return signIn;

  const sessionToken = await createPlayerSession(player.id, request.headers.get("user-agent"));
  await sql.query(`UPDATE player_sessions SET created_at = LEAST(created_at, $2) WHERE token_hash = $1;`, [sha256(sessionToken), handed.signedInAt.toISOString()]);
  const response = NextResponse.redirect(new URL("/admin", request.url), 303);
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  setPlayerCookies(response, sessionToken);
  await audit(
    { kind: "player", player: { id: player.id, email: player.email, firstName: player.firstName, lastName: player.lastName }, access, signedInAt: handed.signedInAt, stepUpFresh: true },
    { action: "admin.handoff_used", target: `player:${player.id}` },
  );
  return response;
}
