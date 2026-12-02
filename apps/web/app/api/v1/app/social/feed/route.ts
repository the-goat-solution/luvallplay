import { appRoute } from "@/lib/app-api";
import { socialFeed, socialGate } from "@/lib/social/app-social";

// The person's feed, newest first, a page at a time; `club` narrows it to
// those clubs' spaces (Home's Community card, filtered to the club); `scope=club` keeps
// only the posts in the person's own clubs (Community's "My club" filter).
const route = appRoute("social.feed", ({ player, query }) => socialFeed(player, query), { access: socialGate });

export const GET = route.handle;
export const OPTIONS = route.preflight;
