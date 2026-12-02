import { appRoute } from "@/lib/app-api";
import { marketBrowse, marketCreate, marketGate } from "@/lib/marketplace/app-market";

// Browsing the person's clubs' listings, newest first; and listing an item.
const list = appRoute("market.browse", ({ player, query }) => marketBrowse(player, query), { access: marketGate });
const create = appRoute("market.create", ({ player, body }) => marketCreate(player, body), { access: marketGate, status: 201 });

export const GET = list.handle;
export const POST = create.handle;
export const OPTIONS = list.preflight;
