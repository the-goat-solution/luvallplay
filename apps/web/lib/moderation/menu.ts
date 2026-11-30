// Whether the platform's moderation page belongs in the admin menu (Social
// plan, Task 7). The page is the platform console's (/admin/platform/…), so
// no club's module switch hides it; it is left out of the menu, and the page
// answers 404, while Moderation can't be on for any club on this deployment:
// Social and the Marketplace both hidden, with no pilot club.
import { pilotScope } from "../juniors/switch-rule.ts";

type Env = Record<string, string | undefined>;

export const PLATFORM_MODERATION_PATH = "/admin/platform/moderation";

/** True when Social or the Marketplace may be on for at least one club here. */
export function moderationAnywhere(env: Env = process.env): boolean {
  return (["social", "marketplace"] as const).some((id) => {
    const scope = pilotScope(id, env);
    return scope === "all" || scope.length > 0;
  });
}
