import { appRoute } from "@/lib/app-api";
import { ladderPairLeave } from "@/lib/app-ladder";

// A player of the pair ends it (or takes back an invitation not yet answered); a club admin may end any pair.
const route = appRoute("ladder.pairLeave", async ({ player, club, params }) => ladderPairLeave(player, club, params.id));

export const POST = route.handle;
export const OPTIONS = route.preflight;
