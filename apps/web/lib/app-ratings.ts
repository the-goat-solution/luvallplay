// The players' app's skill ratings (/api/v1/app/clubs/{club}/ratings..., module
// `ratings`, build sheet item 2.1): who is asking, then lib/ratings/store.ts.
// The club is the one in the path, which the wrapper has checked is this
// deployment's, has the module on and is open to this person (lib/app-api.ts).
// Only active members of the club use it. Read only: ratings move through the
// job (requestRatingRefresh, after a result changes; the nightly cron).
//
// Notifications: none. See lib/ratings/job.ts and docs/NOTIFICATIONS.md
// ("Skill ratings"): the players of a game are told about its result (item
// 1.5); the rating that follows from it isn't announced again.
import type { QueryOf } from "@luvallplay/api/contract";
import { scoredSportOf } from "@luvallplay/core/match-results";
import type { RatingDiscipline, WideScope } from "@luvallplay/core/rating";
import { after } from "next/server";
import { fail } from "./app-api";
import { rateLimit } from "./security";
import { clubIdOf } from "./app-club-moderation";
import { ARENA_SANDBOX, T } from "./arena-db";
import type { ClubConfig } from "./club-config";
import { enabledModules } from "./club-modules";
import { sql } from "./database";
import type { Player } from "./player-db";
import { isMember } from "./polls/store.ts";
import { globalState, wideBoardFor } from "./ratings/global.ts";
import { utcToday } from "./ratings/job.ts";
import { refreshClubRatings } from "./ratings/refresh.ts";
import { clubBoard, memberRating, myHistory, myRatings } from "./ratings/store.ts";

/** The Arena's challenges for this deployment; none in a preview sandbox (its games aren't real). */
export const arenaTable = (): string | null => (ARENA_SANDBOX ? null : T.challenges);

/**
 * Brings the club's ratings up to date after a result changed, once the
 * answer has been sent. Best effort: it never fails the request (the nightly
 * job catches anything it missed), and does nothing while the club has
 * `ratings` off.
 */
export function requestRatingRefresh(clubId: number): void {
  const work = async () => {
    try {
      if (!(await enabledModules(sql)).has("ratings")) return;
      await refreshClubRatings(sql, clubId, { arenaTable: arenaTable() });
    } catch (e) {
      console.error("[ratings] refresh failed", clubId, e);
    }
  };
  try {
    after(work);
  } catch {
    // outside a request (a script, a test): as soon as the change is committed
    void work();
  }
}

/** The club's id, its rated sport and whether the person asking is an active member (403 not_member otherwise). */
async function who(player: Player, club: ClubConfig, sport: string | undefined) {
  const clubId = await clubIdOf(club);
  if (clubId === null) return fail(404, "not_found");
  const [member, row] = await Promise.all([isMember(sql, clubId, player.id), sql.query(`SELECT sports FROM tenants WHERE id = $1`, [clubId])]);
  if (!member) return fail(403, "not_member");
  const sports = row.rows[0]?.sports;
  return { clubId, sport: sport ?? scoredSportOf(Array.isArray(sports) ? sports.map(String) : []) };
}

/**
 * The club's board, or (N1) a wider one: `scope` city, country or world. Wider boards are for people who opted in
 * (403 not_opted_in), are limited harder than the club's (30 a minute a person, shared across servers) and are never
 * cached: see lib/ratings/global.ts. The club board also says whether wider boards are on for the viewer and which
 * have data, so the app can offer only those.
 */
export async function ratingsBoard(player: Player, club: ClubConfig, query: QueryOf<"ratings.board">) {
  const w = await who(player, club, query?.sport);
  if (!("clubId" in w)) return w;
  const discipline: RatingDiscipline = query?.discipline ?? "doubles";
  if (!w.sport) return { sport: null, discipline, ranked: [], provisional: [], you: null };
  const scope = query?.scope ?? "club";
  if (scope !== "club") {
    // Counted before the heavier read, whether or not the person turns out to be on: asking is what costs.
    const within = await rateLimit(`ratings:wide:p${player.id}`, 30, 60_000, undefined, { failClosed: true });
    if (within === "unavailable") return fail(503, "rate_limit_unavailable");
    if (within !== true) return fail(429, "rate_limited");
    const wide = await wideBoardFor(sql, w.clubId, player.id, w.sport, discipline, scope as WideScope);
    if (!wide) return fail(403, "not_opted_in");
    return wide;
  }
  const [board, global] = await Promise.all([clubBoard(sql, w.clubId, player.id, w.sport, discipline, utcToday()), globalState(sql, w.clubId, player.id, w.sport, discipline)]);
  return { ...board, scope: "club" as const, global };
}

export async function ratingsMe(player: Player, club: ClubConfig, query: QueryOf<"ratings.me">) {
  const w = await who(player, club, query?.sport);
  if (!("clubId" in w)) return w;
  if (!w.sport) return { sport: null, ratings: [] };
  return { sport: w.sport, ratings: await myRatings(sql, player.id, w.sport) };
}

export async function ratingsHistory(player: Player, club: ClubConfig, query: QueryOf<"ratings.history">) {
  const w = await who(player, club, query?.sport);
  if (!("clubId" in w)) return w;
  const discipline: RatingDiscipline = query?.discipline ?? "doubles";
  if (!w.sport) return { sport: null, discipline, weeks: [], pending: [], nextBefore: null };
  return { sport: w.sport, ...(await myHistory(sql, player.id, w.sport, discipline, query?.before ?? null)) };
}

export async function ratingsPlayer(player: Player, club: ClubConfig, id: number, query: QueryOf<"ratings.player">) {
  const w = await who(player, club, query?.sport);
  if (!("clubId" in w)) return w;
  if (!w.sport) return fail(404, "not_found");
  const r = await memberRating(sql, w.clubId, player.id, id, w.sport);
  if (!r) return fail(404, "not_found");
  return { sport: w.sport, playerId: id, name: r.name, ratings: r.ratings };
}
