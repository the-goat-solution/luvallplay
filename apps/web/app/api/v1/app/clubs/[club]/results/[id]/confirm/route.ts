import { appRoute } from "@/lib/app-api";
import { resultsConfirm } from "@/lib/app-match-results";

// The other side says the score is right.
const route = appRoute("results.confirm", async ({ player, club, params }) => resultsConfirm(player, club, params.id));

export const POST = route.handle;
export const OPTIONS = route.preflight;
