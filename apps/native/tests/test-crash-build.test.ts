// The one-off test-crash build (workflow input test_crash): it has "Send a test
// crash" in Settings → About and must never be a store build. These pin the
// workflows and release:check that keep it out of the stores.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
// @ts-expect-error plain .mjs without types
import { builtWithTestCrash, flagIsOn, TEST_CRASH_MARKER, testCrashProblems } from "../scripts/test-crash.mjs";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const ios = () => read("../../../.github/workflows/ios-release.yml");
const android = () => read("../../../.github/workflows/android-release.yml");

test("both workflows have a test_crash input that is off by default", () => {
  for (const w of [ios(), android()]) assert.match(w, /test_crash:\n\s+description: "TEST CRASH BUILD, never for the store[^\n]*\n\s+type: boolean\n\s+default: false/);
});

test("iOS: a test-crash build has a .1 build number, a do-not-submit note and goes nowhere but TestFlight", () => {
  const w = ios();
  assert.equal((w.match(/BUILD_NUMBER=\$\(\(GITHUB_RUN_NUMBER \* 10 \+ GITHUB_RUN_ATTEMPT\)\)\$\{TEST_CRASH:\+\.1\}/g) ?? []).length, 2, "the archive job and the note job agree on the number");
  assert.equal((w.match(/^\s+TEST_CRASH: \$\{\{ inputs\.test_crash && '1' \|\| '' \}\}/gm) ?? []).length, 2, "both jobs");
  assert.match(w, /if \[ -n "\$TEST_CRASH" \]; then\n\s+NOTE="TEST CRASH BUILD — do not submit\./);
  assert.match(w, /NOTE="TEST CRASH BUILD — do not submit\.[\s\S]*?elif \[ "\$SERVER" = "test" \]/, "the test-crash note wins over the test-server note");
  assert.match(w, /NATIVE_TEST_CRASH: \$\{\{ inputs\.test_crash && '1' \|\| '' \}\}/, "the app build is told");
  assert.match(w, /<key>method<\/key><string>app-store-connect<\/string>/);
  assert.doesNotMatch(w, /reviewSubmissions|appStoreVersionSubmissions|submit-for-review/i, "nothing submits a build");
});

test("Android: a test-crash build is version-name -crashtest, its own artifact, internal track only, with a do-not-promote release name", () => {
  const w = android();
  assert.match(w, /\$\(node -p "require\('\.\/apps\/native\/package\.json'\)\.version"\)\$\{TEST_CRASH:\+-crashtest\}" >> "\$GITHUB_OUTPUT"/);
  assert.match(w, /ANDROID_VERSION_NAME: \$\{\{ steps\.version\.outputs\.name \}\}/);
  assert.match(w, /name: \$\{\{ inputs\.test_crash && 'android-crashtest-aab' \|\| inputs\.variant == 'preview' && 'android-preview-aab' \|\| 'android-release-aab' \}\}/);
  assert.match(w, /\[ "\$TRACK" = "internal" \] \|\| \{ echo "::error title=Test crash::[^}]*exit 1; \}/);
  assert.match(w, /--track internal --status draft --name "TEST CRASH BUILD - do not promote/);
  assert.deepEqual([...w.matchAll(/options: \[([^\]]*)\]/g)].map((m) => m[1]), ["internal", "production, preview"], "the track choice is internal only; the other choice is the app (store or preview)");
  assert.match(w, /push:\n\s+branches: \[main\]/);
  assert.doesNotMatch(w.split("\non:\n")[0].split("\n").filter((l) => !l.startsWith("#")).join("\n"), /test_crash/, "a push to main never runs a test-crash build");
});

test("both workflows run the plain release check for a store build, the allow-flag one only when test_crash is ticked, and then check the built app", () => {
  for (const w of [ios(), android()]) {
    assert.match(w, /- name: Release checks\n\s+if: [^\n]*!inputs\.test_crash[^\n]*\n\s+run: pnpm --filter native release:check\n/);
    assert.match(w, /\n\s+if: [^\n]*[^!]inputs\.test_crash[^\n]*\n\s+run: pnpm --filter native release:check --test-crash-build\n/);
    assert.match(w, /run: pnpm --filter native release:check --built-web \$\{TEST_CRASH:\+--test-crash-build\}\n/);
    assert.doesNotMatch(w, /VITE_TEST_CRASH/, "only build-web.mjs sets the app's variable, from NATIVE_TEST_CRASH");
  }
});

test("build-web sets VITE_TEST_CRASH only from NATIVE_TEST_CRASH=1, and always explicitly", () => {
  const src = read("../scripts/build-web.mjs");
  assert.match(src, /const testCrash = process\.env\.NATIVE_TEST_CRASH === "1";/);
  assert.match(src, /VITE_TEST_CRASH: testCrash \? "1" : ""/);
});

test("flagIsOn: only a real value turns it on", () => {
  for (const v of [undefined, "", "0", "false", " off "]) assert.equal(flagIsOn(v), false, String(v));
  for (const v of ["1", "true", "yes"]) assert.equal(flagIsOn(v), true, v);
});

test("release:check fails when VITE_TEST_CRASH is set, unless the run says it is a test-crash build", () => {
  const nowhere = "/nonexistent-www";
  assert.deepEqual(testCrashProblems({ env: {}, argv: [], wwwDir: nowhere }), []);
  assert.equal(testCrashProblems({ env: { VITE_TEST_CRASH: "1" }, argv: [], wwwDir: nowhere }).length, 1);
  assert.deepEqual(testCrashProblems({ env: { VITE_TEST_CRASH: "1" }, argv: ["--test-crash-build"], wwwDir: nowhere }), []);
});

test("--built-web: the built app has the test-crash code exactly when it is a test-crash build", () => {
  const www = mkdtempSync(path.join(tmpdir(), "www-"));
  mkdirSync(path.join(www, "assets"));
  writeFileSync(path.join(www, "index.html"), "<html></html>");
  writeFileSync(path.join(www, "assets", "a.js"), "console.log(1)");
  assert.equal(builtWithTestCrash(www), false);
  assert.deepEqual(testCrashProblems({ env: {}, argv: ["--built-web"], wwwDir: www }), []);
  assert.equal(testCrashProblems({ env: {}, argv: ["--built-web", "--test-crash-build"], wwwDir: www }).length, 1, "a test-crash build without the item");
  writeFileSync(path.join(www, "assets", "TestCrash-x.js"), `throw new Error("${TEST_CRASH_MARKER}: x")`);
  assert.equal(builtWithTestCrash(www), true);
  assert.equal(testCrashProblems({ env: {}, argv: ["--built-web"], wwwDir: www }).length, 1, "a store build with the item");
  assert.deepEqual(testCrashProblems({ env: {}, argv: ["--built-web", "--test-crash-build"], wwwDir: www }), []);
});

test("the release check script exits 1 with VITE_TEST_CRASH set and no --test-crash-build", () => {
  const run = spawnSync(process.execPath, [new URL("../scripts/check-release.mjs", import.meta.url).pathname], { env: { ...process.env, VITE_TEST_CRASH: "1" }, encoding: "utf8" });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /VITE_TEST_CRASH is set/);
});

test("the marker the check looks for is the one the app throws", () => {
  const app = read("../../app/src/lib/crash/test-crash.ts");
  assert.ok(app.includes(`TEST_CRASH_MARKER = "${TEST_CRASH_MARKER}"`));
});
