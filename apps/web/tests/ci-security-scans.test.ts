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
  // Blocking: a new high or critical advisory fails the build. Known ones
  // that can't be fixed yet are ignored in pnpm-workspace.yaml, each with a
  // reason and a review date (next test).
  assert.doesNotMatch(audit, /continue-on-error/);
});

/** Each ignored advisory with the comment above its group (the lines since the previous group). */
function ignoredWithComments(): Map<string, string> {
  const ws = read("../../../pnpm-workspace.yaml");
  assert.ok(ws.includes("auditConfig:\n  ignoreGhsas:\n"), "auditConfig.ignoreGhsas in pnpm-workspace.yaml");
  const out = new Map<string, string>();
  let comment = "";
  let afterId = false;
  for (const line of ws.slice(ws.indexOf("  ignoreGhsas:\n") + "  ignoreGhsas:\n".length).split("\n")) {
    if (/^\S/.test(line)) break; // the next top-level setting
    const c = /^\s+#\s?(.*)$/.exec(line);
    const id = /^\s+- (GHSA-[a-z0-9-]+)\s*$/.exec(line);
    if (c) {
      if (afterId) comment = "";
      afterId = false;
      comment += `${c[1]} `;
    } else if (id) {
      out.set(id[1], comment);
      afterId = true;
    }
  }
  return out;
}

test("the audit ignores exactly the Sanity CLI chain's advisories and zod's, each explained with a review date", () => {
  // pnpm 10 reads auditConfig from pnpm-workspace.yaml.
  assert.match(read("../../../package.json"), /"packageManager": "pnpm@10\./);
  assert.doesNotMatch(read("../../../package.json"), /auditConfig|ignoreGhsas/, "one place only");
  const ignored = ignoredWithComments();
  const sanity = {
    "GHSA-mp2f-45pm-3cg9": "decompress",
    "GHSA-hrh2-vp3x-79xf": "decompress",
    "GHSA-xcpc-8h2w-3j85": "adm-zip",
    "GHSA-7q85-xj36-vmfc": "adm-zip",
    "GHSA-rcw4-f5rp-g42v": "adm-zip",
    "GHSA-j5f4-cc29-5x44": "adm-zip",
    "GHSA-8238-w5pm-2374": "adm-zip",
    "GHSA-5j98-mcp5-4vw2": "glob",
  };
  const ZOD = "GHSA-mrhx-c7xc-m3w5";
  assert.deepEqual([...ignored.keys()].sort(), [...Object.keys(sanity), ZOD].sort());
  for (const [id, comment] of ignored) assert.match(comment, /Review by \d{4}-\d{2}-\d{2}\./, `${id} has a review date`);
  for (const [id, pkg] of Object.entries(sanity)) {
    const comment = ignored.get(id)!;
    assert.ok(comment.includes(pkg) && comment.includes("@sanity/cli"), `${id}: ${pkg} through the Sanity CLI`);
    assert.ok(comment.includes("Review by 2027-03-01."), `${id}: reviewed by 1 March 2027`);
  }
  // zod is the web runtime's own: said so, why it can't be fixed here, and an earlier review.
  const zod = ignored.get(ZOD)!;
  for (const words of ["direct dependency", "apps/web", "packages/api", "@vercel/blob", "zod 3 → 4 migration", "packages/api/src/shape.ts", "its own unit", "request body", "Review by 2027-01-31."]) {
    assert.ok(zod.includes(words), `the zod comment says: ${words}`);
  }
});

test("the zod copy pinned by @vercel/cli-config is overridden to a fixed version", () => {
  const ws = read("../../../pnpm-workspace.yaml");
  assert.match(ws, /\noverrides:\n(?:\s+#[^\n]*\n)*\s+"@vercel\/cli-config>zod": 4\.(?:[6-9]|\d{2,})\.\d+\n/);
  assert.match(read("../../../pnpm-lock.yaml"), /\noverrides:\n {2}'@vercel\/cli-config>zod': 4\.\d+\.\d+\n/);
  assert.doesNotMatch(read("../../../pnpm-lock.yaml"), /\n {2}zod@4\.[0-5]\./, "no zod 4 below 4.6 left in the lockfile");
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
