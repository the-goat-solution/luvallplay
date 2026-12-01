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

test("the audit ignores only the Sanity CLI chain's advisories, each explained, with a review date", () => {
  // pnpm 10 reads auditConfig from pnpm-workspace.yaml.
  assert.match(read("../../../package.json"), /"packageManager": "pnpm@10\./);
  assert.doesNotMatch(read("../../../package.json"), /auditConfig|ignoreGhsas/, "one place only");
  const ws = read("../../../pnpm-workspace.yaml");
  const block = ws.slice(ws.indexOf("auditConfig:"));
  assert.ok(ws.includes("auditConfig:\n  ignoreGhsas:\n"), "auditConfig.ignoreGhsas in pnpm-workspace.yaml");
  const ids = [...block.matchAll(/^\s+- (GHSA-[a-z0-9-]+)\s*$/gm)].map((m) => m[1]).sort();
  assert.deepEqual(ids, [
    "GHSA-5j98-mcp5-4vw2", // glob
    "GHSA-7q85-xj36-vmfc", // adm-zip
    "GHSA-8238-w5pm-2374", // adm-zip
    "GHSA-hrh2-vp3x-79xf", // decompress
    "GHSA-j5f4-cc29-5x44", // adm-zip
    "GHSA-mp2f-45pm-3cg9", // decompress
    "GHSA-rcw4-f5rp-g42v", // adm-zip
    "GHSA-xcpc-8h2w-3j85", // adm-zip
  ]);
  // Never the web runtime's own advisories (zod's is fixed by upgrading, not ignored).
  assert.doesNotMatch(block, /GHSA-mrhx-c7xc-m3w5/);
  for (const words of ["apps/site-studio > sanity > @sanity/cli", "none of it is in the web app's", "Review by 2027-03-01", "decompress", "adm-zip", "glob"]) {
    assert.ok(block.includes(words), `the comment says: ${words}`);
  }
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
