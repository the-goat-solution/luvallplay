import { appRoute } from "@/lib/app-api";
import { openMatchesCancel } from "@/lib/app-open-matches";

// A member's own tap: cancel this open match.
const route = appRoute("openMatches.cancel", async ({ player, club, params }) => openMatchesCancel(player, club, params.id));

export const POST = route.handle;
export const OPTIONS = route.preflight;
