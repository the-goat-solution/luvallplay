import { appRoute } from "@/lib/app-api";
import { socialDeletePost, socialGate } from "@/lib/social/app-social";

// The author deletes their own post.
const route = appRoute("social.deletePost", ({ player, params }) => socialDeletePost(player, params.id), { access: socialGate });

export const DELETE = route.handle;
export const OPTIONS = route.preflight;
