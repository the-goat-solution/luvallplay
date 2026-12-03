import { appRoute } from "@/lib/app-api";
import { openMatchesJoin } from "@/lib/app-open-matches";

// A member's own tap: join this open match.
const route = appRoute("openMatches.join", async ({ player, club, params }) => openMatchesJoin(player, club, params.id));

export const POST = route.handle;
export const OPTIONS = route.preflight;
