import { appRoute } from "@/lib/app-api";
import { socialGate, socialRemoveTag } from "@/lib/social/app-social";

// The tagged person takes their own tag off a comment. Nobody else's tag is reachable from here.
const route = appRoute("social.removeCommentTag", ({ player, params }) => socialRemoveTag(player, { commentId: params.id }), { access: socialGate });

export const DELETE = route.handle;
export const OPTIONS = route.preflight;
