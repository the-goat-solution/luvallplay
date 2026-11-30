// The store test build (ios-release.yml, server "test"): it talks to the test
// copy of the clubs, carries the TEST ribbon and says "(test)" in TestFlight.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

test("the iOS release has a server choice that defaults to production, and test points at the test hosts only", () => {
  const w = read("../../../.github/workflows/ios-release.yml");
  assert.match(w, /server:\n\s+description: .*\n\s+type: choice\n\s+options: \[production, test\]\n\s+default: production/);
  assert.match(w, /TEST_API_BASE: https:\/\/tw-test\.luvallplay\.com/);
  assert.match(w, /TEST_API_HOSTS: https:\/\/foxes-test\.luvallplay\.com/);
  assert.match(w, /if \[ "\$SERVER" = "test" \]; then\n\s+export NATIVE_API_BASE="\$TEST_API_BASE" NATIVE_API_HOSTS="\$TEST_API_HOSTS" NATIVE_TEST_BUILD=1\n\s+else\n\s+export NATIVE_API_BASE="\$PRODUCTION_API_BASE"/);
  assert.match(w, /NOTE="\(test\) Test build\./);
  assert.match(w, /CURRENT_PROJECT_VERSION="\$\{\{ github\.run_number \}\}"/, "the build number follows the run number");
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

