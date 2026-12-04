import { appRoute } from "@/lib/app-api";
import { rotationGet } from "@/lib/app-rotation";

// One rotating-partner night that has started: leaderboard, rounds and the person's own next match. Read only.
const route = appRoute("rotation.get", async ({ player, club, params }) => rotationGet(player, club, params.id));

export const GET = route.handle;
export const OPTIONS = route.preflight;
