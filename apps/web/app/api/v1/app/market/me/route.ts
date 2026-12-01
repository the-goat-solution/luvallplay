import { appRoute } from "@/lib/app-api";
import { marketGate, marketJoin, marketMe, marketMeGate } from "@/lib/marketplace/app-market";

// The person's own Marketplace: whether they have it, their membership, the
// rules' version and their clubs; joining (18+, the current rules).
const me = appRoute("market.me", ({ access, player }) => marketMe(access, player), { access: marketMeGate });
const join = appRoute("market.join", ({ player, body }) => marketJoin(player, body), { access: marketGate });

export const GET = me.handle;
export const POST = join.handle;
export const OPTIONS = me.preflight;
