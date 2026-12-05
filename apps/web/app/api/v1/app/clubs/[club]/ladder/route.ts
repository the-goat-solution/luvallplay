import { appRoute } from "@/lib/app-api";
import { ladderGet } from "@/lib/app-ladder";

// The club's pairs ladder (module `polls`, build sheet item 2.8): its pairs in order, the person's own pair, the challenges going and the last ones ended.
const route = appRoute("ladder.get", async ({ player, club }) => ladderGet(player, club));

export const GET = route.handle;
export const OPTIONS = route.preflight;
