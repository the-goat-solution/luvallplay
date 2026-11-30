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
if (testBuild) console.log(`Test build: API ${apiBase}${apiHosts.length ? ` and ${apiHosts.join(", ")}` : ""}, with the TEST ribbon.`);
const appDir = path.resolve(import.meta.dirname, "..", "..", "app");
const out = path.resolve(import.meta.dirname, "..", "www");
// Push notifications are in the build only when the Firebase project's file is
// there (android/app/google-services.json, not in the repository): without
// it, asking Android for a device address would stop the app.
const push = existsSync(path.resolve(import.meta.dirname, "..", "android", "app", "google-services.json"));
console.log(push ? "Push notifications: on (google-services.json found)." : "Push notifications: off (no android/app/google-services.json).");
const build = spawnSync("npx", ["vite", "build", "--outDir", out, "--emptyOutDir"], {
  cwd: appDir,
  stdio: "inherit",
  env: { ...process.env, VITE_API_BASE: apiBase, VITE_API_HOSTS: apiHosts.join(","), VITE_TEST_BUILD: testBuild ? "1" : "", VITE_PUSH: push ? "1" : "" },
});
process.exit(build.status ?? 1);
