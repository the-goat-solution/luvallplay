import { appRoute } from "@/lib/app-api";
import { ratingsHistory } from "@/lib/app-ratings";

// Why your rating moved (module `ratings`): your rated weeks, one line per game. Yours only.
const route = appRoute("ratings.history", async ({ player, club, query }) => ratingsHistory(player, club, query));

export const GET = route.handle;
export const OPTIONS = route.preflight;
