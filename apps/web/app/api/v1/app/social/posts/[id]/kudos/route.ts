import { appRoute } from "@/lib/app-api";
import { socialGate, socialKudos } from "@/lib/social/app-social";

// Kudos on a post: given, or taken back.
const give = appRoute("social.kudos", ({ player, params }) => socialKudos(player, params.id, true), { access: socialGate });
const take = appRoute("social.unkudos", ({ player, params }) => socialKudos(player, params.id, false), { access: socialGate });

export const PUT = give.handle;
export const DELETE = take.handle;
export const OPTIONS = give.preflight;
