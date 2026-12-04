// Where the club plays (/api/v1/app/clubs/{club}/place, the club page's "Where"): its members read it; its owners and
// admins (a platform admin counts) set it, clear it and look an address up. The club is the one in the path, which
// the wrapper has checked is this deployment's and open to the person (lib/app-api.ts); the role is checked here, on
// the server, for every write and every lookup (getAccess, packages/auth's isClubAdmin), as for joining
// (lib/app-club-join.ts). The app's controls only follow `canEdit`.
//
// WHERE IT IS KEPT: tenants.theme.directory { address, latitude, longitude }: the club's public listing, whose
// latitude and longitude the club search's map already reads (lib/app-club-directory.ts). No new column: a club's
// hall is presentation, like its cover, and never about a person.
//
// NOTIFICATIONS (docs/NOTIFICATIONS.md): none, on purpose. Setting the club's address concerns nobody in particular:
// nobody is mentioned, replied to, invited or asked anything.
import { isClubAdmin } from "@luvallplay/auth";
import type { BodyOf, QueryOf } from "@luvallplay/api/contract";
import { getAccess } from "./admin-roles";
import { fail } from "./app-api";
import { clubIdOf } from "./app-club-moderation";
import { directoryPosition } from "./app-club-directory";
import type { ClubConfig } from "./club-config";
import { sql } from "./database";
import { geocoder, type Geocoder, type Place } from "./geocode";
import type { Player } from "./player-db";

type Db = { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> };

/** The place in a club's theme, when it has a whole one (an address and a position that make sense). */
export function placeOfTheme(theme: unknown): Place | null {
  const d = (theme as { directory?: Record<string, unknown> } | null | undefined)?.directory;
  if (!d || typeof d !== "object") return null;
  const { latitude, longitude } = directoryPosition(d.latitude, d.longitude);
  const address = typeof d.address === "string" ? d.address.trim().slice(0, 200) : "";
  if (latitude === null || longitude === null || !address) return null;
  return { address, latitude, longitude };
}

export async function readPlace(db: Db, clubId: number): Promise<Place | null> {
  const row = (await db.query(`SELECT theme FROM tenants WHERE id = $1`, [clubId])).rows[0];
  return row ? placeOfTheme(row.theme) : null;
}

/** Writes the place (or clears it) into the club's listing, leaving the rest of the listing (listed, city, logo) as it was. */
export async function writePlace(db: Db, clubId: number, place: Place | null): Promise<void> {
  if (place) {
    await db.query(
      `UPDATE tenants SET theme = jsonb_set(COALESCE(theme, '{}'::jsonb), '{directory}',
         COALESCE(theme -> 'directory', '{}'::jsonb) || jsonb_build_object('address', $2::text, 'latitude', $3::float8, 'longitude', $4::float8)),
         updated_at = now()
       WHERE id = $1`,
      [clubId, place.address.trim().slice(0, 200), place.latitude, place.longitude],
    );
  } else {
    await db.query(
      `UPDATE tenants SET theme = CASE WHEN theme ? 'directory' THEN jsonb_set(theme, '{directory}', (theme -> 'directory') - 'address' - 'latitude' - 'longitude') ELSE theme END,
         updated_at = now()
       WHERE id = $1`,
      [clubId],
    );
  }
}

async function who(player: Player, club: ClubConfig) {
  const id = await clubIdOf(club);
  if (id === null) return null;
  const access = await getAccess(sql, player.id, player.email);
  return { id, admin: isClubAdmin(access) };
}

export async function clubPlace(player: Player, club: ClubConfig) {
  const w = await who(player, club);
  if (!w) return fail(404, "not_found");
  return { place: await readPlace(sql, w.id), canEdit: w.admin };
}

export async function clubPlaceSet(player: Player, club: ClubConfig, body: BodyOf<"clubs.placeSet">) {
  const w = await who(player, club);
  if (!w) return fail(404, "not_found");
  if (!w.admin) return fail(403, "forbidden");
  await writePlace(sql, w.id, body.place);
  return { place: await readPlace(sql, w.id), canEdit: true };
}

export async function clubPlaceSearch(player: Player, club: ClubConfig, query: QueryOf<"clubs.placeSearch">, g: Geocoder = geocoder()) {
  const w = await who(player, club);
  if (!w) return fail(404, "not_found");
  if (!w.admin) return fail(403, "forbidden");
  const results = await g.search(query.q, { country: club.country, lang: player.lang });
  if (results === "unavailable") return fail(503, "unavailable");
  return { results };
}
