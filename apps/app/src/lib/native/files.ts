// Handing the person a file (their data export). In a browser that is a
// download. The store app's web view can't download, so there the file is
// written to the app's own cache and offered through the phone's share
// sheet: save to Files or Drive, send by email, and so on.
import { plugin } from "./platform.ts";

type FilesystemPlugin = { writeFile(options: { path: string; data: string; directory: "CACHE"; encoding?: "utf8" }): Promise<{ uri: string }> };
type SharePlugin = { share(options: { title?: string; files: string[] }): Promise<unknown> };
export type FilePlugins = { filesystem: FilesystemPlugin; share: SharePlugin };

function plugins(): FilePlugins | undefined {
  const filesystem = plugin<FilesystemPlugin>("Filesystem");
  const share = plugin<SharePlugin>("Share");
  return filesystem && share ? { filesystem, share } : undefined;
}

/** A plain file name: nothing that could walk out of the cache folder. */
export function safeFileName(name: string): string {
  const clean = name.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[.-]+/, "");
  return clean || "file";
}

/** The person closed the share sheet without choosing: not a failure. */
export function isShareCancel(err: unknown): boolean {
  return /cancel/i.test(String((err as { message?: unknown })?.message ?? err));
}

function download(name: string, text: string, mime: string): void {
  const a = document.createElement("a");
  a.href = `data:${mime};charset=utf-8,${encodeURIComponent(text)}`;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
}

/**
 * Gives the person `text` as a file called `name`: the share sheet in the
 * store app, a download in a browser.
 */
export async function saveFile(name: string, text: string, mime: string, native: FilePlugins | undefined = plugins(), fallback: (name: string, text: string, mime: string) => void = download): Promise<void> {
  const file = safeFileName(name);
  if (!native) return fallback(file, text, mime);
  const { uri } = await native.filesystem.writeFile({ path: file, data: text, directory: "CACHE", encoding: "utf8" });
  try {
    await native.share.share({ title: file, files: [uri] });
  } catch (err) {
    if (!isShareCancel(err)) throw err;
  }
}

function base64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

type WebShare = { canShare?: (data: { files: File[] }) => boolean; share?: (data: { files: File[]; title?: string }) => Promise<void> };

/**
 * Offers a picture through the phone's share sheet (Instagram, Messages, Save Image…): in the store app the file is
 * written to the app's cache first; in a browser the Web Share API when it can share files, else a download.
 */
export async function shareImage(name: string, blob: Blob, native: FilePlugins | undefined = plugins(), web: WebShare = globalThis.navigator as WebShare): Promise<void> {
  const file = safeFileName(name);
  try {
    if (native) {
      const { uri } = await native.filesystem.writeFile({ path: file, data: await base64(blob), directory: "CACHE" });
      await native.share.share({ title: file, files: [uri] });
      return;
    }
    const asFile = new File([blob], file, { type: blob.type });
    if (web?.share && web.canShare?.({ files: [asFile] })) {
      await web.share({ files: [asFile], title: file });
      return;
    }
  } catch (err) {
    if (isShareCancel(err) || (err as { name?: string })?.name === "AbortError") return;
    throw err;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = file;
  document.body.append(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Whether "Share image…" reaches a share sheet here (the store app, or a browser that can share files); if not, it is a download. */
export function canShareImage(native: FilePlugins | undefined = plugins(), web: WebShare = globalThis.navigator as WebShare): boolean {
  if (native) return true;
  try {
    return !!web?.share && !!web.canShare?.({ files: [new File([""], "x.jpg", { type: "image/jpeg" })] });
  } catch {
    return false;
  }
}
