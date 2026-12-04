import { appRoute } from "@/lib/app-api";
import { clubPlaceSearch } from "@/lib/app-club-place";

// Owners and admins: look the club's address up (OpenStreetMap's Nominatim, from this server only: lib/geocode.ts).
const route = appRoute("clubs.placeSearch", async ({ player, club, query }) => clubPlaceSearch(player, club, query));

export const GET = route.handle;
export const OPTIONS = route.preflight;
