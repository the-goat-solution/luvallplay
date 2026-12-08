import { appRoute } from "@/lib/app-api";
import { defaultDisplayName } from "@/lib/player-db";
import { isOptedIn } from "@/lib/ratings/global";
import { sql } from "@/lib/database";

// What Settings shows about the account.
const route = appRoute("account.profile", async ({ player }) => {
  const fallback = defaultDisplayName(player.firstName, player.lastName, player.email);
  return {
    email: player.email,
    firstName: player.firstName,
    lastName: player.lastName,
    displayName: player.displayName,
    customDisplayName: player.displayName !== fallback,
    defaultDisplayName: fallback,
    lang: player.lang,
    uiLang: player.accountLang,
    phone: player.phone,
    phoneVerified: player.phoneVerified,
    avatarUrl: player.avatarUrl,
    leaderboardVisible: player.leaderboardVisible,
    globalBoards: await isOptedIn(sql, player.id),
  };
});

export const GET = route.handle;
export const OPTIONS = route.preflight;
