// The store app's identity and safety settings: these are what Google Play
// (and later Apple) hold us to, and the id can never change once published.
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import config from "../capacitor.config.ts";

const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");

test("one identity everywhere: com.luvallplay.app, named Luvallplay", () => {
  assert.equal(config.appId, "com.luvallplay.app");
  assert.equal(config.appName, "Luvallplay");
  const gradle = read("../android/app/build.gradle");
  assert.match(gradle, /namespace = "com\.luvallplay\.app"/);
  assert.match(gradle, /applicationId preview \? "com\.luvallplay\.app\.preview" : "com\.luvallplay\.app"/);
  assert.match(read("../android/app/src/main/res/values/strings.xml"), /<string name="app_name">Luvallplay<\/string>/);
  // The same id the players' app links to in the store.
  assert.match(read("../../app/tests/e2e/app.mjs"), /play\.google\.com\/store\/apps\/details\?id=com\.luvallplay\.app/);
});

test("the app is bundled (not a remote website), https only, and release builds can't be inspected", () => {
  assert.equal(config.webDir, "www");
  assert.equal(config.server?.url, undefined, "no remote page: the app's own files are in the bundle");
  assert.equal(config.server?.androidScheme, "https");
  assert.equal(config.android?.allowMixedContent, false);
  assert.equal(config.android?.webContentsDebuggingEnabled, false);
});

