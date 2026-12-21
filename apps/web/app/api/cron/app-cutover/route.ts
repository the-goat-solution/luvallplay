import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { cronAuthorized } from "@/lib/cron";
import { sql } from "@/lib/database";
import { getClubConfig } from "@/lib/club-config";
import { clubBrand } from "@/lib/club";
import { runAsClub } from "@/lib/tenant-context";
import { tenantSlugSetting } from "@/lib/tenant-settings";
import { clubCutoverDeps, runCutover } from "@/lib/cutover-run";
import { renderCutoverEmail, sendCutoverEmail } from "@/lib/cutover-emails";
import { adminAlertRecipients, sendAdminAlertEmail } from "@/lib/player-email";

export const runtime = "nodejs";
export const maxDuration = 60;

/** The platform admins' addresses (Luvallplay staff), else the club's alert list. */
async function platformAdminEmails(): Promise<string[]> {
  const { rows } = await sql.query(`SELECT p.email FROM platform_admins a JOIN players p ON p.id = a.player_id WHERE p.deleted_at IS NULL ORDER BY p.id;`);
  const list = rows.map((r) => String(r.email)).filter((e) => e.includes("@"));
  return list.length ? list : adminAlertRecipients();
}

// The automatic move of the club's members from the website's /profile pages
// to the players' app (the sunset plan; rules in lib/cutover-engine.ts). Each
// morning (19:45 UTC: 8:45 in New Zealand's summer, 7:45 in winter) it moves
// at most one stage and sends the day's member emails. Only for this
// deployment's own club: the settings that drive it (PLAYER_APP_URL, the store
// links, PLAYER_APP_CUTOVER_START) are the deployment's.
export async function GET(request: Request) {
  if (!cronAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!process.env.POSTGRES_URL) {
    return NextResponse.json({ skipped: true });
  }
  const club = tenantSlugSetting();
  try {
    const result = await runAsClub(club, async () => {
      const config = await getClubConfig(sql);
      await clubBrand();
      return runCutover({
        ...clubCutoverDeps({ db: sql, clubSlug: club, config }),
        sendMember: (to, kind, pagesMoveDate, opts) =>
          sendCutoverEmail(renderCutoverEmail({ kind, to: to.email, firstName: to.firstName, lang: to.lang, pagesMoveDate }), opts),
        notifyAdmins: async (subject, lines) =>
          sendAdminAlertEmail({ to: await platformAdminEmails(), subject, heading: subject, lines, cta: { label: "Setup check", path: "/admin/setup" } }),
      });
    });
    // A new stage changes the website's header link and members' banner (app/layout.tsx): the cached pages are built again.
    if (result.ran && result.advancedTo !== null) revalidatePath("/", "layout");
    return NextResponse.json({ club, ...result }, { status: "failed" in result && result.failed ? 503 : 200 });
  } catch (err) {
    console.error("[cron] app-cutover failed:", err);
    return NextResponse.json({ club, error: "Cutover run failed" }, { status: 500 });
  }
}
