import { appRoute } from "@/lib/app-api";
import { socialGate, socialPhotoUpload } from "@/lib/social/app-social";

// The photo store's upload handshake for a post's photo: only into the
// person's own social-photos folder, at most 20 a day, in a club of theirs with Social.
const route = appRoute(
  "social.photoUpload",
  ({ request, player, access, params, body }) => socialPhotoUpload(request, player, access, params.clubId, body),
  { access: socialGate },
);

export const POST = route.handle;
export const OPTIONS = route.preflight;
