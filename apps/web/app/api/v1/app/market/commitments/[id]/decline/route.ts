import { appRoute } from "@/lib/app-api";
import { marketDecline, marketGate, marketKey } from "@/lib/marketplace/app-market";

// The seller declines one waiting buyer.
const route = appRoute("market.decline", ({ player, params }) => marketDecline(player, params.id), { access: marketGate, rateKey: marketKey("market.confirm") });

export const POST = route.handle;
export const OPTIONS = route.preflight;
