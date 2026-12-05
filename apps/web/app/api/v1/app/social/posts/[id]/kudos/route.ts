import { appRoute } from "@/lib/app-api";
import { pairKey, socialGate, socialKudos, socialKudosList } from "@/lib/social/app-social";

// Kudos on a post: who gave them, and giving one or taking it back.
const list = appRoute("social.kudosList", ({ player, params }) => socialKudosList(player, params.id), { access: socialGate });
const give = appRoute("social.kudos", ({ player, params }) => socialKudos(player, params.id, true), { access: socialGate, rateKey: pairKey("social.kudos") });
const take = appRoute("social.unkudos", ({ player, params }) => socialKudos(player, params.id, false), { access: socialGate, rateKey: pairKey("social.kudos") });

export const GET = list.handle;
export const PUT = give.handle;
export const DELETE = take.handle;
export const OPTIONS = give.preflight;
