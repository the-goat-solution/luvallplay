import { appRoute } from "@/lib/app-api";
import { socialGate, socialLinkPreview } from "@/lib/social/app-social";

// The composer's preview of the person's own link (C8c): fetched on the server only, by lib/social/link-fetch.ts's rules.
const route = appRoute("social.linkPreview", ({ player, ip, body }) => socialLinkPreview(player, ip, body.url), { access: socialGate });

export const POST = route.handle;
export const OPTIONS = route.preflight;
