import { screenText, withoutTags } from "@luvallplay/core/social";
import { sql } from "./database";
import { clubShortName } from "./club-brand";
import { tenantSlugSetting } from "./tenant-settings";
import { tellMentionsAfter } from "./social/mentions-after";

// Admin → Photos is the club's own page: it lists, counts, changes and
// features only the photos filed under the club this deployment serves
// (TENANT_SLUG), whatever the connection could see. Under
// TENANT_SCOPE=enforce the connection is scoped to that club already; this
// keeps it so where it isn't (an owner's connection, `shadow`).
const OWN_CLUB = (n: number) => `ph.tenant_id = COALESCE(app_tenant_id(), (SELECT id FROM tenants WHERE slug = $${n}))`;

// Photos players share from their profile. Approved photos join the main
// site Gallery pool. Every upload is checked by Google Cloud Vision
// SafeSearch first (lib/photo-moderation.ts); anything unchecked or doubtful
// waits for an admin, and blocked photos never appear anywhere public.
//
// A photo also says what it is for (`purpose`, migration 0025): the Gallery
// (every photo shared from a profile), a Social post or a Marketplace
// listing. Everything about the Gallery here (the public pool, "my photos",
// the 20 a day, a player's own delete, featuring) reads Gallery photos only.
// The admin's review (the lists, the count, approve and block, the storage
// total) covers every purpose: a held photo for a post waits in the same
// queue. Photos for posts and listings are written by lib/social/photos.ts.

export const PHOTOS_PER_DAY = 20;

export type PhotoStatus = "pending" | "approved" | "needs_review" | "rejected" | "hidden";
export type PhotoPurpose = "gallery" | "social" | "market";

export type Photo = {
  id: number;
  playerId: number;
  originalUrl: string;
  displayUrl: string;
  thumbUrl: string;
  width: number | null;
  height: number | null;
  bytes: number;
  status: PhotoStatus;
  purpose: PhotoPurpose;
  safesearch: Record<string, string> | null;
  caption: string | null;
  featured: boolean;
  createdAt: string;
  reviewedAt: string | null;
};

type PhotoRow = {
  id: number;
  player_id: number;
  original_url: string;
  display_url: string;
  thumb_url: string;
  width: number | null;
  height: number | null;
  bytes: string | number;
  status: string;
  purpose: string;
  safesearch: Record<string, string> | null;
  caption: string | null;
  featured: boolean;
  created_at: Date;
  reviewed_at: Date | null;
};

function mapPhoto(r: PhotoRow): Photo {
  return {
    id: r.id,
    playerId: r.player_id,
    originalUrl: r.original_url,
    displayUrl: r.display_url,
    thumbUrl: r.thumb_url,
    width: r.width,
    height: r.height,
    bytes: Number(r.bytes),
    status: r.status as PhotoStatus,
    purpose: r.purpose as PhotoPurpose,
    safesearch: r.safesearch,
    caption: r.caption,
    featured: r.featured,
    createdAt: new Date(r.created_at).toISOString(),
    reviewedAt: r.reviewed_at ? new Date(r.reviewed_at).toISOString() : null,
  };
}

/** How many Gallery photos this player shared in the last day (photos for posts and listings have their own count). */
export async function countPhotosToday(playerId: number): Promise<number> {
  const { rows } = await sql`
    SELECT count(*)::int AS n FROM player_photos
    WHERE player_id = ${playerId} AND purpose = 'gallery' AND created_at > NOW() - INTERVAL '24 hours';
  `;
  return (rows[0]?.n as number) ?? 0;
}

/** Stores a Gallery photo (the purpose is the column's default). */
export async function insertPhoto(input: {
  playerId: number;
  originalUrl: string;
  displayUrl: string;
  thumbUrl: string;
  width: number | null;
  height: number | null;
  bytes: number;
  caption: string | null;
}): Promise<number> {
  const { rows } = await sql`
    INSERT INTO player_photos (player_id, original_url, display_url, thumb_url, width, height, bytes, caption, consent_at)
    VALUES (${input.playerId}, ${input.originalUrl}, ${input.displayUrl}, ${input.thumbUrl}, ${input.width}, ${input.height},
      ${input.bytes}, ${input.caption}, NOW())
    RETURNING id;
  `;
  return rows[0].id as number;
}

export async function setPhotoModeration(id: number, status: PhotoStatus, safesearch: Record<string, string> | null): Promise<void> {
  await sql`
    UPDATE player_photos SET status = ${status}, safesearch = ${safesearch ? JSON.stringify(safesearch) : null}::jsonb
    WHERE id = ${id};
  `;
}

