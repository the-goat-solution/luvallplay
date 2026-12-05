import { appRoute } from "@/lib/app-api";
import { ladderChallengeCreate } from "@/lib/app-ladder";

// Challenge a pair up to three places above yours (module `polls`); the challenged pair is told and has seven days to answer.
const route = appRoute("ladder.challengeCreate", async ({ player, club, body }) => ladderChallengeCreate(player, club, body), { status: 201 });

export const POST = route.handle;
export const OPTIONS = route.preflight;
