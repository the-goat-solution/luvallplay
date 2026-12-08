// The one-off test-crash build (ios-release.yml / android-release.yml with
// "test_crash" ticked): its app has "Send a test crash" in Settings → About
// (apps/app, VITE_TEST_CRASH=1). It must never be a store build, so
// `release:check` refuses it unless the run says it is one on purpose:
//
//   release:check                              env VITE_TEST_CRASH set -> fail
//   release:check --built-web                  www/ holds the test-crash code -> fail
//   release:check --test-crash-build           env allowed
//   release:check --built-web --test-crash-build   www/ must hold the code (else the wiring broke)
//
// Pure functions plus a directory scan; the callers print and exit.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

/** In the error's text (apps/app/src/lib/crash/test-crash.ts); minifiers keep strings. */
export const TEST_CRASH_MARKER = "luvallplay-test-crash";

/** Set, and not an "off" spelling: any such value turns the item on in the app build. */
export const flagIsOn = (value) => !["", "0", "false", "no", "off"].includes(String(value ?? "").trim().toLowerCase());

function* files(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* files(full);
    else if (/\.(m?js|html)$/.test(entry.name)) yield full;
  }
}

/** Does any script or page under `dir` carry the test-crash code? */
export function builtWithTestCrash(dir) {
  for (const file of files(dir)) if (readFileSync(file, "utf8").includes(TEST_CRASH_MARKER)) return true;
  return false;
}

/** What is wrong, as sentences for the owner. `argv` is process.argv; `wwwDir` the built app (apps/native/www). */
export function testCrashProblems({ env, argv, wwwDir }) {
  const problems = [];
  const allowed = argv.includes("--test-crash-build");
  if (flagIsOn(env.VITE_TEST_CRASH) && !allowed) {
    problems.push("VITE_TEST_CRASH is set: this would build the \"Send a test crash\" item into the app. A test-crash build must never be released to the stores. Unset it (store builds never set it); only the \"test_crash\" option of the iOS and Android release workflows builds it, and those are never submitted.");
  }
  if (argv.includes("--built-web")) {
    if (!existsSync(wwwDir)) problems.push("apps/native/www isn't there: build the app first (pnpm --filter native web).");
    else {
      const has = builtWithTestCrash(wwwDir);
      if (has && !allowed) problems.push("The built app (apps/native/www) contains the test-crash code (\"Send a test crash\"). A store build must not. Rebuild it without VITE_TEST_CRASH.");
      if (!has && allowed) problems.push("This is meant to be a test-crash build, but the built app (apps/native/www) has no test-crash code: VITE_TEST_CRASH never reached the app build, so there would be nothing to tap.");
    }
  }
  return problems;
}
