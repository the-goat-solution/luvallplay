import { appRoute } from "@/lib/app-api";
import { ladderPause } from "@/lib/app-ladder";

// A player of the pair starts a holiday pause (`days` 1 to 21, twice in 12 months; pending challenges the pair is in are cancelled, the person confirms first) or ends it early (`days` 0).
const route = appRoute("ladder.pause", async ({ player, club, params, body }) => ladderPause(player, club, params.id, body));

export const POST = route.handle;
export const OPTIONS = route.preflight;
