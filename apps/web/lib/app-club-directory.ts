// The club directory of the players' app (Clubs tab, "find a club"): the
// clubs that chose to be listed publicly, found by name or city.
//
// What "listed" means. The website's club finder is a curated list in the
// site's own content (apps/site), not in the database, so there is no flag to
// reuse. A club is listed here only when its platform record (tenants.theme,
// a platform table the app's role can read) says so on purpose:
//   theme.directory = { listed: true, city?: string, logoUrl?: string, latitude?: number, longitude?: number }
// latitude and longitude are where the club plays (its hall), for the app's
// nearest-first list and map: both or neither.
// Nothing is listed by default. A proper column is a migration.
// A private (invite only) club is never listed, even when opted in
// (tenants.privacy, migration 0044; build sheet item 1.2).
//
// What it never shows: a person, a member list, a junior, a club's settings.
// The member count is rounded down and hidden for small clubs.
import { foldForSearch, sqlFold } from "@luvallplay/core/text-fold";
import { DIRECTORY_MAX_LIMIT } from "@luvallplay/api/schemas";
import type { ResolvedClubTheme } from "@luvallplay/ui";
import { appClubTheme } from "./app-club-look.ts";
import { sql } from "./database.ts";

/** Under this many members a club's size is not shown (null): a tiny club could be picked out. */
export const DIRECTORY_MIN_MEMBERS = 5;
/** A shown count is rounded down to a multiple of this. */
export const DIRECTORY_COUNT_STEP = 5;

export type DirectoryClub = { slug: string; name: string; logoUrl: string | null; sports: string[]; city: string | null; memberCount: number | null; latitude: number | null; longitude: number | null; country: string | null; theme: ResolvedClubTheme; apiBase: string | null };
export type DirectoryPage = { clubs: DirectoryClub[]; nextCursor: string | null };

export function directoryMemberCount(n: number): number | null {
  if (!Number.isFinite(n) || n < DIRECTORY_MIN_MEMBERS) return null;
  return Math.floor(n / DIRECTORY_COUNT_STEP) * DIRECTORY_COUNT_STEP;
}

/** The cursor holds only where the last row was (its folded name and id). */
export function encodeDirectoryCursor(folded: string, id: number): string {
  return Buffer.from(JSON.stringify([folded, id])).toString("base64url");
}
export function decodeDirectoryCursor(cursor: string): { folded: string; id: number } | null {
  try {
    const v = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as unknown;
    if (!Array.isArray(v) || v.length !== 2) return null;
    const [folded, id] = v as [unknown, unknown];
    if (typeof folded !== "string" || folded.length > 200 || typeof id !== "number" || !Number.isInteger(id) || id < 1 || id > 2_147_483_647) return null;
    return { folded, id };
  } catch {
    return null;
  }
}

