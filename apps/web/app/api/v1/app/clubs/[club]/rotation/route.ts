import { appRoute } from "@/lib/app-api";
import { rotationList } from "@/lib/app-rotation";

// Rotating-partner nights (module `round-robin`): the club's nights that have started. Read only.
const list = appRoute("rotation.list", async ({ player, club }) => rotationList(player, club));

export const GET = list.handle;
export const OPTIONS = list.preflight;
