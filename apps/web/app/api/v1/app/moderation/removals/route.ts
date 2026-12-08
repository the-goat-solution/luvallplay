import { appRoute } from "@/lib/app-api";
import { moderationGate, moderationRemove } from "@/lib/social/app-social";

// A club's admin or a Luvallplay moderator takes down someone else's post or comment from the app (build sheet item
// C7). Who may is decided by the library, on the server (lib/moderation/moderator-remove.ts); it goes through the
// review queue's own report and action.
const route = appRoute("moderation.remove", ({ player, body }) => moderationRemove(player, body), { access: moderationGate, status: 201 });

export const POST = route.handle;
export const OPTIONS = route.preflight;
