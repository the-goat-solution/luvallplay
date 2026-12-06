import { appRoute } from "@/lib/app-api";
import { ladderPartners } from "@/lib/app-ladder";

// Members the person could ask to be their ladder partner (module `polls`): free, shown by name to them, not blocked.
const route = appRoute("ladder.partners", async ({ player, club, query }) => ladderPartners(player, club, query));

export const GET = route.handle;
export const OPTIONS = route.preflight;
