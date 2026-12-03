import { appRoute } from "@/lib/app-api";
import { clubBlock, clubUnblock } from "@/lib/app-club-moderation";

// Blocking a player in the club (one way: their notes, pair name and photo
// are hidden from this person there), and lifting it.
const add = appRoute("safety.block", ({ player, club, params }) => clubBlock(player, club, params.id));
const remove = appRoute("safety.unblock", ({ player, club, params }) => clubUnblock(player, club, params.id));

export const PUT = add.handle;
export const DELETE = remove.handle;
export const OPTIONS = add.preflight;
