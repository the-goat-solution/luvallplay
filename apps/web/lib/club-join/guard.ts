// Members only, on the server (build sheet item 1.2, structure rule C8): a club
// that is request-to-join or private shows its own endpoints to its members
// (an active club_members row of a live account), its owners, admins and
// coaches, and platform admins only. Anyone else gets 403 not_member, except
// on the endpoints that let them join (JOIN_ENDPOINTS). A public club, which
// every club is until an owner or admin changes it, reads nothing beyond its
// level: exactly today's behaviour.
//
// The level is cached per club for a short while (it changes rarely); this
// instance forgets it at once when an owner or admin changes it here, and
// other instances within PRIVACY_CACHE_MS.
import type { EndpointId } from "@luvallplay/api/contract";
import { privacyOf, type ClubPrivacy } from "@luvallplay/core/club-join";
import { mayUseClub, type Db } from "./store.ts";

/** The club endpoints a non-member may call: where they stand, join or ask, and withdraw their request. */
export const JOIN_ENDPOINTS: ReadonlySet<string> = new Set<EndpointId>(["clubs.config", "clubs.joinState", "clubs.join", "clubs.joinWithdraw"]);

const PRIVACY_CACHE_MS = 30_000;
const cache = new Map<string, { at: number; id: number; privacy: ClubPrivacy }>();

/** Forget the cached level of every club (after an owner or admin changed one here; tests). */
export function forgetPrivacy(): void {
  cache.clear();
}

async function level(db: Db, slug: string, now: number): Promise<{ id: number; privacy: ClubPrivacy } | null> {
  const hit = cache.get(slug);
  if (hit && now - hit.at < PRIVACY_CACHE_MS) return hit;
  let row: Record<string, unknown> | undefined;
  try {
    row = (await db.query(`SELECT t.id, to_jsonb(t) ->> 'privacy' AS privacy FROM tenants t WHERE t.slug = $1`, [slug])).rows[0];
  } catch (err) {
    // Before migration 0003 there are no club rows, so no club has a level: today's behaviour.
    if ((err as { code?: string })?.code === "42P01") return null;
    throw err;
  }
  if (!row) return null;
  const v = { at: now, id: Number(row.id), privacy: privacyOf(row.privacy) };
  cache.set(slug, v);
  return v;
}

/** The level of the club `slug` (public when it has no row). */
export async function privacyBySlug(db: Db, slug: string, now = Date.now()): Promise<ClubPrivacy> {
  return (await level(db, slug, now))?.privacy ?? "public";
}

/** Whether `playerId` may use endpoint `id` of the club `slug`; true for every public club. */
export async function clubOpenTo(db: Db, id: string, slug: string, playerId: number, now = Date.now()): Promise<boolean> {
  if (JOIN_ENDPOINTS.has(id)) return true;
  const club = await level(db, slug, now);
  // No row: the club's settings come from the app's own config (lib/club.ts) and nothing has a level yet.
  if (!club || club.privacy === "public") return true;
  return mayUseClub(db, club.id, playerId);
}
