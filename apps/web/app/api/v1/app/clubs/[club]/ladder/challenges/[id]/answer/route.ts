import { appRoute } from "@/lib/app-api";
import { ladderChallengeAnswer } from "@/lib/app-ladder";

// The challenged pair accepts (a game is made for the four players) or declines.
const route = appRoute("ladder.challengeAnswer", async ({ player, club, params, body }) => ladderChallengeAnswer(player, club, params.id, body));

export const POST = route.handle;
export const OPTIONS = route.preflight;
