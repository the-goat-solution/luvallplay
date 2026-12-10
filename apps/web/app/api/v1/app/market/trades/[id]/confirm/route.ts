import { appRoute } from "@/lib/app-api";
import { marketGate, marketTradeConfirm } from "@/lib/marketplace/app-market";

// The buyer says they received the item: the trade is complete, and both may rate. marketGate, not the member
// gate: saying "I got it" publishes nothing, and must stay possible when the rules have changed since.
const route = appRoute("market.tradeConfirm", ({ player, params }) => marketTradeConfirm(player, params.id), { access: marketGate });

export const POST = route.handle;
export const OPTIONS = route.preflight;
