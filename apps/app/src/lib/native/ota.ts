// Updates of the app over the air, in the store app only (docs/OTA-UPDATES.md). The shell carries the updater
// plugin in manual mode, so the plugin itself never goes looking: this does, at our own storage, and only for
// the web part of the app (what is in apps/app). A native change always goes through the store.
//
//   1. notifyAppReady, as soon as the app has drawn its first screen. A bundle that never says so within ten
//      seconds of starting is dropped by the plugin, and the app goes back to the bundle before it.
//   2. Once in a while (at start, and when the app comes back to the front after half an hour) the one small file
//      at VITE_OTA_MANIFEST is read. If it names a bundle this phone isn't running, made for this shell's
//      version (major.minor), the bundle is downloaded (the plugin checks its SHA-256) and set to start the next
//      time the app is opened: never under the person's hands.
//
// Every failure stays silent: no connection, a malformed file, a refused download: the app goes on as it is.
import { plugin } from "./platform.ts";

export type OtaManifest = { version: string; url: string; checksum: string; shell: string };
type Bundle = { id: string; version: string; status?: string };
export type UpdaterPlugin = {
  notifyAppReady(): Promise<unknown>;
  current(): Promise<{ bundle: Bundle; native: string }>;
  list(): Promise<{ bundles: Bundle[] }>;
  download(o: { url: string; version: string; checksum: string }): Promise<Bundle>;
  next(o: { id: string }): Promise<unknown>;
};

const SHELL = /^\d+\.\d+$/;
const VERSION = /^[0-9A-Za-z][0-9A-Za-z.+-]{0,63}$/;

/** The manifest, if every field is what it should be and the zip is on the same host as the manifest; otherwise null. */
export function readManifest(json: unknown, manifestUrl: string): OtaManifest | null {
  if (!json || typeof json !== "object") return null;
  const m = json as Record<string, unknown>;
  const { version, url, checksum, shell } = m;
  if (typeof version !== "string" || !VERSION.test(version) || version === "builtin") return null;
  if (typeof checksum !== "string" || !/^[0-9a-f]{64}$/.test(checksum)) return null;
  if (typeof shell !== "string" || !SHELL.test(shell)) return null;
  if (typeof url !== "string") return null;
  try {
    const zip = new URL(url);
    const home = new URL(manifestUrl);
    if (zip.protocol !== "https:" || zip.host !== home.host) return null;
  } catch {
    return null;
  }
  return { version, url, checksum, shell };
}

/** "2.1.0" → "2.1": the series a bundle is made for. */
export function seriesOf(nativeVersion: string): string {
  const m = /^(\d+)\.(\d+)/.exec(nativeVersion);
  return m ? `${m[1]}.${m[2]}` : "";
}

export type OtaResult = "off" | "same" | "other-shell" | "bad-manifest" | "failed-before" | "set" | "error";

/** One look at the manifest; downloads and queues a newer bundle when there is one. Never throws. */
export async function checkForUpdate(opts: { manifestUrl: string; updater: UpdaterPlugin | undefined; fetcher?: typeof fetch; timeoutMs?: number }): Promise<OtaResult> {
  const { manifestUrl, updater } = opts;
  if (!manifestUrl || !updater) return "off";
  try {
    const fetcher = opts.fetcher ?? fetch;
    const answer = await fetcher(manifestUrl, { cache: "no-store", credentials: "omit", signal: AbortSignal.timeout(opts.timeoutMs ?? 8000) });
    if (!answer.ok) return "error";
    const manifest = readManifest(await answer.json(), manifestUrl);
    if (!manifest) return "bad-manifest";
    const now = await updater.current();
    if (seriesOf(now.native) !== manifest.shell) return "other-shell";
    if (now.bundle.version === manifest.version) return "same";
    const known = (await updater.list()).bundles.find((b) => b.version === manifest.version);
    // A bundle this phone already dropped (it never said it was ready) isn't tried again: the next one is.
    if (known?.status === "error") return "failed-before";
    const bundle = known && (known.status === "pending" || known.status === "success") ? known : await updater.download({ url: manifest.url, version: manifest.version, checksum: manifest.checksum });
    await updater.next({ id: bundle.id });
    return "set";
  } catch {
    return "error";
  }
}

const EVERY = 30 * 60 * 1000;

/** Starts the updating: say the app is ready, look now, and look again when the app comes back after half an hour. */
export function startOta(opts: { manifestUrl?: string; updater?: UpdaterPlugin; now?: () => number; doc?: Pick<Document, "addEventListener" | "visibilityState">; later?: (run: () => void) => void } = {}): void {
  const updater = opts.updater ?? plugin<UpdaterPlugin>("CapacitorUpdater");
  if (!updater) return;
  // A moment after the first screen, so a bundle that draws and then falls over straight away is still dropped.
  (opts.later ?? ((run) => void setTimeout(run, 1500)))(() => void Promise.resolve(updater.notifyAppReady()).catch(() => {}));
  const manifestUrl = opts.manifestUrl ?? import.meta.env?.VITE_OTA_MANIFEST ?? "";
  if (!manifestUrl) return;
  const now = opts.now ?? Date.now;
  let last = now();
  void checkForUpdate({ manifestUrl, updater });
  const doc = opts.doc ?? document;
  doc.addEventListener("visibilitychange", () => {
    if (doc.visibilityState !== "visible" || now() - last < EVERY) return;
    last = now();
    void checkForUpdate({ manifestUrl, updater });
  });
}
