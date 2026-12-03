import { appRoute } from "@/lib/app-api";
import { resultsWithdraw } from "@/lib/app-match-results";

// Whoever entered a waiting score takes it back.
const route = appRoute("results.withdraw", async ({ player, club, params }) => resultsWithdraw(player, club, params.id));

export const POST = route.handle;
export const OPTIONS = route.preflight;
