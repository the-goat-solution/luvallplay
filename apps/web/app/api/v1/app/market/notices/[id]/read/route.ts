import { appRoute } from "@/lib/app-api";
import { marketGate, marketNoticeRead } from "@/lib/marketplace/app-market";

// Marks one of the person's own notices read.
const route = appRoute("market.noticeRead", ({ player, params }) => marketNoticeRead(player, params.id), { access: marketGate });

export const PUT = route.handle;
export const OPTIONS = route.preflight;
