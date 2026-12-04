import { appRoute } from "@/lib/app-api";
import { pairKey, socialAddComment, socialComments, socialGate } from "@/lib/social/app-social";

// A post's comments, and writing one.
const list = appRoute("social.comments", ({ player, params }) => socialComments(player, params.id), { access: socialGate });
const add = appRoute("social.comment", ({ player, params, body }) => socialAddComment(player, params.id, body.body, body.parentId), { access: socialGate, status: 201, rateKey: pairKey("social.comment") });

export const GET = list.handle;
export const POST = add.handle;
export const OPTIONS = list.preflight;
