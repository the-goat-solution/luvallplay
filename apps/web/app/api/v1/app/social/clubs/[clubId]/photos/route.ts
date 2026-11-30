import { appRoute } from "@/lib/app-api";
import { socialGate, socialPhotoAdd } from "@/lib/social/app-social";

// Registers an uploaded post photo and runs the image check on it.
const route = appRoute("social.photoAdd", ({ player, access, params, body }) => socialPhotoAdd(player, access, params.clubId, body), { access: socialGate });

export const POST = route.handle;
export const OPTIONS = route.preflight;
