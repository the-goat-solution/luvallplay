import { appRoute } from "@/lib/app-api";
import { resultsResolve } from "@/lib/app-match-results";

// A club admin settles a result: validate it as typed, or void it.
const route = appRoute("results.resolve", async ({ player, club, params, body }) => resultsResolve(player, club, params.id, body));

export const POST = route.handle;
export const OPTIONS = route.preflight;
