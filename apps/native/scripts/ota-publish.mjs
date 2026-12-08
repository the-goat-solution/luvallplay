// Publishes the built players' app (apps/native/www, from `pnpm --filter native web`) as an over-the-air
// update (docs/OTA-UPDATES.md): zips it, uploads the zip, then points latest.json at it. Run by the "OTA
// publish" workflow; `--dry` zips and prints what would be uploaded, and uploads nothing.
//
//   NATIVE_VARIANT=production|preview NATIVE_PLATFORM=ios|android GITHUB_RUN_NUMBER=… OTA_BLOB_TOKEN=… node scripts/ota-publish.mjs
//
// The zip goes up first and latest.json last, so no phone is ever pointed at a file that isn't there yet. The
// zip's name carries the run number: a bundle is never overwritten, and putting an older one back is another run
// of the workflow on the older commit.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { put } from "@vercel/blob";
import { variantOf } from "./variant.mjs";
import { platformOf } from "./push-file.mjs";
import { baseFromToken, folder, manifestOf, otaBase } from "./ota.mjs";

const dry = process.argv.includes("--dry");
const fail = (message) => {
  console.error(message);
  process.exit(1);
};

const { variant } = variantOf();
const target = platformOf(process.env.NATIVE_PLATFORM);
if (target.error) fail(target.error);
const www = path.resolve(import.meta.dirname, "..", "www");
if (!existsSync(path.join(www, "index.html"))) fail("apps/native/www/index.html is missing: build the app first (pnpm --filter native web).");
const shellVersion = JSON.parse(readFileSync(path.resolve(import.meta.dirname, "..", "package.json"), "utf8")).version;

const token = (process.env.OTA_BLOB_TOKEN ?? "").trim();
if (!token && !dry) fail("OTA_BLOB_TOKEN (a read-write token of the public Blob store) is not set: see docs/OTA-UPDATES.md.");
// The store the token belongs to must be the one the store apps look at (the repository variable OTA_BASE_URL):
// a bundle uploaded anywhere else would never be found.
let base;
try {
  base = otaBase(process.env.NATIVE_OTA_BASE);
} catch (error) {
  fail(error.message);
}
const tokenBase = baseFromToken(token);
if (!base) fail("Set the repository variable OTA_BASE_URL (the public Blob store's address) first: the store apps look there.");
if (tokenBase && tokenBase !== base) fail(`OTA_BLOB_TOKEN belongs to ${tokenBase}, but OTA_BASE_URL is ${base}: they must be the same store.`);

const zip = path.join(mkdtempSync(path.join(tmpdir(), "ota-")), "bundle.zip");
const made = spawnSync("zip", ["-qr", "-X", zip, "."], { cwd: www, stdio: "inherit" });
if (made.status !== 0) fail("zip failed (is the zip tool installed?).");
const bytes = readFileSync(zip);
const checksum = createHash("sha256").update(bytes).digest("hex");
const manifest = manifestOf({ base, variant, platform: target.platform, shellVersion, run: process.env.GITHUB_RUN_NUMBER ?? (dry ? "0" : ""), checksum });
console.log(`Bundle ${manifest.version} for ${variant}/${target.platform}: ${(bytes.length / 1024 / 1024).toFixed(2)} MB, sha256 ${checksum}.`);
if (dry) {
  console.log(`Dry run: nothing uploaded. latest.json would say:\n${JSON.stringify(manifest, null, 2)}`);
  process.exit(0);
}

const dir = folder(variant, target.platform);
const stored = await put(`${dir}/${manifest.version}.zip`, bytes, { access: "public", token, addRandomSuffix: false, allowOverwrite: false, contentType: "application/zip", cacheControlMaxAge: 31536000 });
if (stored.url !== manifest.url) fail(`The zip is at ${stored.url}, not ${manifest.url}: the store's address is not what OTA_BASE_URL says.`);
// A minute, the shortest the store's cache allows: a new bundle reaches phones within a minute of this run ending.
await put(`${dir}/latest.json`, JSON.stringify(manifest), { access: "public", token, addRandomSuffix: false, allowOverwrite: true, contentType: "application/json", cacheControlMaxAge: 60 });
console.log(`Published: ${base}/${dir}/latest.json now points at ${manifest.version}.`);
