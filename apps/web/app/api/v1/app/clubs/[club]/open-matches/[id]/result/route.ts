import { appRoute } from "@/lib/app-api";
import { resultsCreate, resultsForMatch } from "@/lib/app-match-results";

// A game's result (module `polls`): read it (never changes it), or a player of the game enters it.
const read = appRoute("results.forMatch", async ({ player, club, params }) => resultsForMatch(player, club, params.id));
const create = appRoute("results.create", async ({ player, club, params, body }) => resultsCreate(player, club, params.id, body), { status: 201 });

export const GET = read.handle;
export const POST = create.handle;
export const OPTIONS = read.preflight;
