import { appRoute } from "@/lib/app-api";
import { marketGate, marketKey, marketWithdraw } from "@/lib/marketplace/app-market";

// The buyer takes back their own commitment.
const route = appRoute("market.withdraw", ({ player, params }) => marketWithdraw(player, params.id), { access: marketGate, rateKey: marketKey("market.commit") });

export const DELETE = route.handle;
export const OPTIONS = route.preflight;
