import { after } from "next/server";
import { appRoute } from "@/lib/app-api";
import { alertPlatformStaff, fileBugReport } from "@/lib/bug-reports";
import { bugReportsDb as db } from "@/lib/repos/bug-reports";

// Report a problem from the app: kept, then Luvallplay's platform staff are emailed after the response.
const route = appRoute("account.bugReport", async ({ player, body }) => {
  const input = { kind: body.kind, message: body.message, screen: body.screen, build: body.build, platform: body.platform };
  const id = await fileBugReport(db, player.id, input);
  after(() => alertPlatformStaff(db, id, player.id, input));
  return { ok: true as const };
});

export const POST = route.handle;
export const OPTIONS = route.preflight;
