import { appRoute } from "@/lib/app-api";
import { ratingsBoard } from "@/lib/app-ratings";

// The club's skill-ratings board (module `ratings`): its active members who show on leaderboards.
const route = appRoute("ratings.board", async ({ player, club, query }) => ratingsBoard(player, club, query));

export const GET = route.handle;
export const OPTIONS = route.preflight;
