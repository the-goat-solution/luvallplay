// A new club's logo and font, uploaded from the wizard's step 2 (lane O).
//
// - The file's own first bytes decide what it is (PNG, JPEG or WebP for a
//   logo; WOFF, WOFF2, TrueType or OpenType for a font), never its name or
//   the type the browser claims. Anything else is refused.
// - Logo up to 4 MB, font up to 2 MB.
// - Stored in our public Blob store under clubs/new-<onboarding id>/, and a
//   stored address is only ever accepted back when it is in that folder of
//   that store, by its exact host (ownStoreHost(), as the photo uploads pin
//   theirs): a draft can't be made to point a club's theme somewhere else.
// - Removing a draft deletes its files (deleteClubFiles).
import { publicStorage, vercelPublicAuth, type ObjectStorage } from "../storage.ts";

/**
 * The host our public Blob store serves files from, exactly as ownStoreHost()
 * in lib/photos-service.ts builds it (kept here so this file doesn't load the
 * photo service). Null with no store connected: nothing is accepted then.
 */
export function ownStoreHost(): string | null {
  const auth = vercelPublicAuth();
  if (!auth) return null;
  const storeId = "token" in auth ? (auth.token.split("_")[3] ?? "") : auth.storeId.replace(/^store_/, "");
  return /^[A-Za-z0-9]+$/.test(storeId) ? `${storeId.toLowerCase()}.public.blob.vercel-storage.com` : null;
}

export const LOGO_MAX_BYTES = 4 * 1024 * 1024;
export const FONT_MAX_BYTES = 2 * 1024 * 1024;

type Kind = { ext: string; type: string };

/** PNG, JPEG or WebP, by its first bytes. */
export function sniffImage(b: Uint8Array): Kind | null {
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return { ext: "png", type: "image/png" };
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: "jpg", type: "image/jpeg" };
  const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (b.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return { ext: "webp", type: "image/webp" };
  return null;
}

/** WOFF2, WOFF, OpenType (CFF) or TrueType, by its first four bytes. */
export function sniffFont(b: Uint8Array): Kind | null {
  if (b.length < 4) return null;
  const tag = String.fromCharCode(b[0], b[1], b[2], b[3]);
  if (tag === "wOF2") return { ext: "woff2", type: "font/woff2" };
  if (tag === "wOFF") return { ext: "woff", type: "font/woff" };
  if (tag === "OTTO") return { ext: "otf", type: "font/otf" };
  if ((b[0] === 0x00 && b[1] === 0x01 && b[2] === 0x00 && b[3] === 0x00) || tag === "true") return { ext: "ttf", type: "font/ttf" };
  return null;
}

export class UploadError extends Error {
  readonly code: "storage_off" | "bad_type";
  constructor(code: "storage_off" | "bad_type") {
    super(code);
    this.code = code;
    this.name = "UploadError";
  }
}

const folder = (onboardingId: number) => `clubs/new-${onboardingId}`;

/** Stores a logo or font for the club being set up, after checking what it really is. Returns its address. */
export async function uploadClubFile(
  kind: "logo" | "font",
  file: { size: number; arrayBuffer: () => Promise<ArrayBuffer> },
  onboardingId: number,
  storage: ObjectStorage = publicStorage(),
): Promise<string> {
  if (!storage.configured()) throw new UploadError("storage_off");
  if (file.size === 0 || file.size > (kind === "logo" ? LOGO_MAX_BYTES : FONT_MAX_BYTES)) throw new UploadError("bad_type");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const found = kind === "logo" ? sniffImage(bytes) : sniffFont(bytes);
  if (!found) throw new UploadError("bad_type");
  const stored = await storage.put(`${folder(onboardingId)}/${kind}.${found.ext}`, Buffer.from(bytes), { contentType: found.type });
  return stored.url;
}

/** Whether an address is one of this draft's own files in our store (exact host, its folder). */
export function ownClubFile(url: string | null | undefined, onboardingId: number, host: string | null = ownStoreHost()): boolean {
  if (!url || !host) return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.host === host && u.pathname.startsWith(`/${folder(onboardingId)}/`) && !u.search && !u.hash && !u.username;
  } catch {
    return false;
  }
}

/** Deletes a draft's logo and font (only files of this draft in our store). Never throws. */
export async function deleteClubFiles(urls: (string | null | undefined)[], onboardingId: number, storage: ObjectStorage = publicStorage(), host: string | null = ownStoreHost()): Promise<void> {
  const ours = urls.filter((u): u is string => ownClubFile(u, onboardingId, host));
  if (!ours.length || !storage.configured()) return;
  try {
    await storage.delete(ours);
  } catch {
    console.error(`[onboarding] the files of draft ${onboardingId} could not be deleted`);
  }
}
