import { appRoute } from "@/lib/app-api";
import { marketGate, marketMember } from "@/lib/marketplace/app-market";

// A member's public Marketplace profile: name, reputation, and their listings in browse.
const route = appRoute("market.member", ({ player, params }) => marketMember(player, params.publicId), { access: marketGate });

export const GET = route.handle;
export const OPTIONS = route.preflight;
