import { appRoute } from "@/lib/app-api";
import { clubReport } from "@/lib/app-club-moderation";

// A report about the club's own content outside Social: an Arena note, a
// pair's name, a player's photo, a Gallery photo. A repeat of the person's
// own open report is taken the same way.
const route = appRoute("safety.report", ({ player, club, body }) => clubReport(player, club, body), { status: 201 });

export const POST = route.handle;
export const OPTIONS = route.preflight;
