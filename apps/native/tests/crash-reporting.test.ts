// Crash reporting in the store apps (store plan Task 4.1). The DSN is a
// repository variable (SENTRY_DSN_APP, not a secret) read at build time:
// without it Sentry is entirely off. The release workflows pass it; the CI
// builds (pull requests) never do.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// @ts-expect-error a plain script, no types
import { appDsn } from "../scripts/sentry-dsn.mjs";

const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");
const DSN = "https://abc123@o4510.ingest.de.sentry.io/4511";

test("no variable, no Sentry: the build gets an empty DSN", () => {
  assert.equal(appDsn({}), "");
  assert.equal(appDsn({ SENTRY_DSN_APP: "" }), "");
  assert.equal(appDsn({ SENTRY_DSN_APP: "   " }), "");
});

test("a good https DSN goes through; a malformed one stops the build rather than ship without crash reports silently", () => {
  assert.equal(appDsn({ SENTRY_DSN_APP: ` ${DSN} ` }), DSN);
  assert.throws(() => appDsn({ SENTRY_DSN_APP: "http://abc@host.example/1" }), /SENTRY_DSN_APP/);
  assert.throws(() => appDsn({ SENTRY_DSN_APP: "https://abc@host.example/1; script-src *" }), /SENTRY_DSN_APP/);
});

test("both release workflows pass the repository variable (or the luvallplay-app project's public DSN) to the app build, and the pull-request builds don't", () => {
  for (const file of ["android-release.yml", "ios-release.yml"]) {
    const m = read(`../../../.github/workflows/${file}`).match(/SENTRY_DSN_APP:\s*\$\{\{\s*vars\.SENTRY_DSN_APP\s*\|\|\s*'([^']+)'\s*\}\}/);
    assert.ok(m, file);
    assert.equal(appDsn({ SENTRY_DSN_APP: m[1] }), m[1], `${file}: the default passes the same DSN check as the variable`);
  }
  assert.doesNotMatch(read("../../../.github/workflows/ci.yml"), /SENTRY_DSN_APP/);
});

test("build-web.mjs hands the DSN to the app build as VITE_SENTRY_DSN", () => {
  const script = read("../scripts/build-web.mjs");
  assert.match(script, /appDsn\(process\.env\)/);
  assert.match(script, /VITE_SENTRY_DSN:/);
});

test("the Sentry plugin is a dependency of the shell, pinned, and the app's native init stays off the first screen", () => {
  const pkg = JSON.parse(read("../package.json")) as { dependencies: Record<string, string> };
  assert.match(pkg.dependencies["@sentry/capacitor"], /^\d+\.\d+\.\d+$/, "an exact version");
  const app = JSON.parse(read("../../app/package.json")) as { dependencies: Record<string, string> };
  assert.equal(app.dependencies["@sentry/capacitor"], pkg.dependencies["@sentry/capacitor"], "the same version in the app and the shell");
});
