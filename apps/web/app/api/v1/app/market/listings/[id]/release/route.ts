import { appRoute } from "@/lib/app-api";
import { marketGate, marketKey, marketRelease } from "@/lib/marketplace/app-market";

// The seller lets go of the buyer they confirmed: the listing is active again.
const route = appRoute("market.release", ({ player, params }) => marketRelease(player, params.id), { access: marketGate, rateKey: marketKey("market.confirm") });

export const POST = route.handle;
export const OPTIONS = route.preflight;
