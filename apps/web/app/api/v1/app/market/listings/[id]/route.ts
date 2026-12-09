import { appRoute } from "@/lib/app-api";
import { marketGate, marketListing, marketMemberGate, marketRemove, marketUpdate } from "@/lib/marketplace/app-market";

// One listing; the seller changes it (strict fields) or takes it down.
const get = appRoute("market.listing", ({ player, params }) => marketListing(player, params.id), { access: marketGate });
const update = appRoute("market.update", ({ player, params, body }) => marketUpdate(player, params.id, body), { access: marketMemberGate });
const remove = appRoute("market.remove", ({ player, params }) => marketRemove(player, params.id), { access: marketGate });

export const GET = get.handle;
export const PATCH = update.handle;
export const DELETE = remove.handle;
export const OPTIONS = get.preflight;
