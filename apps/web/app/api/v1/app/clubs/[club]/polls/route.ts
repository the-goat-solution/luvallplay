import { appRoute } from "@/lib/app-api";
import { pollsCreate, pollsList } from "@/lib/app-polls";

// Availability polls (module `polls`): the club's polls, and a new one (club owners and admins).
const list = appRoute("polls.list", async ({ player, club }) => pollsList(player, club));
const create = appRoute("polls.create", async ({ player, club, body }) => pollsCreate(player, club, body), { status: 201 });

export const GET = list.handle;
export const POST = create.handle;
export const OPTIONS = list.preflight;
