import { appRoute } from "@/lib/app-api";
import { socialGate, socialJoin, socialMe, socialMeGate, socialUpdate } from "@/lib/social/app-social";

// The person's own Social: whether they have it, their profile, the rules'
// version and their clubs; joining (18+, the current rules); changing the profile.
const me = appRoute("social.me", ({ access, player }) => socialMe(access, player), { access: socialMeGate });
const join = appRoute("social.join", ({ player, body }) => socialJoin(player, body), { access: socialGate });
const update = appRoute("social.updateProfile", ({ player, body }) => socialUpdate(player, body), { access: socialGate });

export const GET = me.handle;
export const POST = join.handle;
export const PATCH = update.handle;
export const OPTIONS = me.preflight;
