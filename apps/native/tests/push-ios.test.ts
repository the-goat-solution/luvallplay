// Push notifications on iOS go through Firebase (the server sends through Firebase Cloud Messaging, which
// rejects a raw APNs token): the SDK in the project, the file CI writes, and the build that turns push on
// for the platform being built. Swift isn't compiled here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
// @ts-expect-error a plain script, no types
import { APP_ID, PLIST_PATH, readGoogleServiceInfo } from "../scripts/write-google-service-info.mjs";
// @ts-expect-error a plain script, no types
import { PUSH_FILES, platformOf } from "../scripts/push-file.mjs";

const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");

const plist = (bundle: string, extra = "") => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
\t<key>API_KEY</key>
\t<string>made-up-key</string>
\t<key>BUNDLE_ID</key>
\t<string>${bundle}</string>
\t<key>PROJECT_ID</key>
\t<string>luvallplay-test</string>
\t<key>GOOGLE_APP_ID</key>
\t<string>1:1:ios:abc</string>${extra}
</dict>
</plist>`;

test("this app's GoogleService-Info.plist is accepted, as it is or as base64", () => {
  assert.equal(APP_ID, "com.luvallplay.app");
  const plain = readGoogleServiceInfo(plist("com.luvallplay.app"));
  assert.equal(plain.ok, true);
  assert.match(plain.text, /luvallplay-test/);
  assert.equal(readGoogleServiceInfo(Buffer.from(plist("com.luvallplay.app")).toString("base64")).ok, true);
});

test("no setting is not an error (push stays off); another app's file or a wrong one is, and its contents are never echoed", () => {
  assert.deepEqual([readGoogleServiceInfo(undefined).empty, readGoogleServiceInfo("  ").empty], [true, true]);
  for (const bad of [plist("com.example.other"), "not a plist", "{}", JSON.stringify({ project_info: {} }), plist("com.luvallplay.app").replace("PROJECT_ID", "NOPE")]) {
    const r = readGoogleServiceInfo(bad);
    assert.equal(r.ok, false);
    assert.equal(r.empty, undefined);
    assert.doesNotMatch(r.problem, /made-up-key|com\.example\.other|luvallplay-test/);
  }
});

test("the file is written inside the iOS app's folder and kept out of the repository", () => {
  assert.match(PLIST_PATH.replaceAll("\\", "/"), /apps\/native\/ios\/App\/App\/GoogleService-Info\.plist$/);
  assert.match(read("../ios/.gitignore"), /^App\/App\/GoogleService-Info\.plist$/m);
});

test("each platform's build looks for its own file; the platform is ios or android, android by default", () => {
  assert.deepEqual([platformOf(undefined), platformOf(""), platformOf("iOS"), platformOf("android")], [{ platform: "android" }, { platform: "android" }, { platform: "ios" }, { platform: "android" }]);
  assert.match(platformOf("windows").error, /NATIVE_PLATFORM must be ios or android/);
  assert.match(PUSH_FILES.android, /android[\\/]app[\\/]google-services\.json$/);
  assert.equal(PUSH_FILES.ios, PLIST_PATH);
  const run = spawnSync(process.execPath, [new URL("../scripts/build-web.mjs", import.meta.url).pathname], {
    env: { ...process.env, NATIVE_API_BASE: "https://api.luvallplay.com", NATIVE_PLATFORM: "windows" },
    encoding: "utf8",
  });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /NATIVE_PLATFORM must be ios or android/);
});

test("the iOS workflow writes the file from its secret before the web build, and builds the web app for ios", () => {
  const w = read("../../../.github/workflows/ios-release.yml");
  const write = w.indexOf("pnpm --filter native google-service-info");
  assert.ok(write > 0 && write < w.indexOf("pnpm --filter native web"), "the file first");
  assert.match(w, /GOOGLE_SERVICE_INFO_PLIST: \$\{\{ inputs\.variant == 'preview' && secrets\.GOOGLE_SERVICE_INFO_PLIST_PREVIEW \|\| secrets\.GOOGLE_SERVICE_INFO_PLIST \}\}/);
  assert.match(w, /NATIVE_PLATFORM: ios/);
  assert.match(read("../../../.github/workflows/ci.yml"), /NATIVE_API_BASE: https:\/\/api\.luvallplay\.com\n\s+NATIVE_PLATFORM: ios/);
  assert.doesNotMatch(read("../../../.github/workflows/android-release.yml"), /NATIVE_PLATFORM: ios/);
});

test("Firebase Messaging is in the Xcode project as a Swift package, with the pieces Xcode writes", () => {
  const pbx = read("../ios/App/App.xcodeproj/project.pbxproj");
  assert.match(pbx, /isa = XCRemoteSwiftPackageReference;\n\s+repositoryURL = "https:\/\/github\.com\/firebase\/firebase-ios-sdk";\n\s+requirement = \{\n\s+kind = upToNextMajorVersion;\n\s+minimumVersion = 12\.0\.0;/);
  assert.match(pbx, /isa = XCSwiftPackageProductDependency;\n\s+package = A1B2C3D40000000000E1000C [^\n]*\n\s+productName = FirebaseMessaging;/);
  assert.match(pbx, /A1B2C3D40000000000E1000E \/\* FirebaseMessaging in Frameworks \*\/ = \{isa = PBXBuildFile; productRef = A1B2C3D40000000000E1000D/);
  // Referenced from the project's package list, the target's dependencies and the Frameworks phase.
  assert.match(pbx, /packageReferences = \([^)]*A1B2C3D40000000000E1000C/);
  assert.match(pbx, /packageProductDependencies = \([^)]*A1B2C3D40000000000E1000D/);
  assert.match(pbx, /isa = PBXFrameworksBuildPhase;[^}]*A1B2C3D40000000000E1000E/);
  // Every 24-hex id defined once, and every id used is defined.
  const defined = [...pbx.matchAll(/^\t\t([0-9A-F]{24}) /gm)].map((m) => m[1]);
  assert.equal(new Set(defined).size, defined.length, "ids are unique");
  for (const id of new Set(pbx.match(/\b[0-9A-F]{24}\b/g))) assert.ok(defined.includes(id), `${id} is defined`);
  assert.equal(read("../ios/App/CapApp-SPM/Package.swift").includes("firebase"), false, "Capacitor's generated package is left alone");
});

test("the plist is copied into the app by a build script that copes with its being absent", () => {
  const pbx = read("../ios/App/App.xcodeproj/project.pbxproj");
  const script = pbx.match(/shellScript = "([^\n]*)";/)?.[1] ?? "";
  assert.match(script, /if \[ -f \\"\$SRC\\" \]/, "only when the file is there");
  assert.match(script, /rm -f \\"\$DEST\\"/, "a stale copy goes");
  assert.match(pbx, /ENABLE_USER_SCRIPT_SANDBOXING = NO;/);
  // After the resources are copied (and so before signing).
  assert.match(pbx, /buildPhases = \([^)]*Resources \*\/,\n\s+A1B2C3D40000000000E1000B/);
  assert.doesNotMatch(pbx, /GoogleService-Info\.plist in Resources/, "never a resource the build would fail on when missing");
});

test("the app sets Firebase up only when the file is bundled, and hands the page the FCM token", () => {
  const swift = read("../ios/App/App/AppDelegate.swift");
  assert.match(swift, /import FirebaseMessaging/);
  assert.match(swift, /if Bundle\.main\.path\(forResource: "GoogleService-Info", ofType: "plist"\) != nil \{\n\s+FirebaseApp\.configure\(\)\n\s+firebaseReady = true/);
  assert.match(swift, /guard firebaseReady else \{[\s\S]*?\.capacitorDidRegisterForRemoteNotifications, object: deviceToken/);
  assert.match(swift, /Messaging\.messaging\(\)\.apnsToken = deviceToken/);
  assert.match(swift, /Messaging\.messaging\(\)\.token \{[\s\S]*?capacitorDidFailToRegisterForRemoteNotifications, object: error[\s\S]*?capacitorDidRegisterForRemoteNotifications, object: token/);
  assert.match(swift, /didFailToRegisterForRemoteNotificationsWithError/);
  assert.match(read("../ios/App/App/App.entitlements"), /aps-environment/);
  assert.match(read("../../../.github/workflows/ios-release.yml"), /grep -q "aps-environment"/);
});
