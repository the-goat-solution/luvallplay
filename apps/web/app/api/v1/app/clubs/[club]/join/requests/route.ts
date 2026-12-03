import { appRoute } from "@/lib/app-api";
import { clubJoinRequests } from "@/lib/app-club-join";

// Owners and admins: the club's level, its invite link and the open join requests (build sheet item 1.2).
const route = appRoute("clubs.joinRequests", async ({ player, club }) => clubJoinRequests(player, club));

export const GET = route.handle;
export const OPTIONS = route.preflight;
