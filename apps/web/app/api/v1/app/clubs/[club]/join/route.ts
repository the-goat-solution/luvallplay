import { appRoute } from "@/lib/app-api";
import { clubJoin, clubJoinState, clubJoinWithdraw } from "@/lib/app-club-join";

// Joining the club (build sheet item 1.2): where the person stands (GET), join
// or ask to join (POST), or withdraw their own open request (DELETE). Open to
// someone who isn't a member yet, whatever the club's level (lib/club-join/guard.ts).
const state = appRoute("clubs.joinState", async ({ player, club, query }) => clubJoinState(player, club, query));
const join = appRoute("clubs.join", async ({ player, club, body }) => clubJoin(player, club, body));
const withdraw = appRoute("clubs.joinWithdraw", async ({ player, club }) => clubJoinWithdraw(player, club));

export const GET = state.handle;
export const POST = join.handle;
export const DELETE = withdraw.handle;
export const OPTIONS = state.preflight;
