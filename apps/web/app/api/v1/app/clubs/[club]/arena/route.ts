import { appRoute, fail } from "@/lib/app-api";
import { arenaAction, arenaState } from "@/lib/app-arena";
import { clubIdOf } from "@/lib/app-club-moderation";

// The Arena tab: GET is the board the app polls while the tab is open; POST
// runs one action and answers with the fresh board (and a code to show when
// the action made one). The website's /api/arena rules and rate-limit bucket.
// Both boards leave out the notes and pair names of players this person blocked.
const read = appRoute("arena.state", async ({ player, club }) => arenaState(player.id, await clubIdOf(club)));

const act = appRoute(
  "arena.action",
  async ({ player, club, body }) => {
    const r = await arenaAction(player.id, await clubIdOf(club), body);
    return r.ok ? { ok: true as const, code: r.code, state: r.state } : fail(409, r.code);
  },
  { rateKey: (_ip, session) => `arena:${session?.player.id}` },
);

export const GET = read.handle;
export const POST = act.handle;
export const OPTIONS = read.preflight;
