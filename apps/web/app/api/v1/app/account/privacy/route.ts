import { appRoute, fail } from "@/lib/app-api";
import { refreshLeaderboard } from "@/lib/app-account";
import { setLeaderboardVisible } from "@/lib/player-db";
import { joinGlobalBoards, leaveGlobalBoards } from "@/lib/ratings/global";
import { sql } from "@/lib/database";

// "Show me on the leaderboard", as the website's /api/profile/privacy, and "show me on wider skill-rating boards"
// (N1): turning them on needs the 18-or-over confirmation, turning them off removes the person at once. Neither tells
// anybody: it changes the person's own visibility only (docs/NOTIFICATIONS.md, "Skill ratings").
const route = appRoute("account.privacy", async ({ player, body }) => {
  if (body.leaderboardVisible !== undefined) {
    await setLeaderboardVisible(player.id, body.leaderboardVisible);
    refreshLeaderboard();
  }
  if (body.globalBoards === true) {
    const joined = await joinGlobalBoards(sql, player.id, body.adultConfirmed);
    if (!joined.ok) return fail(400, joined.code);
  } else if (body.globalBoards === false) {
    await leaveGlobalBoards(sql, player.id);
  }
  return { ok: true as const };
});

export const POST = route.handle;
export const OPTIONS = route.preflight;
