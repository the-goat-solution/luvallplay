import { appRoute } from "@/lib/app-api";
import { marketMemberGate, marketPhotoUpload } from "@/lib/marketplace/app-market";

// The photo store's upload handshake for a listing's photo: only into the
// person's own market-photos folder, at most 20 a day, in a club of theirs with the Marketplace.
const route = appRoute(
  "market.photoUpload",
  ({ request, player, access, params, body }) => marketPhotoUpload(request, player, access, params.clubId, body),
  { access: marketMemberGate },
);

export const POST = route.handle;
export const OPTIONS = route.preflight;
