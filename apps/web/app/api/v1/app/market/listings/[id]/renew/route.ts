import { appRoute } from "@/lib/app-api";
import { marketMemberGate, marketRenew } from "@/lib/marketplace/app-market";

// Another 30 days for the seller's listing, up to three times.
const route = appRoute("market.renew", ({ player, params }) => marketRenew(player, params.id), { access: marketMemberGate });

export const POST = route.handle;
export const OPTIONS = route.preflight;
