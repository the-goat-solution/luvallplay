// Sign in with Apple in the iOS shell (build plan §4.8, step 12): the native
// plugin, its entitlement, and the page's side of it. Swift isn't compiled
// here (the macOS CI job does that), so these hold the pieces together.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");
const swift = read("../ios/App/App/SignInWithApple.swift");
const page = read("../../app/src/lib/native/apple.ts");

test("the plugin is named SignInWithApple, as the page asks for it, and is registered on every build", () => {
  assert.match(swift, /jsName = "SignInWithApple"/);
  assert.match(page, /plugin<ApplePlugin>\("SignInWithApple"\)/);
  assert.match(swift, /CAPPluginMethod\(name: "authorize"/);
  assert.match(page, /\.authorize\(\{ nonce/);
  const shell = read("../ios/App/App/ShellViewController.swift");
  const outside = shell.replace(/#if FOLD_API[\s\S]*?#endif/g, "");
  assert.match(outside, /registerPluginInstance\(SignInWithApplePlugin\(\)\)/, "not behind the fold flag");
});

test("Apple's own framework only, the nonce passed through, the name and email asked for, a closed sheet said as canceled", () => {
  assert.match(swift, /^import AuthenticationServices$/m);
  assert.doesNotMatch(swift, /^import (?!AuthenticationServices|Capacitor|UIKit)/m, "no other SDK");
  assert.match(swift, /request\.nonce = nonce/);
  assert.match(swift, /requestedScopes = \[\.fullName, \.email\]/);
  assert.match(swift, /\.canceled[\s\S]*"canceled"/);
  for (const key of ["identityToken", "authorizationCode", "givenName", "familyName"]) {
    assert.match(swift, new RegExp(`result\\["${key}"\\]|"${key}": `), key);
    assert.match(page, new RegExp(key), key);
  }
});

test("the entitlement is there, and the Swift file is in the app's sources", () => {
  assert.match(read("../ios/App/App/App.entitlements"), /<key>com\.apple\.developer\.applesignin<\/key>\s*<array>\s*<string>Default<\/string>\s*<\/array>/);
  const pbx = read("../ios/App/App.xcodeproj/project.pbxproj");
  assert.match(pbx, /path = SignInWithApple\.swift/);
  assert.equal(pbx.match(/A1B2C3D40000000000E10006/g)?.length, 3, "file reference, group and build file");
  assert.equal(pbx.match(/A1B2C3D40000000000E10007/g)?.length, 2, "build file and sources phase");
});

test("no Apple plugin package: nothing in the Android project, nothing third-party in iOS", () => {
  const pkg = JSON.parse(read("../package.json")) as { dependencies: Record<string, string> };
  assert.ok(!Object.keys(pkg.dependencies).some((d) => /apple|social-login/i.test(d)));
});
