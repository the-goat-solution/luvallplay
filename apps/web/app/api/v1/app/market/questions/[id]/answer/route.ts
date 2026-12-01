import { appRoute } from "@/lib/app-api";
import { marketAnswer, marketGate } from "@/lib/marketplace/app-market";

// The seller answers a question on their listing, once.
const route = appRoute("market.answer", ({ player, params, body }) => marketAnswer(player, params.id, body.body), { access: marketGate });

export const PUT = route.handle;
export const OPTIONS = route.preflight;
