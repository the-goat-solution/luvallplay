import { appRoute } from "@/lib/app-api";
import { clubIdOf } from "@/lib/app-club-moderation";
import { visionPlayers } from "@/lib/app-vision";

// The players a game can be set up with: display name and picture only, never an email.
// Someone the viewer blocked shows without their picture, as on the Leaderboard.
const route = appRoute("vision.players", async ({ player, club }) => visionPlayers(player, await clubIdOf(club)));

export const GET = route.handle;
export const OPTIONS = route.preflight;
