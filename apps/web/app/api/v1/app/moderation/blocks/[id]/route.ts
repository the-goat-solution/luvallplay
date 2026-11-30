import { appRoute } from "@/lib/app-api";
import { moderationBlock, moderationGate, moderationUnblock } from "@/lib/social/app-social";

// Blocking someone by public id (both ways; any follow between the two ends), and lifting it.
const add = appRoute("moderation.block", ({ player, params }) => moderationBlock(player, params.id), { access: moderationGate });
const remove = appRoute("moderation.unblock", ({ player, params }) => moderationUnblock(player, params.id), { access: moderationGate });

export const PUT = add.handle;
export const DELETE = remove.handle;
export const OPTIONS = add.preflight;
