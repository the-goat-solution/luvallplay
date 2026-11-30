import { appRoute } from "@/lib/app-api";
import { moderationGate, moderationReport } from "@/lib/social/app-social";

// A report about a profile, a post or a comment (later: a listing). A repeat
// of the person's own open report is taken the same way.
const route = appRoute("moderation.report", ({ player, body }) => moderationReport(player, body), { access: moderationGate, status: 201 });

export const POST = route.handle;
export const OPTIONS = route.preflight;
