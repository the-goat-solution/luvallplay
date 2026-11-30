import { appRoute } from "@/lib/app-api";
import { marketGate, marketPhotoAdd } from "@/lib/marketplace/app-market";

// Registers an uploaded listing photo and runs the image check on it.
const route = appRoute("market.photoAdd", ({ player, access, params, body }) => marketPhotoAdd(player, access, params.clubId, body), { access: marketGate });

export const POST = route.handle;
export const OPTIONS = route.preflight;
