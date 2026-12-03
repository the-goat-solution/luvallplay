// The players' app's My photos (/api/v1/app/clubs/{club}/me/photos…): the
// website's own steps (lib/photos-service.ts, lib/photos-db.ts).
import type { Player } from "./player-db";
import { PHOTOS_PER_DAY, listPhotoLibrary } from "./photos-db";
import { publicBlobUploadMode } from "./public-blob";

/** Everything the person uploaded in this club: their Gallery photos and their posts' photos (lib/photos-db.ts listPhotoLibrary). */
export async function myPhotos(player: Player, clubId: number | null) {
  const photos = await listPhotoLibrary(player.id, clubId);
  return {
    photos: photos.map((p) => ({
      id: p.id, thumbUrl: p.thumbUrl, displayUrl: p.displayUrl, status: p.status, caption: p.caption, createdAt: p.createdAt,
      source: p.postId === null ? ("gallery" as const) : ("post" as const), postId: p.postId,
    })),
    uploadMode: publicBlobUploadMode(),
    perDay: PHOTOS_PER_DAY,
  };
}

export { deleteOwnPhoto, photoUploadAnswer, registerPhoto } from "./photos-service";
