import { appRoute } from "@/lib/app-api";
import { marketConfirm, marketMemberGate, marketKey } from "@/lib/marketplace/app-market";

// The seller confirms one buyer; every other waiting buyer is declined.
const route = appRoute("market.confirm", ({ player, params }) => marketConfirm(player, params.id), { access: marketMemberGate, rateKey: marketKey("market.confirm") });

export const POST = route.handle;
export const OPTIONS = route.preflight;
