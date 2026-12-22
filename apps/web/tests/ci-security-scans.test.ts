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

test("the audit ignores exactly the Sanity CLI chain's advisories, each explained with a review date", () => {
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
    "GHSA-25mm-r35j-6hgm": "tar",
    // tar's December 2026 batch: the same tar, the same tooling-only paths.
    "GHSA-mhqm-9wj8-w7r4": "tar",
    "GHSA-jmj2-9c5q-vw73": "tar",
    "GHSA-hqgx-p3r3-2cfg": "tar",
    "GHSA-gvrf-jx37-rjv5": "tar",
    "GHSA-6wwr-g865-f46r": "tar",
    "GHSA-4pf9-5fpx-xmr6": "tar",
    "GHSA-3wwj-8j6r-q339": "tar",
    "GHSA-98v3-7xjr-fg83": "tar",
    // 7 Dec 2026: quadratic getDir(s) on crafted link paths; owner's decision.
    "GHSA-5qxq-cgm8-6j7r": "tar",
    "GHSA-343g-5v7x-x325": "tar",
    "GHSA-wpwg-r92p-fjjh": "tar",
    "GHSA-rgjp-p5j7-w36x": "tar",
    "GHSA-qv2w-fc3h-pm27": "tar",
    "GHSA-mpg7-vg3p-wc3m": "tar",
    "GHSA-ffhw-4r4q-5cwv": "tar",
    "GHSA-7c32-79xj-j3jp": "tar",
    "GHSA-72fp-85cc-g945": "tar",
    "GHSA-9239-v992-p74f": "tar",
    "GHSA-ph3c-p786-j4rp": "tar",
    // Two more for the same tar, published later on 2 Dec 2026 (memory exhaustion); the owner's decision that day.
    "GHSA-xm6h-2993-3ch9": "tar",
    "GHSA-9hmx-4f52-v64x": "tar",
    // And one more on 5 Dec 2026 (unbounded memory), same tar, same tooling-only path.
    "GHSA-9239-v992-p74f": "tar",
    // 22 Dec 2026: decompress (no patched version) and parse5 7.x (through sanity > jsdom); Studio tooling only.
    "GHSA-m5fg-qjq5-56fv": "decompress",
    "GHSA-wp8c-jm64-5g84": "parse5",
  };
  assert.deepEqual([...ignored.keys()].sort(), Object.keys(sanity).sort());
  for (const [id, pkg] of Object.entries(sanity)) {
    const comment = ignored.get(id)!;
    assert.ok(comment.includes(pkg) && comment.includes("@sanity/cli"), `${id}: ${pkg} through the Sanity CLI`);
    assert.ok(comment.includes("Review by 2027-03-01."), `${id}: reviewed by 1 March 2027`);
  }
  // zod's (GHSA-mrhx-c7xc-m3w5) is fixed, not ignored: see the next test.
  assert.ok(!read("../../../pnpm-workspace.yaml").includes("- GHSA-mrhx-c7xc-m3w5"));
});

test("every zod in the tree has the fix for GHSA-mrhx-c7xc-m3w5 (4.6.6 or later)", () => {
  // Our own: zod 4 in the web app and the API contract, a caret range from 4.6.6 up.
  for (const pkg of ["../package.json", "../../../packages/api/package.json"]) {
    const range = /"zod": "\^(\d+)\.(\d+)\.(\d+)"/.exec(read(pkg));
    assert.ok(range, `${pkg} asks for zod with a ^x.y.z range`);
    const [major, minor, patch] = range.slice(1).map(Number);
    assert.ok(major === 4 && (minor > 6 || (minor === 6 && patch >= 6)), `${pkg} asks for zod ^${major}.${minor}.${patch}: 4.6.6 or later, within 4`);
  }
  // Two dependencies pin or cap zod below the fix: @vercel/cli-config pins
  // 4.1.11, and @sanity/codegen asks for zod 3. Both are overridden.
  const ws = read("../../../pnpm-workspace.yaml");
  assert.match(ws, /\noverrides:\n(?:\s+#[^\n]*\n)*\s+"@vercel\/cli-config>zod": 4\.(?:[6-9]|\d{2,})\.\d+\n/);
  assert.match(ws, /\n\s+"@sanity\/codegen>zod": 4\.(?:[6-9]|\d{2,})\.\d+\n/);
  const lock = read("../../../pnpm-lock.yaml");
  assert.match(lock, /\noverrides:\n(?: {2}[^\n]+\n)* {2}'@vercel\/cli-config>zod': 4\.\d+\.\d+\n/);
  assert.match(lock, /\noverrides:\n(?: {2}[^\n]+\n)* {2}'@sanity\/codegen>zod': 4\.\d+\.\d+\n/);
  const versions = [...lock.matchAll(/\n {2}zod@(\d+)\.(\d+)\.(\d+):/g)].map((m) => m.slice(1).map(Number));
  assert.ok(versions.length > 0, "zod is in the lockfile");
  for (const [major, minor, patch] of versions) {
    assert.ok(major > 4 || (major === 4 && (minor > 6 || (minor === 6 && patch >= 6))), `zod@${major}.${minor}.${patch} has the fix`);
  }
});

test("no cross-spawn in the tree is in GHSA-ghv9-86vm-4v8m's or GHSA-w3gc-668g-rf8f's range (before 7.1.1)", () => {
  // Only the vulnerable range is overridden, wherever it comes from
  // (@vercel/blob's CLI helper, eslint, the Capacitor and Sanity CLIs).
  const ws = read("../../../pnpm-workspace.yaml");
  const override = /\n {2}# [^\n]*GHSA-ghv9-86vm-4v8m[^\n]*\n(?: {2}#[^\n]*\n)* {2}"cross-spawn@>=7\.0\.0 <7\.1\.1": 7\.1\.(\d+)\n/.exec(ws);
  assert.ok(override && Number(override[1]) >= 1, "pnpm-workspace.yaml overrides cross-spawn before 7.1.1 to 7.1.1 or later, with its reason");
  const lock = read("../../../pnpm-lock.yaml");
  assert.match(lock, /\noverrides:\n(?: {2}[^\n]+\n)* {2}cross-spawn@>=7\.0\.0 <7\.1\.1: 7\.\d+\.\d+\n/);
  const versions = [...lock.matchAll(/\n {2}cross-spawn@(\d+)\.(\d+)\.(\d+):/g)].map((m) => m.slice(1).map(Number));
  assert.ok(versions.length > 0, "cross-spawn is in the lockfile");
  for (const [major, minor, patch] of versions) {
    assert.ok(!(major === 7 && (minor < 1 || (minor === 1 && patch < 1))), `cross-spawn@${major}.${minor}.${patch} is outside the vulnerable range (>=7.0.0 <7.1.1)`);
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
