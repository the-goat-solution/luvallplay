// The test build (ios-release.yml, variant "preview": its own app, test clubs only): it talks to the test
// copy of the clubs, carries the TEST ribbon and says "(test)" in TestFlight.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

test("the iOS release has a server choice that defaults to production, and test points at the test hosts only", () => {
  const w = read("../../../.github/workflows/ios-release.yml");
  assert.match(w, /variant:\n\s+description: .*\n\s+type: choice\n\s+options: \[production, preview\]\n\s+default: production/);
  assert.doesNotMatch(w, /\n      server:\n/, "no way to build the test server into the store app's identity");
  assert.match(w, /if \[ "\$VARIANT" = "preview" \]; then\n\s+\{ echo "NATIVE_VARIANT=preview"; echo "SERVER=test"; echo "APP_BUNDLE_ID=\$BUNDLE_ID_PREVIEW"/, "preview is always the test server, with its own bundle id");
  assert.match(w, /BUNDLE_ID_PREVIEW: com\.luvallplay\.app\.preview/);
  assert.match(w, /PRODUCT_BUNDLE_IDENTIFIER="\$APP_BUNDLE_ID"/);
  assert.match(w, /APP_DISPLAY_NAME="\$APP_DISPLAY_NAME"/);
  assert.match(w, /TEST_API_BASE: https:\/\/tw-test\.luvallplay\.com/);
  assert.match(w, /TEST_API_HOSTS: https:\/\/foxes-test\.luvallplay\.com/);
  assert.match(w, /if \[ "\$SERVER" = "test" \]; then\n\s+export NATIVE_API_BASE="\$TEST_API_BASE" NATIVE_API_HOSTS="\$TEST_API_HOSTS" NATIVE_TEST_BUILD=1\n\s+else\n\s+export NATIVE_API_BASE="\$PRODUCTION_API_BASE"/);
  assert.match(w, /NOTE="\(test\) Test build\./);
  assert.match(w, /CURRENT_PROJECT_VERSION="\$BUILD_NUMBER"/, "the archive uses the build number");
  assert.match(w, /echo "BUILD_NUMBER=\$\(\(GITHUB_RUN_NUMBER \* 10 \+ GITHUB_RUN_ATTEMPT\)\)(?:\$\{TEST_CRASH:\+\.1\})?" >> "\$GITHUB_ENV"/, "the build number follows the run number and attempt (shell arithmetic: expressions have none)");
  assert.doesNotMatch(w, /github\.run_number \*/, "no arithmetic inside a GitHub expression");
  assert.match(w, /what-to-test:\n[\s\S]*needs: archive\n\s+if: \$\{\{ inputs\.upload \}\}/);
});

test("build-web passes the extra hosts and the test flag to the app, and refuses a host that isn't https", () => {
  const src = read("../scripts/build-web.mjs");
  assert.match(src, /VITE_API_HOSTS: apiHosts\.join\(","\), VITE_TEST_BUILD: testBuild \? "1" : ""/);
  const run = spawnSync(process.execPath, [new URL("../scripts/build-web.mjs", import.meta.url).pathname], {
    env: { ...process.env, NATIVE_API_BASE: "https://tw-test.luvallplay.com", NATIVE_API_HOSTS: "http://foxes-test.luvallplay.com" },
    encoding: "utf8",
  });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /NATIVE_API_HOSTS: http:\/\/foxes-test\.luvallplay\.com is not an https host/);
});

test("every iOS release revokes the development certificate it made, even when it fails", () => {
  const w = read("../../../.github/workflows/ios-release.yml");
  assert.match(w, /JOB_STARTED=\$\(date -u \+%Y-%m-%dT%H:%M:%SZ\)/);
  assert.match(w, /- name: Revoke this run's development certificate\n\s+if: always\(\)[\s\S]*?SINCE: \$\{\{ env\.JOB_STARTED \}\}\n\s+run: node \.github\/scripts\/asc-revoke-dev-certs\.mjs/);
  const script = read("../../../.github/scripts/asc-revoke-dev-certs.mjs");
  assert.match(script, /name !== "Created via API"/, "only certificates the API made");
  assert.match(script, /certificateType !== "DEVELOPMENT"/, "never a distribution certificate");
});

test("a certificate Apple dated before the job started is still this run's (30-minute window)", () => {
  const script = read("../../../.github/scripts/asc-revoke-dev-certs.mjs");
  assert.match(script, /BACKDATE_MS = 30 \* 60_000/);
  assert.match(script, /- YEAR >= sinceMs - BACKDATE_MS/);
});

test("the app declares it uses no non-exempt encryption, so TestFlight builds don't wait on the question", () => {
  const plist = read("../ios/App/App/Info.plist");
  assert.match(plist, /<key>ITSAppUsesNonExemptEncryption<\/key>\n\t<false\/>/);
});

test("the marketing version comes from package.json alone, on both platforms; the build number is run_number * 10 + run_attempt", () => {
  const pkg = JSON.parse(read("../package.json"));
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/);
  const ios = read("../../../.github/workflows/ios-release.yml");
  const android = read("../../../.github/workflows/android-release.yml");
  assert.match(ios, /MARKETING_VERSION="\$VERSION"/);
  assert.match(ios, /VERSION=\$\(node -p "require\('\.\/apps\/native\/package\.json'\)\.version"\)/);
  assert.match(android, /ANDROID_VERSION_CODE: \$\{\{ env\.BUILD_NUMBER \}\}/);
  assert.match(android, /echo "BUILD_NUMBER=\$\(\(GITHUB_RUN_NUMBER \* 10 \+ GITHUB_RUN_ATTEMPT\)\)" >> "\$GITHUB_ENV"/);
  assert.doesNotMatch(android, /github\.run_number \*/, "no arithmetic inside a GitHub expression");
  assert.match(android, /ANDROID_VERSION_NAME: \$\{\{ steps\.version\.outputs\.name \}\}/);
  const gradle = read("../android/app/build.gradle");
  assert.match(gradle, /versionName System\.getenv\("ANDROID_VERSION_NAME"\) \?: packageVersion/);
  assert.match(gradle, /parse\(file\("\$\{rootDir\}\/\.\.\/package\.json"\)\)\.version/);
  assert.doesNotMatch(gradle, /versionName[^\n]*"\d+\.\d+\.\d+"/, "no version typed into build.gradle");
  const pbx = read("../ios/App/App.xcodeproj/project.pbxproj");
  const marketing = [...pbx.matchAll(/MARKETING_VERSION = ([^;]+);/g)].map((m) => m[1]);
  assert.equal(marketing.length, 2, "debug and release");
  assert.deepEqual(marketing, [pkg.version, pkg.version], "run `pnpm --filter native version:set <x.y.z>` to bump both stores together");
});

test("both release workflows run the full release check, with no placeholder or platform shortcuts", () => {
  for (const f of ["ios-release.yml", "android-release.yml"]) {
    const w = read(`../../../.github/workflows/${f}`);
    assert.match(w, /pnpm --filter native release:check\n/, f);
    assert.doesNotMatch(w, /--allow-placeholder-links|--android-only/, f);
  }
});


test("the Android preview app: its own package, built for the test clubs only, never on a push to main", () => {
  const w = read("../../../.github/workflows/android-release.yml");
  assert.match(w, /variant:\n\s+description: .*\n\s+type: choice\n\s+options: \[production, preview\]\n\s+default: production/);
  assert.match(w, /NATIVE_VARIANT: \$\{\{ inputs\.variant \|\| 'production' \}\}/, "a push to main (no inputs) is the store app");
  assert.match(w, /if \[ "\$NATIVE_VARIANT" = "preview" \]; then\n\s+export NATIVE_API_BASE="\$TEST_API_BASE" NATIVE_API_HOSTS="\$TEST_API_HOSTS" NATIVE_TEST_BUILD=1/);
  assert.match(w, /TEST_API_BASE: https:\/\/tw-test\.luvallplay\.com/);
  assert.match(w, /TEST_API_HOSTS: https:\/\/foxes-test\.luvallplay\.com/);
});
