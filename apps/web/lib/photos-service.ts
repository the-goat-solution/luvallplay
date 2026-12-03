// A player's own photos, as the website's /api/profile/photos routes and
// the players' app share them: the upload token (straight to the public
// Blob store, only into the player's own folder, only images, at most 20 a
// day), registering an uploaded photo (SafeSearch, then the Gallery, an
// admin's review or hidden, with the admins emailed), and deleting one.
//
// These are the Gallery's photos. Photos for Social posts and Marketplace
// listings (lib/social/photos.ts) use the same upload answer and the same
// own-folder check with their own folder and their own daily count, and are
// never registered here.
import { revalidatePath } from "next/cache";
import { issueSignedToken } from "@vercel/blob";
import { handleUpload, handleUploadPresigned, type HandleUploadBody, type HandleUploadPresignedBody } from "@vercel/blob/client";
import { z } from "zod";
import { cleanText, screenText } from "@luvallplay/core/social";
import { PHOTOS_PER_DAY, countPhotosToday, deletePlayerPhoto, insertPhoto, setPhotoModeration } from "./photos-db";
import { moderateImage, type ModerationResult } from "./photo-moderation";
import { sendAdminAlertEmail } from "./player-email";
import { deletePublicBlobs, publicBlobAuth } from "./public-blob";
import { emitToPlayers } from "./webhooks";

type Who = { id: number; email: string; firstName: string; lastName: string };
type Answer = { status: number; json: Record<string, unknown> };

const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 25 * 1024 * 1024;
const VALID_MS = 10 * 60 * 1000;

/** The store's top folder for Gallery photos: photos/<player id>/… */
export const GALLERY_FOLDER = "photos";
const FOLDER = /^[a-z][a-z0-9-]*$/;

/**
 * Where an upload may go and whether it may go at all. `folder` is a top
 * folder of the store, a plain name from the code. `refuse` answers a reason
 * to say no (the day's limit: any text, it is never shown), or null.
 */
export type UploadRules = { folder: string; refuse: () => Promise<string | null> };

/**
 * Why an upload was refused, as the person's app is told: a fixed code,
 * never the store library's own error text (that can name paths, hosts or
 * the store's settings, and goes to the server's log only).
 */
export type UploadRefusal = "wrong_folder" | "daily_limit" | "failed";

/** A refusal of ours (the folder or the day's limit), told apart from the store library's own errors. */
class Refused extends Error {
  readonly code: UploadRefusal;
  constructor(code: UploadRefusal) {
    super(code);
    this.code = code;
  }
}

/**
 * Answers the Blob client's upload call, in the flavour the store is set up
 * for (lib/public-blob.ts): a client token signed with the read-write
 * token, or a presigned upload URL. Without `rules` it is a Gallery upload:
 * the player's own photos/ folder, at most 20 a day. A refusal is answered
 * 400 with one of the UploadRefusal codes.
 */
export async function photoUploadAnswer(request: Request, playerId: number, body: unknown, rules?: UploadRules): Promise<Answer> {
  const auth = publicBlobAuth();
  if (!auth) return { status: 503, json: { error: "not_configured" } };
  const folder = rules?.folder ?? GALLERY_FOLDER;
  if (!FOLDER.test(folder)) throw new Error(`photoUploadAnswer: "${folder}" is not a folder name.`);
  const refuse = rules?.refuse ?? (async () => ((await countPhotosToday(playerId)) >= PHOTOS_PER_DAY ? "Daily photo limit reached" : null));
  const guard = async (pathname: string) => {
    if (!pathname.startsWith(`${folder}/${playerId}/`) || pathname.includes("..")) throw new Refused("wrong_folder");
    if (await refuse()) throw new Refused("daily_limit");
  };
  try {
    if ("token" in auth) {
      const result = await handleUpload({
        token: auth.token,
        request,
        body: body as HandleUploadBody,
        onBeforeGenerateToken: async (pathname) => {
          await guard(pathname);
          return { allowedContentTypes: ALLOWED_TYPES, maximumSizeInBytes: MAX_BYTES, addRandomSuffix: true, validUntil: Date.now() + VALID_MS };
        },
      });
      return { status: 200, json: result as unknown as Record<string, unknown> };
    }
    const result = await handleUploadPresigned({
      request,
      body: body as HandleUploadPresignedBody,
      // Only needed to verify upload-completed callbacks, which we don't ask for.
      webhookPublicKey: process.env.PHOTO_WEBHOOK_PUBLIC_KEY || "unused",
      getSignedToken: async (pathname) => {
        await guard(pathname);
        const token = await issueSignedToken({
          storeId: auth.storeId,
          pathname,
          operations: ["put"],
          allowedContentTypes: ALLOWED_TYPES,
          maximumSizeInBytes: MAX_BYTES,
          validUntil: Date.now() + VALID_MS,
        });
        return { token, urlOptions: { addRandomSuffix: true } };
      },
    });
    return { status: 200, json: result as unknown as Record<string, unknown> };
  } catch (err) {
    if (err instanceof Refused) return { status: 400, json: { error: err.code } };
    // The store library's own error: its words stay in the server's log.
    console.error(`[photos] an upload into ${folder}/ was refused: ${String((err as Error)?.message ?? err).slice(0, 200)}`);
    return { status: 400, json: { error: "failed" satisfies UploadRefusal } };
  }
}

