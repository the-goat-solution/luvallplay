import { appRoute } from "@/lib/app-api";
import { marketCommit, marketGate, marketKey } from "@/lib/marketplace/app-market";

// "I want to buy": on the terms the buyer saw, agreeing to share their email if the seller accepts.
const route = appRoute("market.commit", ({ player, params, body }) => marketCommit(player, params.id, body), { access: marketGate, status: 201, rateKey: marketKey("market.commit") });

export const POST = route.handle;
export const OPTIONS = route.preflight;
