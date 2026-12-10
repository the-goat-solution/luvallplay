import { appRoute } from "@/lib/app-api";
import { marketMemberGate, marketTradeRate, marketTradeRateEdit } from "@/lib/marketplace/app-market";

// Rating the other person of a complete trade, and changing one's own rating while that is allowed. Both publish
// words, so both need the Marketplace joined under the current rules (marketMemberGate).
const rate = appRoute("market.tradeRate", ({ player, params, body }) => marketTradeRate(player, params.id, body), { access: marketMemberGate });
const edit = appRoute("market.tradeRateEdit", ({ player, params, body }) => marketTradeRateEdit(player, params.id, body), { access: marketMemberGate });

export const POST = rate.handle;
export const PATCH = edit.handle;
export const OPTIONS = rate.preflight;
