import { appRoute } from "@/lib/app-api";
import { marketContact, marketMemberGate } from "@/lib/marketplace/app-market";

// The other person's email, subject and name, for the seller and the buyer
// they confirmed only; every answer is logged. JSON, never cached: the app
// builds the mailto: link itself, each part encoded.
const route = appRoute("market.contact", ({ player, params }) => marketContact(player, params.id), { access: marketMemberGate });

export const POST = route.handle;
export const OPTIONS = route.preflight;
