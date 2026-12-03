import { appRoute } from "@/lib/app-api";
import { ratingsMe } from "@/lib/app-ratings";

// Your own skill ratings (module `ratings`): one per discipline, with the range, reliability and trend.
const route = appRoute("ratings.me", async ({ player, club, query }) => ratingsMe(player, club, query));

export const GET = route.handle;
export const OPTIONS = route.preflight;
