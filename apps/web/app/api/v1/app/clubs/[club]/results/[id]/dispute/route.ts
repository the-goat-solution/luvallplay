import { appRoute } from "@/lib/app-api";
import { resultsDispute } from "@/lib/app-match-results";

// The other side says the score is wrong: it is unvalidated until a club admin settles it.
const route = appRoute("results.dispute", async ({ player, club, params, body }) => resultsDispute(player, club, params.id, body));

export const POST = route.handle;
export const OPTIONS = route.preflight;
