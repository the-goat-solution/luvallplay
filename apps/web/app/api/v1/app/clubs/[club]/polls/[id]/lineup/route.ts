import { appRoute } from "@/lib/app-api";
import { lineupBuild, lineupGet } from "@/lib/app-polls";

// A poll's lineup and waiting list (item 1.4): as the person may see it, and a club admin builds it
// (again, while a draft) from the closed poll's answers for one time.
const get = appRoute("polls.lineup", async ({ player, club, params }) => lineupGet(player, club, params.id));
const build = appRoute("polls.lineupBuild", async ({ player, club, params, body }) => lineupBuild(player, club, params.id, body));

export const GET = get.handle;
export const PUT = build.handle;
export const OPTIONS = get.preflight;
