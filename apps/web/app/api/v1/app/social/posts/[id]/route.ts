import { appRoute } from "@/lib/app-api";
import { pairKey, socialDeletePost, socialEditPost, socialGate, socialGetPost } from "@/lib/social/app-social";

// One post, for its own page; and the author changes the words of, or deletes, their own post.
const get = appRoute("social.getPost", ({ player, params }) => socialGetPost(player, params.id), { access: socialGate });
const edit = appRoute("social.editPost", ({ player, params, body }) => socialEditPost(player, params.id, body.body, body.linkPreview), { access: socialGate });
const remove = appRoute("social.deletePost", ({ player, params }) => socialDeletePost(player, params.id), { access: socialGate, rateKey: pairKey("social.post") });

export const GET = get.handle;
export const PATCH = edit.handle;
export const DELETE = remove.handle;
export const OPTIONS = get.preflight;
