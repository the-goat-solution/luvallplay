import { appRoute } from "@/lib/app-api";
import { pollsGet } from "@/lib/app-polls";

// One availability poll: its times, the counts, the overlap summary and the person's own answers.
const route = appRoute("polls.get", async ({ player, club, params }) => pollsGet(player, club, params.id));

export const GET = route.handle;
export const OPTIONS = route.preflight;
