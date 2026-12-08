// My photos: the list, sharing (prepared on the device, uploaded straight to
// the club's photo store, then registered and checked), and deleting.
import type { AppKey } from "@luvallplay/i18n/app";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ResponseOf } from "@luvallplay/api/contract";
import { API_PREFIX } from "@luvallplay/api/routes";
import { apiForClub, clubHost, store } from "../../app.ts";
import { useCurrentClub, useWho } from "../../hooks.tsx";

export type MyPhotos = ResponseOf<"photos.list">;
export type PhotoStatus = MyPhotos["photos"][number]["status"];
export type MyPhoto = MyPhotos["photos"][number];

/** How many photos Me's strip shows before "View all". */
export const PREVIEW = 6;

/** Where a photo is, in words and in tone (photos' status line, on Me's upload results and the photos page). */
export const STATUS: Record<PhotoStatus, [AppKey, string]> = {
  approved: ["ph_status_approved", "ok"],
  needs_review: ["ph_status_review", "wait"],
  pending: ["ph_status_review", "wait"],
  rejected: ["ph_status_rejected", "bad"],
  hidden: ["ph_status_hidden", "bad"],
};

function useClub() {
  const who = useWho();
  const { current, slug, config } = useCurrentClub();
  const on = !!config && config.modules.includes("gallery");
  return { who, slug: slug as string, current, ready: !!who && !!slug && !!current && on, api: apiForClub(current?.apiBase) };
}

export function usePhotos() {
  const { who, slug, ready, api } = useClub();
  return useQuery({ queryKey: ["photos", slug, who], queryFn: ({ signal }) => api.photos.list({ club: slug }, { signal }), enabled: ready, staleTime: 30_000 });
}

export function useDeletePhoto() {
  const { slug, api } = useClub();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.photos.delete({ club: slug, id }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["photos"] }),
  });
}

export type PhotoClub = { slug: string; apiBase?: string };
type ShareOpts = { playerId: number; index: number; caption: string; presigned: boolean };

/** Shares one photo to a club's Gallery (prepared on the device, uploaded, registered and checked); resolves to its status. */
export async function sharePhotoTo(club: PhotoClub, file: File, opts: ShareOpts): Promise<PhotoStatus> {
  const [blob, { preparePhoto }] = await Promise.all([import("@vercel/blob/client"), import("../../lib/image-prep.ts")]);
  const prepared = await preparePhoto(file);
  const token = store.get().token;
  const upload = opts.presigned ? blob.uploadPresigned : blob.upload;
  const common = {
    access: "public" as const,
    handleUploadUrl: `${clubHost(club.apiBase) || window.location.origin}${API_PREFIX}/clubs/${encodeURIComponent(club.slug)}/me/photos/upload`,
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  };
  const base = `photos/${opts.playerId}/${Date.now()}-${opts.index}`;
  const ext = (b: Blob) => (b.type === "image/webp" ? "webp" : "jpg");
  const [original, display, thumb] = await Promise.all([
    upload(`${base}-original.jpg`, prepared.original, { ...common, multipart: !opts.presigned && prepared.original.size > 8 * 1024 * 1024 }),
    upload(`${base}-display.${ext(prepared.display)}`, prepared.display, common),
    upload(`${base}-thumb.${ext(prepared.thumb)}`, prepared.thumb, common),
  ]);
  const r = await apiForClub(club.apiBase).photos.add({ club: club.slug }, {
    originalUrl: original.url,
    displayUrl: display.url,
    thumbUrl: thumb.url,
    width: prepared.width,
    height: prepared.height,
    bytes: prepared.original.size + prepared.display.size + prepared.thumb.size,
    caption: opts.caption.trim() || null,
    consent: true,
  });
  return r.status;
}

/** Shares one photo to the club in view's Gallery; resolves to its status after the check. */
export function useSharePhoto() {
  const { slug, current } = useClub();
  return (file: File, opts: ShareOpts) => sharePhotoTo({ slug, apiBase: current?.apiBase }, file, opts);
}

/** A club's Gallery as the composer needs it: whether photos can go there, and how they upload. Asked only while `enabled`. */
export function useGalleryOf(club: PhotoClub | null, enabled: boolean) {
  const who = useWho();
  return useQuery({
    queryKey: ["photos", club?.slug ?? "", who],
    queryFn: ({ signal }) => apiForClub(club?.apiBase).photos.list({ club: club!.slug }, { signal }),
    enabled: enabled && !!club && !!who,
    staleTime: 30_000,
  });
}