/** A player's own Gallery photos ("My photos"). */
export async function listPhotosForPlayer(playerId: number): Promise<Photo[]> {
  if (!process.env.POSTGRES_URL) return [];
  const { rows } = await sql`
    SELECT * FROM player_photos WHERE player_id = ${playerId} AND purpose = 'gallery' AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 200;
  `;
  return rows.map((r) => mapPhoto(r as PhotoRow));
}

/**
 * The players' app's "My photos": everything the person uploaded in this club, newest first. Their Gallery photos and
 * the photos of their posts in this club's Social space (a post's photo only while the post is there: a photo uploaded
 * for a post never posted isn't theirs to see as a photo). `postId` is the post a photo is in, null for the Gallery's.
 */
export async function listPhotoLibrary(playerId: number, clubId: number | null): Promise<(Photo & { postId: number | null })[]> {
  if (!process.env.POSTGRES_URL) return [];
  const { rows } = await sql`
    SELECT ph.*, p.id AS post_id
    FROM player_photos ph
    LEFT JOIN LATERAL (
      SELECT p.id FROM social_posts p
      WHERE p.author_id = ph.player_id AND p.state <> 'removed'
        AND (p.photo_id = ph.id OR EXISTS (SELECT 1 FROM social_post_photos spp WHERE spp.post_id = p.id AND spp.photo_id = ph.id))
      LIMIT 1) p ON true
    WHERE ph.player_id = ${playerId} AND ph.deleted_at IS NULL
      AND (ph.purpose = 'gallery' OR (ph.purpose = 'social' AND p.id IS NOT NULL AND (${clubId}::int IS NULL OR ph.tenant_id = ${clubId})))
    ORDER BY ph.created_at DESC
    LIMIT 200;
  `;
  return rows.map((r) => ({ ...mapPhoto(r as PhotoRow), postId: r.post_id === null || r.post_id === undefined ? null : Number(r.post_id) }));
}

/** Soft-deletes a player's own Gallery photo; returns its URLs so the files can go too. A photo in a post goes with the post, not from "My photos". */
export async function deletePlayerPhoto(playerId: number, id: number): Promise<Photo | null> {
  const { rows } = await sql`
    UPDATE player_photos SET deleted_at = NOW()
    WHERE id = ${id} AND player_id = ${playerId} AND purpose = 'gallery' AND deleted_at IS NULL
    RETURNING *;
  `;
  return rows[0] ? mapPhoto(rows[0] as PhotoRow) : null;
}

export type GalleryPhoto = {
  id: number;
  displayUrl: string;
  thumbUrl: string;
  originalUrl: string;
  caption: string | null;
  credit: string;
  featured: boolean;
};

/** Approved, visible player photos for the main site Gallery. Never a photo uploaded for a post or a listing. */
export async function listGalleryPhotos(limit = 300): Promise<GalleryPhoto[]> {
  if (!process.env.POSTGRES_URL) return [];
  try {
    const { rows } = await sql.query(
      `SELECT ph.id, ph.display_url, ph.thumb_url, ph.original_url, ph.caption, ph.featured,
         coalesce(nullif(trim(p.display_name), ''),
           p.first_name || CASE WHEN p.last_name <> '' THEN ' ' || upper(left(p.last_name, 1)) || '.' ELSE '' END) AS credit
       FROM player_photos ph JOIN players p ON p.id = ph.player_id
       WHERE ph.status = 'approved' AND ph.purpose = 'gallery' AND ph.deleted_at IS NULL AND p.deleted_at IS NULL
       ORDER BY ph.featured DESC, ph.created_at DESC
       LIMIT $1;`,
      [limit],
    );
    return rows.map((r) => ({
      id: r.id as number,
      displayUrl: r.display_url as string,
      thumbUrl: r.thumb_url as string,
      originalUrl: r.original_url as string,
      caption: (r.caption as string | null) ?? null,
      credit: (r.credit as string) || clubShortName(),
      featured: Boolean(r.featured),
    }));
  } catch (err) {
    console.error("[photos] gallery query failed:", err);
    return [];
  }
}

export type AdminPhoto = Photo & { playerName: string; playerEmail: string };

/** The admin's lists, for every purpose: a photo held for a post or a listing is reviewed here too. */
export async function listPhotosForAdmin(filter: "review" | "blocked" | "approved" | "hidden"): Promise<AdminPhoto[]> {
  const statuses =
    filter === "review" ? ["needs_review", "pending"] : filter === "blocked" ? ["rejected"] : filter === "hidden" ? ["hidden"] : ["approved"];
  const { rows } = await sql.query(
    `SELECT ph.*, p.email, trim(p.first_name || ' ' || p.last_name) AS player_name
     FROM player_photos ph JOIN players p ON p.id = ph.player_id
     WHERE ph.status = ANY($1::text[]) AND ph.deleted_at IS NULL AND ${OWN_CLUB(2)}
     ORDER BY ph.created_at DESC LIMIT 300;`,
    [statuses, tenantSlugSetting()],
  );
  return rows.map((r) => ({
    ...mapPhoto(r as PhotoRow),
    playerName: (r.player_name as string) || (r.email as string),
    playerEmail: r.email as string,
  }));
}

