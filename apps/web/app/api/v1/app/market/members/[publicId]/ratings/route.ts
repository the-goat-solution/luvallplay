import { appRoute } from "@/lib/app-api";
import { marketGate, marketMemberRatings } from "@/lib/marketplace/app-market";

// A member's published trade ratings, newest first.
const route = appRoute("market.memberRatings", ({ player, params, query }) => marketMemberRatings(player, params.publicId, query), { access: marketGate });

export const GET = route.handle;
export const OPTIONS = route.preflight;