const url = z.string().url().max(500);
export const photoRegisterSchema = z.object({
  originalUrl: url,
  displayUrl: url,
  thumbUrl: url,
  width: z.number().int().positive().max(20000).nullable(),
  height: z.number().int().positive().max(20000).nullable(),
  bytes: z.number().int().nonnegative().max(100 * 1024 * 1024),
  caption: z.string().trim().max(140).nullable().optional(),
  consent: z.literal(true),
});

/**
 * The host our own public Blob store serves files from
 * (<store id>.public.blob.vercel-storage.com), from the store's token or its
 * id, as the Blob library itself builds it. Null when no store is connected
 * or the id can't be read: a caller that pins to it then accepts nothing.
 */
export function ownStoreHost(): string | null {
  const auth = publicBlobAuth();
  if (!auth) return null;
  // The read-write token is vercel_blob_rw_<store id>_<secret>; a connected store's id is store_<store id>.
  const storeId = "token" in auth ? (auth.token.split("_")[3] ?? "") : auth.storeId.replace(/^store_/, "");
  return /^[A-Za-z0-9]+$/.test(storeId) ? `${storeId.toLowerCase()}.public.blob.vercel-storage.com` : null;
}

/**
 * Only files in this player's own folder (the Gallery's folder unless
 * another is named) of OUR public Blob store: the host must be exactly
 * `pin.host`, which is ownStoreHost() unless a caller names it. A file in
 * somebody else's Vercel store, under the same folder name, is refused: its
 * owner could change it after the image check. A null host (no store
 * connected) accepts nothing. The Gallery, posts and listings all pin
 * (store launch, task 3.3).
 */
export function ownBlob(raw: string, playerId: number, folder: string = GALLERY_FOLDER, pin: { host: string | null } = { host: ownStoreHost() }): boolean {
  if (!FOLDER.test(folder) || !Number.isSafeInteger(playerId) || playerId < 1) return false;
  if (!pin.host) return false;
  try {
    const u = new URL(raw);
    const host = u.hostname === pin.host && !u.port && !u.username && !u.password;
    return u.protocol === "https:" && host && u.pathname.startsWith(`/${folder}/${playerId}/`) && !u.pathname.includes("..");
  } catch {
    return false;
  }
}

const VERCEL_BLOB_HOST = /\.blob\.vercel-storage\.com$/;

/**
 * A refused Gallery photo whose file is on a Vercel Blob host that isn't
 * ownStoreHost(). Either someone used another store, or our derived host is
 * wrong; if it is wrong, every Gallery photo is refused and its files are
 * left behind, so it must show in the logs at once. One line, the two hosts
 * only: no path, no person, no token.
 */
function warnIfOtherBlobHost(urls: string[]): void {
  const ours = ownStoreHost();
  for (const raw of urls) {
    let host: string;
    try {
      host = new URL(raw).hostname;
    } catch {
      continue;
    }
    if (VERCEL_BLOB_HOST.test(host) && host !== ours) {
      console.warn(`[photos] Gallery photo refused: file host ${host} is not our store's host ${ours ?? "none (no photo store connected)"}`);
      return;
    }
  }
}

/** How bad a verdict is. The check answers approved, needs_review or rejected; anything else counts as "hold for an admin". */
const severity = (status: ModerationResult["status"]): number => (status === "approved" ? 0 : status === "rejected" ? 2 : 1);

/**
 * The image check on every file of one photo: the display copy, the
 * thumbnail (shown in the public grid and to admins) and the original (the
 * download). Each file is checked on its own, because the caller names all
 * three and they need not be the same picture: checking only the display
 * copy let a harmless one carry a different thumbnail or original. The worst
 * verdict wins: one rejected file rejects the photo, and a file that can't
 * be checked holds it for an admin. A URL named twice is checked once.
 */
