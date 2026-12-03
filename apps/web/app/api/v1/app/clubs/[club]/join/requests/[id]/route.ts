import { appRoute } from "@/lib/app-api";
import { clubJoinDecide } from "@/lib/app-club-join";

// Owners and admins: approve or decline one open join request (build sheet item 1.2).
const route = appRoute("clubs.joinDecide", async ({ player, club, params, body }) => clubJoinDecide(player, club, params.id, body));

export const POST = route.handle;
export const OPTIONS = route.preflight;
