import { appRoute, fail } from "@/lib/app-api";
import { arenaPerson } from "@/lib/app-arena";

// Where the signed-in player stands with one person in the Arena, for the buttons on that person's
// profile or rank card: a singles (1v1) challenge or a team-up request waiting between them, and
// whether one may be sent. Someone not in the club, or blocked or suspended either way, isn't found.
const route = appRoute("arena.person", async ({ player, params }) => {
  const person = await arenaPerson(player.id, params.who);
  return person ? { person } : fail(404, "not_found");
});

export const GET = route.handle;
export const OPTIONS = route.preflight;
