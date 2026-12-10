import { appRoute } from "@/lib/app-api";
import { marketGate, marketProfile } from "@/lib/marketplace/app-market";

// "My profile": the person's own listings in groups (active, committed, sold, expired) and their reputation.
const route = appRoute("market.profile", ({ player }) => marketProfile(player), { access: marketGate });

export const GET = route.handle;
export const OPTIONS = route.preflight;
