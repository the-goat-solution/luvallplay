// How many reports wait in a club's own queue: the count beside "Moderation"
// in the admin menu and on Today (lib/admin-attention.ts, key
// `moderationOpen`). Serious reports, and reports about a club's own owners
// and admins, are the platform's queue and are not counted here; nor is a
// report about the admin looking (the same rule as the queue's,
// lib/moderation/queue.ts), so the badge never tells an admin they were
// reported.
//
// Takes a small `Db`, like lib/juniors/family.ts, so tests and scripts share it.
import { defaultTenantSlug } from "../tenant-members.ts";
import { ABOUT_STAFF_SQL, AUTHOR_SQL } from "./queue.ts";

export type Db = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> };

/** The signed-in admin's account id, from the request. Null outside a request, or when nobody is signed in. */
async function signedInAdminId(): Promise<number | null> {
  try {
    const { currentAdmin } = await import("../admin-access");
    return (await currentAdmin())?.player.id ?? null;
  } catch {
    return null;
  }
}

/**
 * Open reports in the club's queue, as `viewerId` would see them. One
 * indexed count; 0 for a club that doesn't exist. Without `viewerId` it is
 * the signed-in admin (the admin menu calls it with no arguments); with
 * none known, only the club's owners and admins are left out.
 */
export async function countOpenClubReports(db: Db, slug = defaultTenantSlug(), viewerId?: number | null): Promise<number> {
  const viewer = viewerId === undefined ? await signedInAdminId() : viewerId;
  const { rows } = await db.query(
    `SELECT count(*)::int AS n FROM content_reports r
     CROSS JOIN LATERAL (SELECT ${AUTHOR_SQL} AS author_id) a
     WHERE r.queue = 'club' AND r.status = 'open' AND r.club_id = (SELECT id FROM tenants WHERE slug = $1)
       AND NOT ${ABOUT_STAFF_SQL("$2::int")}`,
    [slug, Number.isSafeInteger(viewer) && (viewer as number) > 0 ? viewer : 0],
  );
  return Number(rows[0]?.n ?? 0);
}
