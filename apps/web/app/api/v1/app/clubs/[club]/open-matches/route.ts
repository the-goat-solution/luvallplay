import { appRoute } from "@/lib/app-api";
import { openMatchesCreate, openMatchesList } from "@/lib/app-open-matches";

// Open matches (module `polls`): the games that need players, and posting one.
const list = appRoute("openMatches.list", async ({ player, club }) => openMatchesList(player, club));
const create = appRoute("openMatches.create", async ({ player, club, body }) => openMatchesCreate(player, club, body), { status: 201 });

export const GET = list.handle;
export const POST = create.handle;
export const OPTIONS = list.preflight;
