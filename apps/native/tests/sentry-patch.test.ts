// @sentry/capacitor 4.6.0 is patched (patches/@sentry__capacitor@4.6.0.patch)
// so the store apps keep their promise: crash reports are not linked to the
// person and nothing records usage.
//
// - The plugin's JS dropped `enableAutoSessionTracking` on its way to the
//   native SDKs, so native sessions (usage pings) stayed on. Forwarded now.
// - The native crash, ANR and watchdog reports carry the crash library's own
//   per-install `user.id` and `contexts.app.device_app_hash`, and the JS
//   scrubber never sees them. The plugin's native beforeSend (Swift and Java)
//   now removes both.
// The tests pin the patch file, the pnpm setting that applies it, and the
// installed result, so an upgrade that loses the patch fails here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");
const ROOT = "../../../";
const PLUGIN = `${ROOT}node_modules/@sentry/capacitor/`;

test("the patch is registered with pnpm for the exact version in use", () => {
  const rootPkg = JSON.parse(read(`${ROOT}package.json`)) as { pnpm?: { patchedDependencies?: Record<string, string> } };
  const patched = rootPkg.pnpm?.patchedDependencies ?? {};
  assert.deepEqual(Object.keys(patched), ["@sentry/capacitor@4.6.0"]);
  const file = patched["@sentry/capacitor@4.6.0"];
  assert.ok(existsSync(new URL(ROOT + file, import.meta.url)), `${file} exists`);
  const pkg = JSON.parse(read("../package.json")) as { dependencies: Record<string, string> };
  assert.equal(pkg.dependencies["@sentry/capacitor"], "4.6.0");
});

test("the patch forwards session tracking to the native SDKs (both JS builds)", () => {
  for (const f of ["dist/esm/nativeOptions.js", "dist/build/nativeOptions.js"]) {
    assert.match(read(PLUGIN + f), /enableAutoSessionTracking:\s*options\.enableAutoSessionTracking/, f);
  }
});

test("the patched native code strips the user and the device_app_hash from every native event", () => {
  const swift = read(`${PLUGIN}ios/Sources/SentryCapacitorPlugin/SentryCapacitorPlugin.swift`);
  assert.match(swift, /event\.user = nil/);
  assert.match(swift, /device_app_hash/);
  const java = read(`${PLUGIN}android/src/main/java/io/sentry/capacitor/SentryCapacitor.java`);
  assert.match(java, /event\.setUser\(null\)/);
  assert.match(java, /setDeviceAppHash\(null\)/);
  // Android's SDK also writes the install id into contexts.device.id.
  assert.match(java, /getContexts\(\)\.getDevice\(\) != null[\s\S]{0,80}getContexts\(\)\.getDevice\(\)\.setId\(null\)/);
});

test("the patch file is clean: only the four files we change", () => {
  const patch = read(`${ROOT}patches/@sentry__capacitor@4.6.0.patch`);
  const files = [...patch.matchAll(/^diff --git a\/(\S+)/gm)].map((m) => m[1]).sort();
  assert.deepEqual(files, ["android/src/main/java/io/sentry/capacitor/SentryCapacitor.java", "dist/build/nativeOptions.js", "dist/esm/nativeOptions.js", "ios/Sources/SentryCapacitorPlugin/SentryCapacitorPlugin.swift"]);
});

test("Android: session tracking is off in the manifest too, as a backstop", () => {
  const manifest = read("../android/app/src/main/AndroidManifest.xml");
  assert.match(manifest, /<meta-data\s+android:name="io\.sentry\.auto-session-tracking\.enable"\s+android:value="false"\s*\/>/);
});

test("the store sheets make only the claim the code and the Sentry project settings can keep", () => {
  const claim = "not linked to the person: the app sends no user details, and identifiers added by the crash library are removed before storage";
  for (const f of ["app-privacy-apple.md", "data-safety.md", "data-map.json"]) {
    const text = read(`${ROOT}docs/store/${f}`);
    assert.ok(text.includes(claim), f);
    assert.doesNotMatch(text, /No user, no IP,|with no account id/, `${f}: an unconditional claim`);
  }
  const map = read(`${ROOT}docs/store/data-map.json`);
  assert.match(map, /Prevent Storing of IP Addresses/);
  assert.match(map, /device_app_hash/);
  assert.match(map, /contexts\.device\.id/);
  assert.match(read(`${ROOT}docs/store/app-privacy-apple.md`), /contexts\.device\.id/);
  assert.doesNotMatch(map, /removes them on the phone as well/);
});

test("the app asks for no native sessions", () => {
  assert.match(read("../../app/src/lib/crash/sentry.ts"), /enableAutoSessionTracking:\s*false|\.\.\.base/);
  assert.match(read("../../../packages/core/src/crash-config.ts"), /enableAutoSessionTracking:\s*false/);
});
