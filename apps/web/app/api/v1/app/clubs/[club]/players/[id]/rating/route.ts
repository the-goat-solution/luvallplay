import { appRoute } from "@/lib/app-api";
import { ratingsPlayer } from "@/lib/app-ratings";

// Another member's skill ratings (module `ratings`): only when they show on this club's board.
const route = appRoute("ratings.player", async ({ player, club, params, query }) => ratingsPlayer(player, club, params.id, query));

export const GET = route.handle;
export const OPTIONS = route.preflight;
