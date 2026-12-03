import { appRoute } from "@/lib/app-api";
import { openMatchesGet } from "@/lib/app-open-matches";

// One open match, in any state. Reading it never joins it.
const route = appRoute("openMatches.get", async ({ player, club, params }) => openMatchesGet(player, club, params.id));

export const GET = route.handle;
export const OPTIONS = route.preflight;
