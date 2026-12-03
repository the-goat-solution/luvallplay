import { appRoute } from "@/lib/app-api";
import { clubBlocks } from "@/lib/app-club-moderation";

// The players this person blocked in the club.
const route = appRoute("safety.blocks", ({ player, club }) => clubBlocks(player, club));

export const GET = route.handle;
export const OPTIONS = route.preflight;