/** An https address only: a path would mean the club's own site, which another club's app can't open. */
export function directoryLogo(v: unknown): string | null {
  return typeof v === "string" && v.length <= 500 && /^https:\/\/[^\s"'<>]+$/.test(v) ? v : null;
}

/** A position from the listing record: two numbers on the globe, else neither. */
export function directoryPosition(latitude: unknown, longitude: unknown): { latitude: number | null; longitude: number | null } {
  const ok = (v: unknown, most: number): v is number => typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= most;
  return ok(latitude, 90) && ok(longitude, 180) ? { latitude, longitude } : { latitude: null, longitude: null };
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

function directoryOf(theme: unknown): Pick<DirectoryClub, "city" | "logoUrl" | "latitude" | "longitude"> {
  const t = obj(theme);
  const d = obj(t.directory);
  const city = typeof d.city === "string" ? d.city.trim().slice(0, 100) : "";
  return { city: city || null, logoUrl: directoryLogo(d.logoUrl) ?? directoryLogo(t.logoUrl), ...directoryPosition(d.latitude, d.longitude) };
}

export type DirectoryInput = { q?: string; limit?: number; cursor?: string };

/**
 * Where a listed club's API is, for the app (MULTI_CLUB, Phase 3 step 11): given the club's slug and region, the API
 * base that serves it, or null when this deployment can't say one does (the app then asks its own host, as before).
 */
export type ApiBaseFor = (club: { slug: string; region: string }) => string | null;

/**
 * One page of listed clubs, by folded name then id. Null when the cursor is not one this endpoint made. `origin`: the
 * address the app reached us by, for a look's files (lib/app-club-look.ts).
 */
export async function listDirectory(input: DirectoryInput, origin = "", apiBaseFor: ApiBaseFor = () => null): Promise<DirectoryPage | null> {
  const limit = Math.min(Math.max(Math.trunc(input.limit ?? 20), 1), DIRECTORY_MAX_LIMIT);
  const after = input.cursor ? decodeDirectoryCursor(input.cursor) : null;
  if (input.cursor && !after) return null;
  const typed = foldForSearch(input.q ?? "");

  const params: unknown[] = [];
  // A private club is never listed (build sheet item 1.2; read through to_jsonb so a database before migration 0044 lists as before).
  const where = [`status = 'active'`, `theme #> '{directory,listed}' = 'true'::jsonb`, `privacy_level <> 'private'`];
  if (typed) {
    // Contains (so a prefix matches too), on the name or the city; % _ \ typed by the person are plain letters.
    params.push(`%${typed.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
    // A country code typed whole ("nz") matches too; the app matches country names on the device.
    params.push(typed);
    where.push(`(fname LIKE $${params.length - 1} OR fcity LIKE $${params.length - 1} OR lower(country) = $${params.length})`);
  }
  if (after) {
    params.push(after.folded, after.id);
    where.push(`(fname, id) > ($${params.length - 1}::text, $${params.length}::int)`);
  }
  params.push(limit + 1);
  const text = `
    SELECT id, slug, name, sports, theme, country, region, fname FROM (
      SELECT id, slug, name, sports, theme, country, region, status, privacy_level,
             ${sqlFold("name")} AS fname,
             ${sqlFold("city_text")} AS fcity
      FROM (SELECT tenants.*, COALESCE(theme #>> '{directory,city}', '') AS city_text, COALESCE(to_jsonb(tenants) ->> 'privacy', 'public') AS privacy_level FROM tenants) x
    ) t
    WHERE ${where.join(" AND ")}
    ORDER BY fname, id
    LIMIT $${params.length}`;
  const rows = (await sql.query<{ id: number; slug: string; name: string; sports: string[]; theme: unknown; country: string | null; region: string; fname: string }>(text, params)).rows;

  const page = rows.slice(0, limit);
  const counts = new Map<number, number>();
  if (page.length) {
    // One grouped count for the whole page, not one per club. Under row-level
    // security the app's role counts only its own club's members, so every
    // other club shows null: the safe direction.
    const c = await sql.query<{ tenant_id: number; n: number }>(
      `SELECT tenant_id, count(*)::int AS n FROM club_members WHERE tenant_id = ANY($1::int[]) AND status = 'active' AND role <> 'guest' GROUP BY tenant_id`,
      [page.map((r) => r.id)],
    );
    for (const r of c.rows) counts.set(r.tenant_id, r.n);
  }
  const clubs: DirectoryClub[] = page.map((r) => {
    const d = directoryOf(r.theme);
    return {
      slug: r.slug,
      name: r.name,
      logoUrl: d.logoUrl,
      sports: Array.isArray(r.sports) ? r.sports : [],
      city: d.city,
      memberCount: directoryMemberCount(counts.get(r.id) ?? 0),
      latitude: d.latitude,
      longitude: d.longitude,
      country: typeof r.country === "string" && /^[A-Z]{2}$/.test(r.country) ? r.country : null,
      theme: appClubTheme(r.theme, r.slug, origin),
      apiBase: apiBaseFor({ slug: r.slug, region: r.region }),
    };
  });
  const last = page[page.length - 1];
  return { clubs, nextCursor: rows.length > limit && last ? encodeDirectoryCursor(last.fname, last.id) : null };
}
