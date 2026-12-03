import { appRoute } from "@/lib/app-api";
import { lineupWithdraw } from "@/lib/app-polls";

// Someone leaves the lineup (a member only themselves; a club admin anyone): the first person waiting takes the spot.
const route = appRoute("polls.lineupWithdraw", async ({ player, club, params, body }) => lineupWithdraw(player, club, params.id, body));

export const POST = route.handle;
export const OPTIONS = route.preflight;
