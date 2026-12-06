// A post's photos (build sheet C8, the photo carousel). Pure: no I/O.
//
// A post carries up to POST_PHOTOS_MAX photos. Six, as a Marketplace listing
// (market_listing_photos, 0031): enough to tell a night at the club in
// pictures, few enough that the dots under the carousel stay countable at a
// glance on a 375 px phone, that posting them on a phone's data stays quick
// (each is one ~1600 px WebP), and that two full posts fit inside the photo
// store's 20 photos a day per person (lib/social/photos.ts).
//
// The first photo is the post's `photo_id` (every post before C8 has at most
// that one, and older apps read only it); the others sit in
// social_post_photos at positions 2 to 6 (migration 0063).

/** The most photos one post may carry. */
export const POST_PHOTOS_MAX = 6;

const MAX_INT4 = 2_147_483_647;
const isPhotoId = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 1 && v <= MAX_INT4;

/**
 * The photos a new post asks for, in their order, from the request's two
 * fields: `photoIds` (the carousel's list, C8) and `photoId` (one photo, as
 * every app before C8 sends it). Either may be left out or null.
 *
 * - `photoIds` alone: 1 to POST_PHOTOS_MAX ids, each once. An empty list is
 *   no photo.
 * - `photoId` alone: that one photo.
 * - both: `photoId` must be the list's first (an app may send both so an
 *   older server still gets the first photo); anything else is refused.
 *
 * Anything that isn't one of these is `invalid`.
 */
export function postPhotoIds(photoId: unknown, photoIds: unknown): { ok: true; ids: number[] } | { ok: false } {
  const one = photoId === undefined || photoId === null ? null : photoId;
  if (one !== null && !isPhotoId(one)) return { ok: false };
  if (photoIds === undefined || photoIds === null) return { ok: true, ids: one === null ? [] : [one] };
  if (!Array.isArray(photoIds) || photoIds.length > POST_PHOTOS_MAX || !photoIds.every(isPhotoId)) return { ok: false };
  if (new Set(photoIds).size !== photoIds.length) return { ok: false };
  if (one !== null && photoIds[0] !== one) return { ok: false };
  return { ok: true, ids: [...photoIds] };
}

/** What the image check (or an admin) said of a photo when the post was written. */
export type PostPhotoStatus = "approved" | "needs_review";

/**
 * Whether a post waits (`held`) for its photos: only when it has photos and
 * none of them is approved yet, so there would be nothing to show. A post
 * with at least one approved photo is shown with those; one still waiting
 * joins the carousel once an admin approves it, and one refused never does.
 * (With one photo this is the rule every post had before C8.)
 */
export function heldForPhotos(statuses: readonly PostPhotoStatus[]): boolean {
  return statuses.length > 0 && !statuses.includes("approved");
}
