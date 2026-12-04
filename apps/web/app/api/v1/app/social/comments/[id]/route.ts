import { appRoute } from "@/lib/app-api";
import { pairKey, socialDeleteComment, socialEditComment, socialGate } from "@/lib/social/app-social";

// The person deletes, or changes the words of, their own comment.
const edit = appRoute("social.editComment", ({ player, params, body }) => socialEditComment(player, params.id, body.body), { access: socialGate });
const route = appRoute("social.deleteComment", ({ player, params }) => socialDeleteComment(player, params.id), { access: socialGate, rateKey: pairKey("social.comment") });

export const PATCH = edit.handle;
export const DELETE = route.handle;
export const OPTIONS = route.preflight;
