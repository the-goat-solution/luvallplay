import { appRoute } from "@/lib/app-api";
import { ladderChallengeCancel } from "@/lib/app-ladder";

// The challenging pair takes back a challenge nobody has answered yet.
const route = appRoute("ladder.challengeCancel", async ({ player, club, params }) => ladderChallengeCancel(player, club, params.id));

export const POST = route.handle;
export const OPTIONS = route.preflight;
