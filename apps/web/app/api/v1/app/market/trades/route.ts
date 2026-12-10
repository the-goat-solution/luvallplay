import { appRoute } from "@/lib/app-api";
import { marketGate, marketTrades } from "@/lib/marketplace/app-market";

// The person's own trades (they sold, or it was sold to them), with what each lets them do now.
const route = appRoute("market.trades", ({ player }) => marketTrades(player), { access: marketGate });

export const GET = route.handle;
export const OPTIONS = route.preflight;
