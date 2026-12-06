// Report a problem from inside the app (Settings → About → Report a problem).
//
// A person who is signed in sends what went wrong in their own words; the app adds what it knows without asking: its
// build, the phone's system and the screen's path. The report is kept in `bug_reports` (a platform table, 0060) and
// Luvallplay's platform staff (platform_admins) are emailed straight away; they read and close it in Admin → Platform →
// Bug reports. Nobody else sees a report, not even a club's admins: it is about the app, not about one club.
//
// Takes a small `Db`, like lib/moderation/attention.ts, so tests and scripts share it. The email is sent by the caller
// after the response (the route uses after()), so a slow or failing email never fails the person's report.
import { sendPlayerNoticeEmail } from "./player-email";

export type Db = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> };

export type BugReportInput = {
  kind: "bug" | "error";
  message: string;
  screen?: string | null;
  build?: string | null;
  platform: "ios" | "android" | "web";
};

export type BugReport = {
  id: number;
  kind: "bug" | "error";
  message: string;
  screen: string | null;
  build: string | null;
  platform: "ios" | "android" | "web";
  status: "open" | "done";
  createdAt: string;
  handledAt: string | null;
  reporter: { id: number; name: string; email: string };
};

/** A screen's path as kept: the path only (never a query string or a hash), at most 200 characters. */
export function cleanScreen(screen: string | null | undefined): string | null {
  const path = (screen ?? "").split(/[?#]/)[0].trim().slice(0, 200);
  return path.startsWith("/") ? path : null;
}

/** Files the report. Returns its number. */
export async function fileBugReport(db: Db, playerId: number, input: BugReportInput): Promise<number> {
  const { rows } = await db.query(
    `INSERT INTO bug_reports (player_id, kind, message, screen, app_build, platform)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [playerId, input.kind, input.message.trim(), cleanScreen(input.screen), input.build?.trim() || null, input.platform],
  );
  return Number(rows[0].id);
}

/** The emails of Luvallplay's platform staff (platform_admins), for accounts that are still open. */
export async function platformStaffEmails(db: Db): Promise<string[]> {
  const { rows } = await db.query(
    `SELECT DISTINCT lower(p.email) AS email FROM platform_admins a JOIN players p ON p.id = a.player_id
      WHERE p.deleted_at IS NULL AND p.email IS NOT NULL AND p.email <> ''`,
  );
  return rows.map((r) => String(r.email));
}

const KIND_WORD = { bug: "Bug", error: "Error" } as const;
const SYSTEM_WORD = { ios: "iPhone", android: "Android", web: "the web app" } as const;

/** The email's words for one report (pure; tested). Plain English, like the rest of admin. */
export function alertText(id: number, input: BugReportInput, reporterName: string): { subject: string; heading: string; lines: string[] } {
  const where = cleanScreen(input.screen);
  return {
    subject: `${KIND_WORD[input.kind]} report #${id} (${SYSTEM_WORD[input.platform]})`,
    heading: `${KIND_WORD[input.kind]} report #${id}`,
    lines: [
      `${reporterName || "A player"} reported a problem on ${SYSTEM_WORD[input.platform]}${input.build ? `, build ${input.build}` : ""}${where ? `, on ${where}` : ""}.`,
      input.message.trim().slice(0, 2000),
      "Open it to see who sent it and to mark it done.",
    ],
  };
}

/** Tells every platform admin. One failing address never stops the rest. Nothing is sent where email isn't set up. */
export async function alertPlatformStaff(db: Db, id: number, playerId: number, input: BugReportInput): Promise<void> {
  const [emails, who] = await Promise.all([
    platformStaffEmails(db),
    db.query(`SELECT first_name FROM players WHERE id = $1`, [playerId]),
  ]);
  if (emails.length === 0) return;
  const text = alertText(id, input, String(who.rows[0]?.first_name ?? ""));
  const results = await Promise.allSettled(
    emails.map((to) => sendPlayerNoticeEmail({ to, ...text, cta: { label: "Open bug reports", path: "/admin/platform/bug-reports" } })),
  );
  for (const r of results) if (r.status === "rejected") console.error("[bug-report] email failed:", r.reason);
}

/** Reports for the platform page: open first (oldest first, so none is forgotten), then the 50 most recently closed. */
export async function listBugReports(db: Db, status: "open" | "done"): Promise<BugReport[]> {
  const { rows } = await db.query(
    `SELECT b.id, b.kind, b.message, b.screen, b.app_build, b.platform, b.status, b.created_at, b.handled_at,
            p.id AS player_id, trim(p.first_name || ' ' || coalesce(p.last_name, '')) AS name, p.email
       FROM bug_reports b JOIN players p ON p.id = b.player_id
      WHERE b.status = $1
      ORDER BY ${status === "open" ? "b.created_at ASC" : "b.handled_at DESC NULLS LAST"}
      LIMIT 50`,
    [status],
  );
  return rows.map((r) => ({
    id: Number(r.id),
    kind: r.kind as BugReport["kind"],
    message: String(r.message),
    screen: (r.screen as string | null) ?? null,
    build: (r.app_build as string | null) ?? null,
    platform: r.platform as BugReport["platform"],
    status: r.status as BugReport["status"],
    createdAt: new Date(r.created_at as string).toISOString(),
    handledAt: r.handled_at ? new Date(r.handled_at as string).toISOString() : null,
    reporter: { id: Number(r.player_id), name: String(r.name ?? ""), email: String(r.email ?? "") },
  }));
}

/** Marks a report done (or open again). False when there is no such report. */
export async function setBugReportStatus(db: Db, id: number, status: "open" | "done", staffId: number): Promise<boolean> {
  const { rows } = await db.query(
    `UPDATE bug_reports SET status = $2, handled_at = CASE WHEN $2 = 'done' THEN now() ELSE NULL END,
            handled_by = CASE WHEN $2 = 'done' THEN $3::int ELSE NULL END
      WHERE id = $1 RETURNING id`,
    [id, status, staffId],
  );
  return rows.length > 0;
}