export async function moderateEveryFile(urls: string[], moderate: (url: string) => Promise<ModerationResult> = moderateImage): Promise<ModerationResult> {
  let worst: ModerationResult | null = null;
  for (const url of [...new Set(urls)]) {
    const result = await moderate(url);
    if (!worst || severity(result.status) > severity(worst.status)) worst = result;
    // Nothing can be worse, and with no check set up every file answers the same: stop here.
    if (result.status === "rejected" || result.reason === "not_configured") break;
  }
  return worst ?? { status: "needs_review", safesearch: null, reason: "error", detail: "no image" };
}

const CAPTION_MAX = 140;

/**
 * A Gallery photo's caption as it is stored: cleaned, or null for none.
 * `false` when the word filter Social uses (screenText) would reject or hold
 * it: a caption shows on the public Gallery with nobody reading it first,
 * so the photo isn't taken with it and the person writes another.
 */
export function galleryCaption(raw: string | null | undefined): string | null | false {
  const cleaned = cleanText(raw ?? "", CAPTION_MAX);
  if (!cleaned.ok) return cleaned.code === "required" ? null : false;
  return screenText(cleaned.text) === "ok" ? cleaned.text : false;
}

/**
 * Registers an uploaded Gallery photo, runs the SafeSearch check and files
 * it. Only Gallery photos come through here (insertPhoto stores no other
 * purpose), so the Gallery pages are the ones to refresh; a photo for a post
 * or a listing is registered by lib/social/photos.ts and refreshes none.
 */
export async function registerPhoto(player: Who, body: z.infer<typeof photoRegisterSchema>): Promise<Answer> {
  const urls = [body.originalUrl, body.displayUrl, body.thumbUrl];
  if (!urls.every((u) => ownBlob(u, player.id))) {
    warnIfOtherBlobHost(urls);
    return { status: 400, json: { error: "invalid" } };
  }
  // The caption before anything is stored. Refused like any other bad input (`invalid`: the app and the website
  // show "couldn't upload that photo"); the files just uploaded are the person's own (checked above) and go.
  const caption = galleryCaption(body.caption);
  if (caption === false) {
    await deletePublicBlobs(urls);
    return { status: 400, json: { error: "invalid" } };
  }
  if ((await countPhotosToday(player.id)) >= PHOTOS_PER_DAY) return { status: 429, json: { error: "daily_limit" } };
  const id = await insertPhoto({
    playerId: player.id,
    originalUrl: body.originalUrl,
    displayUrl: body.displayUrl,
    thumbUrl: body.thumbUrl,
    width: body.width,
    height: body.height,
    bytes: body.bytes,
    caption,
  });
  const result = await moderateEveryFile([body.displayUrl, body.thumbUrl, body.originalUrl]);
  await setPhotoModeration(id, result.status, result.safesearch);
  const who = `${player.firstName} ${player.lastName}`.trim() || player.email;
  if (result.status === "rejected") {
    await sendAdminAlertEmail({
      subject: `Photo blocked: uploaded by ${who}`,
      heading: "A photo was blocked by the safety check",
      lines: [
        `${who} (${player.email}) uploaded a photo that Google's SafeSearch rated as inappropriate. It's hidden everywhere and was not shared.`,
        `Ratings: ${Object.entries(result.safesearch ?? {}).map(([k, v]) => `${k} ${v}`).join(", ")}`,
      ],
      cta: { label: "Review in Admin → Photos", path: "/admin/photos?tab=blocked" },
    }).catch((err) => console.error("[photos] alert failed:", err));
  } else if (result.status === "needs_review") {
    await sendAdminAlertEmail({
      subject: `Photo to review from ${who}`,
      heading: "A shared photo is waiting for review",
      lines: [result.reason === "checked" ? "SafeSearch wasn't sure about it, so it's held until an admin approves it." : "The automatic check isn't available right now, so it's held until an admin approves it."],
      cta: { label: "Review in Admin → Photos", path: "/admin/photos" },
    }).catch((err) => console.error("[photos] alert failed:", err));
  } else {
    revalidatePath("/");
    revalidatePath("/gallery");
    await emitToPlayers([player.email], "photo.approved", () => ({ photoId: id, url: body.displayUrl }));
  }
  revalidatePath("/profile/player");
  return { status: 200, json: { ok: true, id, status: result.status } };
}

/** A player deletes their own Gallery photo: it leaves the Gallery and the files go. False when it isn't theirs, or isn't a Gallery photo. */
export async function deleteOwnPhoto(playerId: number, id: number): Promise<boolean> {
  const photo = Number.isInteger(id) ? await deletePlayerPhoto(playerId, id) : null;
  if (!photo) return false;
  await deletePublicBlobs([photo.originalUrl, photo.displayUrl, photo.thumbUrl]);
  revalidatePath("/");
  revalidatePath("/gallery");
  return true;
}
