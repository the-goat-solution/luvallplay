// Updates over the air, the build side (scripts/ota.mjs, build-web.mjs, ota-publish.mjs, the plugin's settings).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
// @ts-expect-error plain scripts, no types
import { baseFromToken, bundleVersion, folder, manifestOf, manifestUrl, otaBase, shellSeries } from "../scripts/ota.mjs";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const BASE = "https://abc123.public.blob.vercel-storage.com";

test("the store's address is only ever a public Blob store, and may be absent (updates off)", () => {
  assert.equal(otaBase(""), "");
  assert.equal(otaBase(undefined), "");
  assert.equal(otaBase(`${BASE}/`), BASE);
  for (const bad of ["http://abc123.public.blob.vercel-storage.com", "https://example.com", `${BASE}/ota`, "https://abc.private.blob.vercel-storage.com"]) assert.throws(() => otaBase(bad), /OTA_BASE_URL/);
});

test("the address comes out of a read-write token", () => {
  assert.equal(baseFromToken("vercel_blob_rw_ABC123_xyzSECRET"), BASE);
  assert.equal(baseFromToken("nonsense"), "");
  assert.equal(baseFromToken(undefined), "");
});

test("each variant and platform has its own folder, and the preview app never reads the store app's", () => {
  assert.equal(folder("production", "ios"), "ota/production/ios");
  assert.equal(folder("preview", "ios"), "ota/preview/ios");
  assert.notEqual(manifestUrl(BASE, "preview", "ios"), manifestUrl(BASE, "production", "ios"));
  assert.equal(manifestUrl("", "production", "ios"), "");
  assert.throws(() => folder("test", "ios"));
  assert.throws(() => folder("production", "web"));
});

test("a bundle is named for the shell's version and the run, and says which series of shell it is for", () => {
  assert.equal(shellSeries("2.1.0"), "2.1");
  assert.equal(shellSeries("2.10.3"), "2.10");
  assert.equal(bundleVersion("2.1.0", 14), "2.1.0-ota.14");
  assert.throws(() => bundleVersion("2.1.0", ""));
  assert.throws(() => shellSeries("2"));
  const m = manifestOf({ base: BASE, variant: "production", platform: "ios", shellVersion: "2.1.0", run: "14", checksum: "b".repeat(64), builtAt: "2026-12-05T00:00:00Z" });
  assert.deepEqual(m, { version: "2.1.0-ota.14", url: `${BASE}/ota/production/ios/2.1.0-ota.14.zip`, checksum: "b".repeat(64), shell: "2.1", builtAt: "2026-12-05T00:00:00Z" });
  assert.throws(() => manifestOf({ base: BASE, variant: "production", platform: "ios", shellVersion: "2.1.0", run: "1", checksum: "nope" }));
});

test("the plugin is in both shells, in manual mode, and never calls its makers' servers", () => {
  const config = read("capacitor.config.ts");
  assert.match(config, /autoUpdate: false/);
  for (const key of ["updateUrl", "statsUrl", "channelUrl"]) assert.match(config, new RegExp(`${key}: ""`), key);
  assert.match(config, /allowModifyUrl: false/);
  assert.match(config, /appReadyTimeout: 10000/);
  assert.match(config, /resetWhenUpdate: true/);
  assert.match(read("ios/App/CapApp-SPM/Package.swift"), /CapgoCapacitorUpdater/);
  assert.match(read("android/capacitor.settings.gradle"), /capgo-capacitor-updater/);
});

test("the web build bakes the manifest's address into the app, only from the repository variable", () => {
  const build = read("scripts/build-web.mjs");
  assert.match(build, /VITE_OTA_MANIFEST: ota/);
  assert.match(build, /process\.env\.NATIVE_OTA_BASE/);
});

test("both release workflows hand the build the variable; publishing is a workflow of its own, on the right commit", () => {
  for (const f of ["ios-release.yml", "android-release.yml"]) assert.match(read(`../../.github/workflows/${f}`), /NATIVE_OTA_BASE: \$\{\{ vars\.OTA_BASE_URL \}\}/, f);
  const publish = read("../../.github/workflows/ota-publish.yml");
  assert.match(publish, /workflow_dispatch/);
  assert.match(publish, /OTA_BLOB_TOKEN: \$\{\{ secrets\.OTA_BLOB_TOKEN \}\}/);
  assert.match(publish, /refs\/heads\/main/);
});
