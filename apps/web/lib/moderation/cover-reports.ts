// Reporting a club's cover picture (build sheet item C7). A cover is set only by a club's owners and admins, in the
// admin portal, after an automatic check (C3, lib/club-cover.ts); a picture that passes the check can still be wrong
// for the club page, so anyone who sees it can report it, into the EXISTING review queues (reports.ts, queue.ts).
//
// Rules of this file:
// - The person names the club by its slug (what the app has on a club page). The cover is found through
//   moderation_club_cover (0055, SECURITY DEFINER): club_covers is a club's table (row-level security), and a club's
//   page is seen from every club. It answers only for the club's approved cover that the club's theme names now, in an
//   active club: exactly the picture every viewer is shown.
// - Who may report it: anyone with Social or the Marketplace (moderationGate), for a club that isn't private; a
//   private club's cover only by its own active members. Any other case (no such club, no cover, a private club of
//   someone else's) answers null, the same as an id nobody has. (The report's gate is stricter than what is seen: a
//   private club's look, cover included, is also in its public club config, so that an invite link can dress the app
//   before sign-in. Someone who only has the invite link can't report it. Accepted: docs/plans/build-sheet/c7-security-notes.md.)
// - The club is named by its SLUG as TEXT, always: a club whose slug is only digits must not be read as a number
//   (reportTargetId in reports.ts).
// - The admin who uploaded it can't report it (the reports' own rule: not your own).
// - Always Luvallplay's moderators' to decide (`platformOnly`): the club's own admins chose it, so the club's queue
//   must never judge it, whatever the reason.
// - The report stores the cover's id (club_covers.id) and is about the admin who uploaded it. The evidence copy
//   (child_safety only) is the picture's address and alt text, both already public.
import { registerReportTarget } from "./reports.ts";

/** A club's slug, as the app sends it. */
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

registerReportTarget("club_cover", async (db, reporterId, slug) => {
  if (typeof slug !== "string" || slug.length > 80 || !SLUG.test(slug)) return null;
  const row = (
    await db.query(
      `SELECT t.id AS club_id, cc.id, cc.uploaded_by, cc.file_url, cc.alt
       FROM tenants t CROSS JOIN LATERAL moderation_club_cover(t.id) cc
       WHERE t.slug = $1
         AND (COALESCE(to_jsonb(t) ->> 'privacy', 'public') <> 'private'
              OR EXISTS (SELECT 1 FROM club_members m JOIN players mp ON mp.id = m.user_id AND mp.deleted_at IS NULL
                         WHERE m.tenant_id = t.id AND m.user_id = $2 AND m.status = 'active'))
       LIMIT 1`,
      [slug, reporterId],
    )
  ).rows[0];
  if (!row) return null;
  return {
    targetId: Number(row.id),
    authorId: Number(row.uploaded_by),
    clubId: Number(row.club_id),
    content: { coverUrl: String(row.file_url), alt: String(row.alt) },
    platformOnly: true,
  };
});