/** This club's photos waiting for an admin, for every purpose. */
export async function countPhotosNeedingReview(): Promise<number> {
  if (!process.env.POSTGRES_URL) return 0;
  const { rows } = await sql.query(
    `SELECT count(*)::int AS n FROM player_photos ph WHERE ph.status IN ('needs_review', 'pending') AND ph.deleted_at IS NULL AND ${OWN_CLUB(1)};`,
    [tenantSlugSetting()],
  );
  return (rows[0]?.n as number) ?? 0;
}

/**
 * An admin's decision on one of this club's photos. Answers what the photo
 * is for, read from the row it changed, or null when no photo of this club
 * has that id (another club's, or none): then nothing changed.
 *
 * Approving a photo for a post also frees the post that was held for it
 * (releaseHeldPosts), in the same transaction: the photo and the post change
 * together or not at all. Any other decision leaves the post as it is.
 */
export async function adminSetPhotoStatus(id: number, status: PhotoStatus): Promise<{ purpose: PhotoPurpose } | null> {
  if (!Number.isSafeInteger(id) || id < 1) return null;
  const client = await sql.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query(
      `UPDATE player_photos ph SET status = $2, reviewed_at = NOW(), reviewed_by = 'admin' WHERE ph.id = $1 AND ${OWN_CLUB(3)} RETURNING ph.purpose, ph.player_id, ph.tenant_id;`,
      [id, status, tenantSlugSetting()],
    );
    const r = rows[0];
    const released = r && status === "approved" && r.purpose === "social" ? await releaseHeldPosts(client, id, Number(r.player_id), Number(r.tenant_id)) : [];
    await client.query("COMMIT");
    // A post that was held with tags in it tells the people tagged only now that it is shown (lib/social/mentions.ts).
    for (const postId of released) tellMentionsAfter(postId);
    return r ? { purpose: r.purpose as PhotoPurpose } : null;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

/**
 * A post saved `held` only because its photo was still waiting for an admin
 * (lib/social/posts.ts createPost) becomes `visible` once that photo is
 * approved (with several photos, C8: once any one of them is, since it was
 * held only while none was; the others join its carousel as they are approved), but only if its words would not be held on their own: the same
 * screenText runs on the body again, so a post held for its text stays held.
 * Only a `held` post of the photo's own author and club is looked at; one a
 * moderator hid or the author deleted is never touched.
 */
async function releaseHeldPosts(
  client: { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> },
  photoId: number,
  authorId: number,
  clubId: number,
): Promise<number[]> {
  const released: number[] = [];
  const { rows } = await client.query(
    `SELECT p.id, p.body FROM social_posts p
     WHERE (p.photo_id = $1 OR EXISTS (SELECT 1 FROM social_post_photos spp WHERE spp.post_id = p.id AND spp.photo_id = $1))
       AND p.author_id = $2 AND p.club_id = $3 AND p.state = 'held' FOR UPDATE OF p;`,
    [photoId, authorId, clubId],
  );
  for (const post of rows) {
    if (post.body !== null && screenText(withoutTags(String(post.body))) !== "ok") continue;
    const done = await client.query(`UPDATE social_posts SET state = 'visible' WHERE id = $1 AND state = 'held' RETURNING id;`, [post.id]);
    if (done.rows[0]) released.push(Number(post.id));
  }
  return released;
}

/** Featured means "first in the Gallery", so only a Gallery photo of this club can be. */
export async function adminSetFeatured(id: number, featured: boolean): Promise<void> {
  if (!Number.isSafeInteger(id) || id < 1) return;
  await sql.query(`UPDATE player_photos ph SET featured = $2 WHERE ph.id = $1 AND ph.purpose = 'gallery' AND ${OWN_CLUB(3)};`, [id, featured, tenantSlugSetting()]);
}

export async function getPhotoById(id: number): Promise<Photo | null> {
  const { rows } = await sql`SELECT * FROM player_photos WHERE id = ${id};`;
  return rows[0] ? mapPhoto(rows[0] as PhotoRow) : null;
}

/** Bytes stored, for every purpose: they all sit in the same store. */
export async function photoStorageBytes(): Promise<number> {
  const { rows } = await sql`SELECT coalesce(sum(bytes), 0)::bigint AS b FROM player_photos WHERE deleted_at IS NULL;`;
  return Number(rows[0]?.b ?? 0);
}
