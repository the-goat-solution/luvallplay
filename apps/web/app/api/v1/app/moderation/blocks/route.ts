import { appRoute } from "@/lib/app-api";
import { moderationBlocks, moderationGate } from "@/lib/social/app-social";

// The people this person has blocked.
const route = appRoute("moderation.blocks", ({ player }) => moderationBlocks(player), { access: moderationGate });

export const GET = route.handle;
export const OPTIONS = route.preflight;
