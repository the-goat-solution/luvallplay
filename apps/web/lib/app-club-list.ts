// The players' app's club list (clubs.list) across clubs, with several clubs
// per deployment (MULTI_CLUB, Phase 3 step 11; owner's decisions 2 and 3).
// Server only. Nothing here is used with the flag off.
//
// - Clubs being set up (status 'setup') are listed for their own people: the
//   person holds a role in the club (an owner invite is applied here, as the
//   deployment's own club applies its invites when the list is read) or is
//   an active member. A platform admin is NOT listed every club being set up;
//   they reach one directly, as before. The public never sees one.
// - Each club's admin tools follow the person's role IN THAT CLUB, asked as
//   that club (runAsClub, so row-level security reads only its club_roles).
//
// Every read of a club's own rows runs as that club. The candidate setup clubs
// come from tenants (a platform table), at most SETUP_CLUBS_CHECKED of them, the
// newest first: a club is only in setup while it is being onboarded.
import type { Access } from "@luvallplay/auth";
import { getAccess } from "./admin-roles.ts";
import { sql } from "./database.ts";
import { runAsClub } from "./tenant-context.ts";
import { deploymentRegion } from "./tenant-routing.ts";

/** At most this many clubs being set up are checked for one person's list. */
export const SETUP_CLUBS_CHECKED = 25;

export type SetupClubRow = { slug: string; name: string; region: string; role: string; status: string; theme: unknown; access: Access };

type Who = { id: number; email: string | null };

/** The person's access in the club `slug` (its own roles), read as that club. Applies a pending invite of theirs there. */
export function accessIn(slug: string, who: Who): Promise<Access> {
  return runAsClub(slug, () => getAccess(sql, who.id, who.email));
}

/** The clubs of this region being set up that this person runs or belongs to (owner's decision 2). */
export async function setupClubsForPlayer(who: Who, region = deploymentRegion()): Promise<SetupClubRow[]> {
  const { rows } = await sql.query(`SELECT slug, name, region, theme FROM tenants WHERE status = 'setup' AND region = $1 ORDER BY id DESC LIMIT $2`, [region, SETUP_CLUBS_CHECKED]);
  const out: SetupClubRow[] = [];
  for (const r of rows) {
    const slug = String(r.slug);
    const found = await runAsClub(slug, async () => {
      const access = await getAccess(sql, who.id, who.email);
      const member = (
        await sql.query(
          `SELECT cm.role FROM club_members cm JOIN players p ON p.id = cm.user_id AND p.deleted_at IS NULL
           WHERE cm.tenant_id = (SELECT id FROM tenants WHERE slug = $1) AND cm.user_id = $2 AND cm.status = 'active'`,
          [slug, who.id],
        )
      ).rows[0] as { role: string } | undefined;
      // A role in the club or a membership of it; being a platform admin alone doesn't list it.
      if (access.role === null && !member) return null;
      return { access, role: access.role ?? member!.role };
    });
    if (found) out.push({ slug, name: String(r.name), region: String(r.region), role: found.role, status: "active", theme: r.theme, access: found.access });
  }
  return out;
}
