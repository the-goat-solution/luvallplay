import { appRoute } from "@/lib/app-api";
import { pollsClose } from "@/lib/app-polls";

// A club owner or admin closes a poll early (closing a closed poll changes nothing).
const route = appRoute("polls.close", async ({ player, club, params }) => pollsClose(player, club, params.id));

export const POST = route.handle;
export const OPTIONS = route.preflight;
