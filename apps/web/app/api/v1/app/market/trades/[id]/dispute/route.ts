import { appRoute } from "@/lib/app-api";
import { marketGate, marketTradeDispute } from "@/lib/marketplace/app-market";

// The buyer says the sale didn't happen: nobody rates anybody.
const route = appRoute("market.tradeDispute", ({ player, params }) => marketTradeDispute(player, params.id), { access: marketGate });

export const POST = route.handle;
export const OPTIONS = route.preflight;
