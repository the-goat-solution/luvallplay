import { appRoute } from "@/lib/app-api";
import { socialCreatePost, socialGate } from "@/lib/social/app-social";

// A post in one of the person's clubs with Social.
const route = appRoute("social.post", ({ player, body }) => socialCreatePost(player, body), { access: socialGate, status: 201 });

export const POST = route.handle;
export const OPTIONS = route.preflight;
