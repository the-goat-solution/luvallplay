// CI's dependency audit and secret scan (store launch W3 task 3.5), read
// from .github/workflows/ci.yml and .gitleaks.toml.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
const ci = read("../../../.github/workflows/ci.yml");

/** One step of the workflow, from its `- name:` line to the next step or job. */
function step(name: string): string {
  const start = ci.indexOf(`- name: ${name}`);
  assert.ok(start >= 0, `ci.yml has the step "${name}"`);
  const rest = ci.slice(start + 1);
  const end = rest.search(/\n\s+- (name|uses|run):|\n {2}[a-z][a-z-]*:\n/);
  return end < 0 ? rest : rest.slice(0, end);
}

test("CI audits the production dependencies at high severity, on every pull request and on main", () => {
  assert.match(ci, /on:\n {2}pull_request:\n {2}push:\n {4}branches: \[main\]/);
  const audit = step("Dependency audit");
  assert.match(audit, /run: pnpm audit --prod --audit-level high\n/);
  // Not blocking yet: advisories already in the lockfile are reported in the
  // log, and the comment says when the step becomes blocking.
  assert.match(audit, /continue-on-error: true/);
});

test("CI scans for secrets with the gitleaks CLI at a pinned version, never a licensed marketplace action", () => {
  assert.doesNotMatch(ci, /uses: [^\n]*gitleaks/i, "no gitleaks marketplace action");
  assert.doesNotMatch(ci, /GITLEAKS_LICENSE/);
  const install = step("Install the secret scanner");
  assert.match(install, /go install github\.com\/zricethezav\/gitleaks\/v8@v\d+\.\d+\.\d+\n/, "a pinned version, checked by Go's checksum database");
  const scan = step("Secret scan");
  assert.match(scan, /gitleaks dir --config \.gitleaks\.toml --redact /, "the files at this commit");
  assert.match(scan, /gitleaks git --config \.gitleaks\.toml --redact [^\n]*--log-opts=/, "the commits this push or pull request adds");
  for (const s of [install, scan]) assert.doesNotMatch(s, /continue-on-error/, "a secret found fails the build");
  assert.match(ci, /fetch-depth: 0/, "the commits are there to scan");
});

test("the secret scan's exceptions are exact made-up values in tests, tied to their rules", () => {
  const config = read("../../../.gitleaks.toml");
  assert.match(config, /\[extend\]\nuseDefault = true\n/);
  // Every allowlist names its rules: a global one with `paths` would skip
  // whole files before any rule runs.
  const allowlists = config.split("[[allowlists]]").slice(1);
  assert.ok(allowlists.length > 0);
  for (const a of allowlists) {
    assert.match(a, /targetRules = \[/);
    assert.match(a, /condition = "AND"/);
    assert.match(a, /paths = \[\s*'''\(\^\|\/\)apps\/\(web\|app\)\/tests\/'''/);
    assert.match(a, /regexTarget = "match"/);
  }
});
