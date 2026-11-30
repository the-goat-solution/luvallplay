import { appRoute } from "@/lib/app-api";
import { pairKey, socialFollow, socialGate, socialUnfollow } from "@/lib/social/app-social";

// Following someone by public id, and stopping.
const follow = appRoute("social.follow", ({ player, params }) => socialFollow(player, params.id), { access: socialGate, rateKey: pairKey("social.follow") });
const unfollow = appRoute("social.unfollow", ({ player, params }) => socialUnfollow(player, params.id), { access: socialGate, rateKey: pairKey("social.follow") });

export const PUT = follow.handle;
export const DELETE = unfollow.handle;
export const OPTIONS = follow.preflight;
