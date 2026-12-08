import { appRoute } from "@/lib/app-api";
import { socialClubRecap, socialGate } from "@/lib/social/app-social";

// A club's latest weekly recap post, for its club page (build sheet item 2.5). Read only.
const route = appRoute("social.clubRecap", ({ player, params }) => socialClubRecap(player, params.clubId), { access: socialGate });

export const GET = route.handle;
export const OPTIONS = route.preflight;
