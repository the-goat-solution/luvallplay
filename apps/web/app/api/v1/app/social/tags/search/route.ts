import { appRoute } from "@/lib/app-api";
import { socialGate, socialTagSearch } from "@/lib/social/app-social";

// The "@" box: people the person may tag, as public id and display name only.
const route = appRoute("social.tagSearch", ({ player, query }) => socialTagSearch(player, query), { access: socialGate });

export const GET = route.handle;
export const OPTIONS = route.preflight;
