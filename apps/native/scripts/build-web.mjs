// Builds the players' app (apps/app) into apps/native/www for the shell.
//
// The store app talks to the public API host, never to "this page's own
// origin" (inside the shell that is https://localhost), so the host is
// required: NATIVE_API_BASE, e.g. https://www.threewolvesbadminton.org today,
// https://api.luvallplay.com once that is the home host.
//
//   NATIVE_API_BASE=https://… pnpm --filter native web && pnpm --filter native sync
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { variantOf } from "./variant.mjs";
import { platformOf, PUSH_FILES } from "./push-file.mjs";
import { appDsn } from "./sentry-dsn.mjs";
import { otaBase, manifestUrl } from "./ota.mjs";

const apiBase = (process.env.NATIVE_API_BASE ?? "").replace(/\/+$/, "");
if (!/^https:\/\/[^\s/]+$/.test(apiBase)) {
  console.error("Set NATIVE_API_BASE to the public API host (https://…, no path): the store app can't use its own origin.");
  process.exit(1);
}
// A test build (ios-release.yml with server "test"): more API hosts the app may
// call (the second club's host), and a TEST ribbon on every screen.
const apiHosts = (process.env.NATIVE_API_HOSTS ?? "").split(/[\s,]+/).map((h) => h.replace(/\/+$/, "")).filter(Boolean);
for (const host of apiHosts) {
  if (!/^https:\/\/[^\s/]+$/.test(host)) {
    console.error(`NATIVE_API_HOSTS: ${host} is not an https host (no path).`);
    process.exit(1);
  }
}
const testBuild = process.env.NATIVE_TEST_BUILD === "1";
// The preview app (com.luvallplay.app.preview) only ever talks to the test clubs: building it for any other
// server stops here, so a preview install can never touch live data.
let identity;
try {
  identity = variantOf();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
if (identity.variant === "preview" && !testBuild) {
  console.error("The preview app is built for the test clubs only: set NATIVE_TEST_BUILD=1 with the test API host (the release workflows do this for variant \"preview\").");
  process.exit(1);
}
if (identity.variant === "production" && testBuild) {
  console.error("A test-server build must be the preview app (NATIVE_VARIANT=preview): the store app's identity can't talk to the test clubs, or a test build would replace it on a phone.");
  process.exit(1);
}
if (testBuild) console.log(`Test build: API ${apiBase}${apiHosts.length ? ` and ${apiHosts.join(", ")}` : ""}, with the TEST ribbon.`);
// A one-off test-crash build (the workflows' test_crash option, NATIVE_TEST_CRASH=1): the app gets "Send a test
// crash" in Settings → About. Always passed explicitly (empty otherwise), so nothing in the environment or a .env
// file can turn it on by accident; `release:check --built-web` checks the result (scripts/test-crash.mjs).
const testCrash = process.env.NATIVE_TEST_CRASH === "1";
if (testCrash) console.log("TEST-CRASH BUILD: Settings → About has \"Send a test crash\". Never submit this build.");
// Crash reports (SENTRY_DSN_APP, a repository variable): no DSN, no Sentry in the app.
let sentryDsn = "";
try {
  sentryDsn = appDsn(process.env);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
console.log(sentryDsn ? "Crash reports: on (SENTRY_DSN_APP set)." : "Crash reports: off (no SENTRY_DSN_APP).");
const appDir = path.resolve(import.meta.dirname, "..", "..", "app");
const out = path.resolve(import.meta.dirname, "..", "www");
// Push notifications are in the build only when the Firebase project's file for
// the platform being built is there (NATIVE_PLATFORM=ios|android, default
// android; neither file is in the repository): without it, asking the phone for
// a device address would stop the app (Android) or hand the server a token
// Firebase rejects (iOS).
const target = platformOf(process.env.NATIVE_PLATFORM);
if (target.error) {
  console.error(target.error);
  process.exit(1);
}
const pushFile = PUSH_FILES[target.platform];
const push = existsSync(pushFile);
console.log(push ? `Push notifications: on (${path.basename(pushFile)} found for ${target.platform}).` : `Push notifications: off (no ${path.relative(path.resolve(import.meta.dirname, ".."), pushFile)}).`);
// Over-the-air updates: the address the app looks at for a newer bundle of itself (the repository variable
// OTA_BASE_URL, a public Blob store's address; docs/OTA-UPDATES.md). Not set, no looking: the app is what the
// store shipped.
let ota = "";
try {
  ota = manifestUrl(otaBase(process.env.NATIVE_OTA_BASE), identity.variant, target.platform);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
console.log(ota ? `Updates over the air: on (${ota}).` : "Updates over the air: off (no OTA_BASE_URL).");
// `npx vite build` skips the app's npm "prebuild" hook, which copies the tracker's WebAssembly runtime into
// public/mediapipe. Without it the bundled app has no /mediapipe files and Wolf Vision says "The AI model could not load".
const mediapipe = spawnSync("node", [path.resolve(import.meta.dirname, "..", "..", "..", "packages", "vision", "scripts", "copy-mediapipe.mjs"), "public"], { cwd: appDir, stdio: "inherit" });
if (mediapipe.status !== 0) process.exit(mediapipe.status ?? 1);
const build = spawnSync("npx", ["vite", "build", "--outDir", out, "--emptyOutDir"], {
  cwd: appDir,
  stdio: "inherit",
  env: { ...process.env, VITE_API_BASE: apiBase, VITE_API_HOSTS: apiHosts.join(","), VITE_TEST_BUILD: testBuild ? "1" : "", VITE_TEST_CRASH: testCrash ? "1" : "", VITE_NAV_V2: "1", VITE_PUSH: push ? "1" : "", VITE_SENTRY_DSN: sentryDsn, VITE_OTA_MANIFEST: ota },
});
process.exit(build.status ?? 1);
