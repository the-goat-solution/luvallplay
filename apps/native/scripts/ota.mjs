// Over-the-air updates of the players' app (docs/OTA-UPDATES.md): what a published bundle is called, where it
// lives, and what the store app looks for. Shared by the web build (which bakes the manifest's address into the
// app), the publisher (ota-publish.mjs) and the tests.
//
// The bundles are public files in a Vercel Blob store (the same kind of store the club photos use): the web
// part of the app is public anyway (the same files are served at the website). Nothing about a phone is sent
// to fetch them: the app asks for one small JSON file and downloads one zip.
//
//   <base>/ota/<variant>/<platform>/latest.json   what the app is told to run now
//   <base>/ota/<variant>/<platform>/<version>.zip   the bundle: the built app, index.html at the top
//
// variant: production | preview (never mixed: the preview app is built for the test clubs only).
// platform: ios | android (the push flag differs, so each has its own build).

const BASE = /^https:\/\/[a-z0-9]+\.public\.blob\.vercel-storage\.com$/;

/** The store's public address (https://<id>.public.blob.vercel-storage.com), or "" when over-the-air updates are off. */
export function otaBase(value) {
  const v = (value ?? "").trim().replace(/\/+$/, "");
  if (!v) return "";
  if (!BASE.test(v)) throw new Error("OTA_BASE_URL must be the public Blob store's address: https://<store id>.public.blob.vercel-storage.com (no path).");
  return v;
}

/** The store's public address from a read-write token (vercel_blob_rw_<store id>_…). */
export function baseFromToken(token) {
  const m = /^vercel_blob_rw_([A-Za-z0-9]+)_/.exec((token ?? "").trim());
  return m ? `https://${m[1].toLowerCase()}.public.blob.vercel-storage.com` : "";
}

export function folder(variant, platform) {
  if (variant !== "production" && variant !== "preview") throw new Error(`variant must be production or preview, not "${variant}".`);
  if (platform !== "ios" && platform !== "android") throw new Error(`platform must be ios or android, not "${platform}".`);
  return `ota/${variant}/${platform}`;
}

/** Where the app looks, baked into its build ("" = this build never looks). */
export function manifestUrl(base, variant, platform) {
  return base ? `${base}/${folder(variant, platform)}/latest.json` : "";
}

/** "2.1.0" → "2.1": the store app and the bundle must agree on this. A change to the native shell (a plugin, a permission, Swift or Kotlin code) bumps it, so older store apps stop taking bundles that need the new shell. */
export function shellSeries(version) {
  const m = /^(\d+)\.(\d+)\.\d+/.exec(version ?? "");
  if (!m) throw new Error(`"${version}" is not a version like 2.1.0.`);
  return `${m[1]}.${m[2]}`;
}

/** The bundle's own name: the shell's version, then the run that built it ("2.1.0-ota.14"). Never repeats, so a bundle is never overwritten. */
export function bundleVersion(shellVersion, run) {
  if (!/^\d+$/.test(String(run ?? ""))) throw new Error("The run number is missing (GITHUB_RUN_NUMBER).");
  shellSeries(shellVersion);
  return `${shellVersion}-ota.${run}`;
}

/** What latest.json says. The app checks every field before it downloads anything. */
export function manifestOf({ base, variant, platform, shellVersion, run, checksum, builtAt }) {
  if (!/^[0-9a-f]{64}$/.test(checksum ?? "")) throw new Error("The checksum must be the zip's SHA-256 (64 hex characters).");
  const version = bundleVersion(shellVersion, run);
  return { version, url: `${base}/${folder(variant, platform)}/${version}.zip`, checksum, shell: shellSeries(shellVersion), builtAt: builtAt ?? new Date().toISOString() };
}
