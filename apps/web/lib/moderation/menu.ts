// Where the platform's moderation page is, and whether Social or the
// Marketplace may be on for a club here (Social plan, Task 7).
//
// The page (/admin/platform/…) is always in platform staff's menu and always
// served. It used to be hidden while Social and the Marketplace had no pilot
// club, but every club's members can report an Arena note, a pair's name, a
// player's photo or a Gallery photo, and those reports go to the platform's
// queue when the club has no Moderation of its own: hiding the page left
// them where nobody could see them.
import { pilotScope } from "../juniors/switch-rule.ts";

type Env = Record<string, string | undefined>;

export const PLATFORM_MODERATION_PATH = "/admin/platform/moderation";

/** True when Social or the Marketplace may be on for at least one club here. Not a gate on the page: the system check uses it (lib/setup-check.ts). */
export function moderationAnywhere(env: Env = process.env): boolean {
  return (["social", "marketplace"] as const).some((id) => {
    const scope = pilotScope(id, env);
    return scope === "all" || scope.length > 0;
  });
}
