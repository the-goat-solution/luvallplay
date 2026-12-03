import { appRoute } from "@/lib/app-api";
import { lineupPublish } from "@/lib/app-polls";

// A club admin publishes the lineup: members see it from now on (publishing it again changes nothing).
const route = appRoute("polls.lineupPublish", async ({ player, club, params }) => lineupPublish(player, club, params.id));

export const POST = route.handle;
export const OPTIONS = route.preflight;
