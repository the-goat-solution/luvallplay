// A post's photos, without React: the composer's list (each photo uploaded and
// checked as it is chosen) and the post card's carousel (PhotoCarousel.tsx).
// Up to `me.limits.photos` (the server's POST_PHOTOS_MAX, 6); a server that
// doesn't send it takes one, as before.
import { safePhotoUrl } from "./logic.ts";

/** One photo in the composer: on its way, in (approved or waiting for a person to check it), refused, or failed. */
export type ComposerPhoto = {
  key: string;
  preview: string;
  state: "uploading" | "approved" | "needs_review" | "rejected" | "failed";
  id: number | null;
  /** 0 to 100 while it uploads, when the store says. */
  progress?: number;
  /** Why it failed, when known: the day's photos are used up. */
  limit?: boolean;
};

/** How many photos one post may have: what the server says, else one (an older server). */
export function photoCap(limit: number | undefined): number {
  return limit && limit > 0 ? Math.floor(limit) : 1;
}

/** Moves the photo at `from` to `to` (the first shows first); a move off either end changes nothing. */
export function movePhoto<T>(photos: readonly T[], from: number, to: number): T[] {
  if (to < 0 || to >= photos.length || from < 0 || from >= photos.length || from === to) return [...photos];
  const out = [...photos];
  const [p] = out.splice(from, 1);
  out.splice(to, 0, p as T);
  return out;
}

/** Photos that take a place: everything but a refused one (it can only be removed, and a new pick clears it). */
export function photosKept(photos: readonly ComposerPhoto[]): number {
  return photos.filter((p) => p.state !== "rejected").length;
}

/** Of the files picked, those that fit in the places left, and whether any were left out. */
export function photosToAdd<T>(picked: readonly T[], photos: readonly ComposerPhoto[], cap: number): { add: T[]; skipped: boolean } {
  const room = Math.max(0, cap - photosKept(photos));
  return { add: picked.slice(0, room), skipped: picked.length > room };
}

/**
 * The photo ids the post is sent with, in the order shown, or "wait" while one is still uploading or one failed (the
 * person tries it again or removes it: a post never goes without a photo they think is in it). A refused photo is
 * never sent; its own line says so.
 */
export function postPhotoIdsOf(photos: readonly ComposerPhoto[]): number[] | "wait" {
  if (photos.some((p) => p.state === "uploading" || p.state === "failed")) return "wait";
  return photos.flatMap((p) => (p.id !== null && (p.state === "approved" || p.state === "needs_review") ? [p.id] : []));
}

/** What the post is sent with: one photo as `photoId` (what every server reads), several as `photoIds` with the first as `photoId` too. */
export function photoFields(ids: readonly number[]): { photoId?: number; photoIds?: number[] } {
  if (ids.length === 0) return {};
  if (ids.length === 1) return { photoId: ids[0] };
  return { photoId: ids[0], photoIds: [...ids] };
}

type ShownPhoto = { url: string; width: number | null; height: number | null };

/**
 * The photos a post card shows, in order: the post's `photos` (the server sends them only when two or more passed the
 * check), each an https address; an unsafe one is left out. Empty when the post shows one photo (or none) the old way.
 */
export function shownPhotos(post: { photos?: readonly ShownPhoto[] | null }): ShownPhoto[] {
  return (post.photos ?? []).flatMap((p) => {
    const url = safePhotoUrl(p.url);
    return url ? [{ url, width: p.width, height: p.height }] : [];
  });
}

/** The carousel window's shape: the first photo's, kept between a tall 4:5 and a wide 16:9 so every photo fits it; square when unknown. */
export function carouselRatio(width: number | null | undefined, height: number | null | undefined): number {
  if (!width || !height || width <= 0 || height <= 0) return 1;
  return Math.min(16 / 9, Math.max(4 / 5, width / height));
}

/** The slide in view, from how far the strip is scrolled (either direction of text), kept within the photos. */
export function slideAt(scrollLeft: number, width: number, count: number): number {
  if (count <= 0 || width <= 0) return 0;
  return Math.min(count - 1, Math.max(0, Math.round(Math.abs(scrollLeft) / width)));
}
