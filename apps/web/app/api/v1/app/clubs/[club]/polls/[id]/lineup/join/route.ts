import { appRoute } from "@/lib/app-api";
import { lineupJoin } from "@/lib/app-polls";

// A member joins a published lineup late: onto a court with room when nobody waits, else the end of the waiting list.
const route = appRoute("polls.lineupJoin", async ({ player, club, params }) => lineupJoin(player, club, params.id));

export const POST = route.handle;
export const OPTIONS = route.preflight;
