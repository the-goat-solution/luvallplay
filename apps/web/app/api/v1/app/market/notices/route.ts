import { appRoute } from "@/lib/app-api";
import { marketGate, marketNotices } from "@/lib/marketplace/app-market";

// The person's in-app Marketplace notices, newest first (nothing is emailed).
const route = appRoute("market.notices", ({ player }) => marketNotices(player), { access: marketGate });

export const GET = route.handle;
export const OPTIONS = route.preflight;
