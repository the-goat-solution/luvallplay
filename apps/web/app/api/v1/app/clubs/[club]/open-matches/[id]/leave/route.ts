import { appRoute } from "@/lib/app-api";
import { openMatchesLeave } from "@/lib/app-open-matches";

// A member's own tap: leave this open match.
const route = appRoute("openMatches.leave", async ({ player, club, params }) => openMatchesLeave(player, club, params.id));

export const POST = route.handle;
export const OPTIONS = route.preflight;
