import { and, eq } from "drizzle-orm";
import { orm, schema, sql } from "../database.ts";

const { tenants, club_members } = schema;

export type ClubMembershipRow = { slug: string; name: string; region: string; role: string; status: string; theme: unknown };

/**
 * The clubs a person belongs to, from club_members. With the club scope
 * enforced (TENANT_SCOPE=enforce) the database itself only shows this
 * deployment's club, which is the right answer for one region.
 */
export async function listClubsForPlayer(playerId: number): Promise<ClubMembershipRow[]> {
  return orm()
    .select({ slug: tenants.slug, name: tenants.name, region: tenants.region, role: club_members.role, status: club_members.status, theme: tenants.theme })
    .from(club_members)
    .innerJoin(tenants, eq(tenants.id, club_members.tenant_id))
    .where(and(eq(club_members.user_id, playerId), eq(tenants.status, "active")))
    .orderBy(tenants.name);
}

export type ClubPresentationRow = { slug: string; name: string; region: string; status: string; paymentMode: string; sports: string[]; theme: unknown };

/** What the app needs to dress itself as a club, beyond the settings in lib/club-config.ts. */
export async function getClubPresentation(slug: string): Promise<ClubPresentationRow | null> {
  const rows = await orm()
    .select({ slug: tenants.slug, name: tenants.name, region: tenants.region, status: tenants.status, paymentMode: tenants.payment_mode, sports: tenants.sports, theme: tenants.theme })
    .from(tenants)
    .where(eq(tenants.slug, slug))
    .limit(1);
  return rows[0] ?? null;
}

/**
 * Every club a person belongs to, across clubs (MULTI_CLUB, Phase 3 step 11):
 * under TENANT_SCOPE=enforce club_members shows only the club a statement
 * runs as, so this asks the database's player_clubs_of() (migration 0071,
 * SECURITY DEFINER, the app's role only), which answers for this one account
 * only. Null when the function isn't there yet (the migration hasn't run):
 * the caller then lists as before.
 */
export async function listAllClubsForPlayer(playerId: number): Promise<ClubMembershipRow[] | null> {
  try {
    const { rows } = await sql.query<ClubMembershipRow>(
      `SELECT t.slug, t.name, t.region, m.role, m.status, t.theme
       FROM player_clubs_of($1) m JOIN tenants t ON t.id = m.club_id
       ORDER BY t.name, t.id`,
      [playerId],
    );
    return rows;
  } catch (err) {
    // 42883: no such function (before migration 0071).
    if ((err as { code?: string })?.code === "42883") return null;
    throw err;
  }
}
