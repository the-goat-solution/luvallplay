import { appRoute } from "@/lib/app-api";
import { clubPlace, clubPlaceSet } from "@/lib/app-club-place";

// Where the club plays (the club page's "Where"): its members read it (GET); owners and admins set or clear it (PUT).
const read = appRoute("clubs.place", async ({ player, club }) => clubPlace(player, club));
const write = appRoute("clubs.placeSet", async ({ player, club, body }) => clubPlaceSet(player, club, body));

export const GET = read.handle;
export const PUT = write.handle;
export const OPTIONS = read.preflight;
