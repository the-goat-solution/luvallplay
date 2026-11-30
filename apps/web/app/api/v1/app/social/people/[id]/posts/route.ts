import { appRoute } from "@/lib/app-api";
import { socialGate, socialPersonPosts } from "@/lib/social/app-social";

// One person's posts, newest first, paged as the feed is.
const route = appRoute("social.personPosts", ({ player, params, query }) => socialPersonPosts(player, params.id, query), { access: socialGate });

export const GET = route.handle;
export const OPTIONS = route.preflight;
