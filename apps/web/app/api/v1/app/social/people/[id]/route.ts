import { appRoute } from "@/lib/app-api";
import { socialGate, socialPerson } from "@/lib/social/app-social";

// Someone's profile by public id, as the person asking may see it.
const route = appRoute("social.profile", ({ player, params }) => socialPerson(player, params.id), { access: socialGate });

export const GET = route.handle;
export const OPTIONS = route.preflight;
