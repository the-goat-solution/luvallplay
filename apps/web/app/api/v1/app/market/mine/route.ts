import { appRoute } from "@/lib/app-api";
import { marketGate, marketMine } from "@/lib/marketplace/app-market";

// The person's own listings, with the buyers waiting or confirmed and the unanswered questions.
const route = appRoute("market.mine", ({ player }) => marketMine(player), { access: marketGate });

export const GET = route.handle;
export const OPTIONS = route.preflight;
