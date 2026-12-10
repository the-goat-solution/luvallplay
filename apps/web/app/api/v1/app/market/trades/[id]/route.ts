import { appRoute } from "@/lib/app-api";
import { marketGate, marketTrade } from "@/lib/marketplace/app-market";

// One of the person's own trades; anyone else's is 404 not_found.
const route = appRoute("market.trade", ({ player, params }) => marketTrade(player, params.id), { access: marketGate });

export const GET = route.handle;
export const OPTIONS = route.preflight;
