import type { ResponseOf } from "@luvallplay/api/contract";
import { appRoute, fail } from "@/lib/app-api";
import { sql } from "@/lib/database";
import { sideForOldApps, type PlayingProfile, type ProfileSide } from "@luvallplay/core/player-profile";
import { listPlaying, savePlaying } from "@/lib/player-profile/store";

// How the person plays (build sheet item 1.1: profile onboarding): level,
// preferred side, style and discipline, per sport. Private to them: only their
// own rows are ever read or written (the account is the signed-in one), and
// nothing is shared with a club or another player. It tells no one, so it
// sends no notification (docs/NOTIFICATIONS.md applies to what concerns
// another person).
// Every row was written through savePlaying, so its sport and words are the contract's.
// `side` is what apps released before Front and Back can read; `sideChoice` is the answer as given.
type Profiles = ResponseOf<"account.playing">["profiles"];
const forApps = (rows: PlayingProfile[]): Profiles => rows.map((p) => ({ ...p, side: sideForOldApps(p.side as ProfileSide | null), sideChoice: p.side as ProfileSide | null })) as Profiles;
const read = appRoute("account.playing", async ({ player }) => ({ profiles: forApps(await listPlaying(sql, player.id)) }));
const save = appRoute("account.savePlaying", async ({ player, body }) => {
  const result = await savePlaying(sql, player.id, body);
  return result.ok ? { profiles: forApps(result.profiles) } : fail(400, "bad_request", { field: result.field });
});

export const GET = read.handle;
export const PUT = save.handle;
export const OPTIONS = read.preflight;
