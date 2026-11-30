import { appRoute } from "@/lib/app-api";
import { pairKey, socialDeletePost, socialGate, socialGetPost } from "@/lib/social/app-social";

// One post, for its own page; and the author deletes their own post.
const get = appRoute("social.getPost", ({ player, params }) => socialGetPost(player, params.id), { access: socialGate });
const remove = appRoute("social.deletePost", ({ player, params }) => socialDeletePost(player, params.id), { access: socialGate, rateKey: pairKey("social.post") });

export const GET = get.handle;
export const DELETE = remove.handle;
export const OPTIONS = get.preflight;
