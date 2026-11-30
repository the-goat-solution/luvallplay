import { appRoute } from "@/lib/app-api";
import { socialDeleteComment, socialGate } from "@/lib/social/app-social";

// The person deletes their own comment.
const route = appRoute("social.deleteComment", ({ player, params }) => socialDeleteComment(player, params.id), { access: socialGate });

export const DELETE = route.handle;
export const OPTIONS = route.preflight;