test("Android: the newest target Play requires, internet, camera, microphone and location permissions only (none of that hardware required), no backups of app data, no orientation lock", () => {
  const vars = read("../android/variables.gradle");
  assert.match(vars, /targetSdkVersion = 36/);
  assert.match(vars, /compileSdkVersion = 36/);
  const manifest = read("../android/app/src/main/AndroidManifest.xml");
  assert.deepEqual([...manifest.matchAll(/<uses-permission android:name="([^"]+)"/g)].map((m) => m[1]), ["android.permission.INTERNET", "android.permission.CAMERA", "android.permission.RECORD_AUDIO", "android.permission.MODIFY_AUDIO_SETTINGS", "android.permission.ACCESS_COARSE_LOCATION", "android.permission.ACCESS_FINE_LOCATION"]);
  // The club search sorts by distance: approximate is enough, so precise is asked for only below Android 12 (where Capacitor needs both).
  assert.match(manifest, /<uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" android:maxSdkVersion="30" \/>/);
  assert.doesNotMatch(manifest, /ACCESS_BACKGROUND_LOCATION/);
  for (const f of ["location", "location.gps", "location.network"]) assert.ok(manifest.includes(`<uses-feature android:name="android.hardware.${f}" android:required="false" />`), `a device without ${f} must still be able to install`);
  assert.match(manifest, /<uses-feature android:name="android.hardware.microphone" android:required="false"\s*\/>/, "a phone without a microphone must still be able to install");
  assert.match(manifest, /<uses-feature android:name="android.hardware.camera" android:required="false" \/>/, "a phone without a camera must still be able to install");
  assert.deepEqual([...manifest.matchAll(/<uses-feature android:name="([^"]+)" android:required="true"/g)], []);
  assert.match(manifest, /android:allowBackup="false"/, "a restored copy on another phone couldn't read the Keystore anyway");
  assert.doesNotMatch(manifest, /screenOrientation|resizeableActivity="false"|usesCleartextTraffic="true"/);
});

// allowBackup="false" stops Google's cloud backup, but on Android 12 and later
// a phone-to-phone transfer ignores it. The rules file is what covers both
// there: every place the app keeps data is left out of each.
test("Android: app data is left out of cloud backup and of a transfer to a new phone", () => {
  const manifest = read("../android/app/src/main/AndroidManifest.xml");
  const application = manifest.match(/<application\b[^>]*>/)?.[0] ?? "";
  assert.match(application, /android:allowBackup="false"/);
  assert.match(application, /android:dataExtractionRules="@xml\/data_extraction_rules"/);
  assert.doesNotMatch(application, /android:fullBackupContent=/, "nothing that would turn the older backup back on");

  const rules = read("../android/app/src/main/res/xml/data_extraction_rules.xml").replace(/<!--[\s\S]*?-->/g, "");
  assert.match(rules, /^\s*<\?xml[^>]*\?>\s*<data-extraction-rules>[\s\S]*<\/data-extraction-rules>\s*$/);
  // Every domain Android knows (developer.android.com, "Back up user data with Auto Backup"): the app's files,
  // databases, preferences, its external files, anything else under its folder, and the device-protected copies.
  const domains = ["root", "file", "database", "sharedpref", "external", "device_root", "device_file", "device_database", "device_sharedpref"];
  const sections = [...rules.matchAll(/<(cloud-backup|device-transfer)\b[^>]*>([\s\S]*?)<\/\1>/g)];
  assert.deepEqual(sections.map((m) => m[1]).sort(), ["cloud-backup", "device-transfer"], "one section for each, and no other");
  for (const [, section, body] of sections) {
    assert.doesNotMatch(body, /<include\b/, `${section}: nothing is put back in`);
    const excluded = [...body.matchAll(/<exclude\s+domain="([^"]+)"\s+path="([^"]+)"\s*\/>/g)];
    assert.equal(excluded.length, [...body.matchAll(/<exclude\b/g)].length, `${section}: every exclude is domain then path`);
    assert.deepEqual(excluded.map((m) => m[1]).sort(), [...domains].sort(), `${section}: every domain, once`);
    assert.ok(excluded.every((m) => m[2] === "."), `${section}: the whole of each domain`);
    assert.equal(body.replace(/<exclude\b[^>]*\/>/g, "").trim(), "", `${section}: nothing else`);
  }
});

test("the plugins the players' app expects are in the Android project", () => {
  const settings = read("../android/capacitor.settings.gradle");
  for (const name of ["capacitor-android", "capacitor-app", "capacitor-browser", "capacitor-filesystem", "capacitor-push-notifications", "capacitor-share", "capacitor-secure-storage-plugin"]) assert.match(settings, new RegExp(`include ':${name}'`));
  // The name the app looks the secure store up by (apps/app/src/lib/native/secure-storage.ts on its branch).
  assert.match(read("../../../node_modules/capacitor-secure-storage-plugin/dist/esm/index.js"), /registerPlugin\(['"]SecureStoragePlugin['"]/);
});

test("release signing: the upload key comes from the environment only, and the release workflow never runs for a pull request", () => {
  const gradle = read("../android/app/build.gradle");
  for (const name of ["ANDROID_KEYSTORE_PATH", "ANDROID_KEYSTORE_PASSWORD", "ANDROID_KEY_ALIAS", "ANDROID_KEY_PASSWORD", "ANDROID_VERSION_CODE"]) assert.match(gradle, new RegExp(`System\\.getenv\\("${name}"\\)`));
  assert.doesNotMatch(gradle, /(storePassword|keyPassword)\s+["'][^"']/, "no password in the repository");
  assert.doesNotMatch(gradle, /signingConfig signingConfigs\.debug/, "a release is never signed with the debug key");
  const flow = read("../../../.github/workflows/android-release.yml");
  assert.doesNotMatch(flow, /pull_request/, "secrets never reach a pull request's code");
  // Only GitHub's own actions and pnpm's see the build; the Play key goes to our script, not a third-party action.
  const uses = [...flow.matchAll(/uses:\s*([^\s@]+)@/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(uses)].filter((u) => !/^(actions|pnpm)\//.test(u)), []);
  assert.match(flow, /PLAY_SERVICE_ACCOUNT_JSON: \$\{\{ secrets\.PLAY_SERVICE_ACCOUNT_JSON \}\}/);
});

const plistKey = (plist: string, key: string) => plist.match(new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`))?.[1];
const parseStrings = (file: string) => Object.fromEntries([...read(file).matchAll(/^"([^"]+)"\s*=\s*"([^"]*)";/gm)].map((m) => [m[1], m[2]]));
// NSPhotoLibraryAddUsageDescription: the share sheet's "Save Image" ends the app without it (shareImage in apps/app).
const USAGE_KEYS = ["NSCameraUsageDescription", "NSPhotoLibraryUsageDescription", "NSPhotoLibraryAddUsageDescription", "NSMicrophoneUsageDescription", "NSLocationWhenInUseUsageDescription"];

test("iOS: the microphone is explained, and the app is 64-bit only", () => {
  const plist = read("../ios/App/App/Info.plist");
  const mic = plistKey(plist, "NSMicrophoneUsageDescription");
  assert.ok(mic && mic.length > 20, "Apple rejects a build that records without saying why");
  assert.match(mic, /Nothing is recorded or sent/);
  assert.doesNotMatch(plist, /armv7/);
  assert.match(plist, /<key>UIRequiredDeviceCapabilities<\/key>\s*<array>\s*<string>arm64<\/string>/);
});

test("iOS: location is asked for only while the app is in use, and the text says it stays on the phone", () => {
  const plist = read("../ios/App/App/Info.plist");
  assert.match(plistKey(plist, "NSLocationWhenInUseUsageDescription") ?? "", /sort clubs.*stays on your phone/);
  assert.doesNotMatch(plist, /NSLocationAlways|<string>location<\/string>/);
});

test("the store build has the new navigation", () => {
  assert.match(read("../scripts/build-web.mjs"), /VITE_NAV_V2: "1",/);
});

test("iOS: English and Vietnamese permission texts have the same keys, and English matches Info.plist", () => {
  const plist = read("../ios/App/App/Info.plist");
  assert.match(plist, /<key>CFBundleLocalizations<\/key>\s*<array>\s*<string>en<\/string>\s*<string>vi<\/string>\s*<\/array>/);
  const en = parseStrings("../ios/App/App/en.lproj/InfoPlist.strings");
  const vi = parseStrings("../ios/App/App/vi.lproj/InfoPlist.strings");
  assert.deepEqual(Object.keys(en).sort(), [...USAGE_KEYS].sort());
  assert.deepEqual(Object.keys(vi).sort(), Object.keys(en).sort());
  for (const k of USAGE_KEYS) {
    assert.equal(en[k], plistKey(plist, k), `${k}: the English file says what Info.plist says`);
    assert.ok(vi[k].length > 20 && vi[k] !== en[k], `${k}: translated`);
  }
});

test("iOS: the camera text names every use of the camera", () => {
  const cam = plistKey(read("../ios/App/App/Info.plist"), "NSCameraUsageDescription") ?? "";
  assert.match(cam, /Vision/);
  assert.match(cam, /pair code/, "Team up scans a partner's code");
  assert.match(cam, /club/, "a photo taken for the club's gallery");
});

test("iOS: the Xcode project ships both InfoPlist.strings as one variant group", () => {
  const pbx = read("../ios/App/App.xcodeproj/project.pbxproj");
  assert.match(pbx, /path = en\.lproj\/InfoPlist\.strings;/);
  assert.match(pbx, /path = vi\.lproj\/InfoPlist\.strings;/);
  const group = pbx.match(/\/\* InfoPlist\.strings \*\/ = \{\s*isa = PBXVariantGroup;\s*children = \(([^)]*)\);\s*name = InfoPlist\.strings;/);
  assert.ok(group, "InfoPlist.strings is a PBXVariantGroup");
  assert.match(group[1], /\ben\b/);
  assert.match(group[1], /\bvi\b/);
  assert.match(pbx, /InfoPlist\.strings in Resources/, "and the group is in the Resources build phase");
  assert.match(pbx, /knownRegions = \(\s*en,\s*Base,\s*vi,\s*\)/);
});

test("iOS: every object id defined in the Xcode project is unique (Xcode rejects duplicates)", () => {
  const ids = [...read("../ios/App/App.xcodeproj/project.pbxproj").matchAll(/^\s*([0-9A-F]{24}) \/\*.*?\*\/ = \{/gm)].map((m) => m[1]);
  assert.ok(ids.length > 20);
  assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), []);
});

test("Android: a Vietnamese resource set and the per-app language list", () => {
  const manifest = read("../android/app/src/main/AndroidManifest.xml");
  assert.match(manifest, /android:localeConfig="@xml\/locales_config"/);
  const locales = read("../android/app/src/main/res/xml/locales_config.xml");
  assert.deepEqual([...locales.matchAll(/<locale android:name="([^"]+)"/g)].map((m) => m[1]), ["en", "vi"]);
  const names = (f: string) => [...read(f).matchAll(/<string name="([^"]+)"/g)].map((m) => m[1]);
  const vi = names("../android/app/src/main/res/values-vi/strings.xml");
  assert.ok(vi.length > 0);
  const en = names("../android/app/src/main/res/values/strings.xml");
  for (const k of vi) assert.ok(en.includes(k), `${k} also exists in the default strings`);
});

test("two identities: the store app and the preview app, which can sit side by side on a phone", async () => {
  // @ts-expect-error a plain script, no types
  const { variantOf, PRODUCTION, PREVIEW } = await import("../scripts/variant.mjs");
  assert.deepEqual(variantOf({}), PRODUCTION);
  assert.deepEqual(variantOf({ NATIVE_VARIANT: "production" }), PRODUCTION);
  assert.equal(variantOf({ NATIVE_VARIANT: "preview" }).appId, "com.luvallplay.app.preview");
  assert.equal(PREVIEW.appName, "Luvallplay Preview");
  assert.throws(() => variantOf({ NATIVE_VARIANT: "staging" }), /production" or "preview/);
  assert.notEqual(PREVIEW.appId, PRODUCTION.appId);
  // Android: the label and package come from the variant; iOS: the display name is a build setting.
  assert.match(read("../android/app/build.gradle"), /"Luvallplay Preview"/);
  assert.match(read("../android/app/src/main/AndroidManifest.xml"), /android:label="\$\{appLabel\}"/);
  assert.match(read("../ios/App/App/Info.plist"), /<string>\$\(APP_DISPLAY_NAME\)<\/string>/);
  assert.match(read("../ios/App/App.xcodeproj/project.pbxproj"), /APP_DISPLAY_NAME = Luvallplay;/);
});

test("the preview app is only ever built for the test clubs, and a test build is only ever the preview app", () => {
  const run = (env: Record<string, string>) =>
    spawnSync("node", ["scripts/build-web.mjs"], { cwd: new URL("..", import.meta.url), env: { PATH: process.env.PATH ?? "", NATIVE_API_BASE: "https://x.example", ...env }, encoding: "utf8" });
  const previewProd = run({ NATIVE_VARIANT: "preview" });
  assert.notEqual(previewProd.status, 0);
  assert.match(previewProd.stderr, /test clubs only/);
  const testProd = run({ NATIVE_TEST_BUILD: "1" });
  assert.notEqual(testProd.status, 0);
  assert.match(testProd.stderr, /must be the preview app/);
});
