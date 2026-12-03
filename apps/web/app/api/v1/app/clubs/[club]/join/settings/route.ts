import { appRoute } from "@/lib/app-api";
import { clubJoinSettings } from "@/lib/app-club-join";

// Owners and admins: the club's level (public, request or private) and a new invite link (build sheet item 1.2).
const route = appRoute("clubs.joinSettings", async ({ player, club, body }) => clubJoinSettings(player, club, body));

export const POST = route.handle;
export const OPTIONS = route.preflight;
