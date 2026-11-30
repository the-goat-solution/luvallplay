import { appRoute } from "@/lib/app-api";
import { marketGate, marketSold } from "@/lib/marketplace/app-market";

// The seller marks their listing sold: it leaves browse.
const route = appRoute("market.sold", ({ player, params }) => marketSold(player, params.id), { access: marketGate });

export const POST = route.handle;
export const OPTIONS = route.preflight;
