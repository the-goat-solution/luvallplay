import { appRoute } from "@/lib/app-api";
import { ladderPairCreate } from "@/lib/app-ladder";

// Ask a member to be your ladder pair (module `polls`); they are told and answer.
const route = appRoute("ladder.pairCreate", async ({ player, club, body }) => ladderPairCreate(player, club, body), { status: 201 });

export const POST = route.handle;
export const OPTIONS = route.preflight;
