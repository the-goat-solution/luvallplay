import { appRoute } from "@/lib/app-api";
import { ladderPairAnswer } from "@/lib/app-ladder";

// The partner says yes (the pair joins the bottom of the ladder) or no.
const route = appRoute("ladder.pairAnswer", async ({ player, club, params, body }) => ladderPairAnswer(player, club, params.id, body));

export const POST = route.handle;
export const OPTIONS = route.preflight;
