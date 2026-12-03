// Pins the safety rules of .github/workflows/db-migrate-production.yml (store
// launch U20) with a plain text parse (no YAML library is installed where this
// runs). A failed rehearsal must never reach production.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../.github/workflows/db-migrate-production.yml");
const text = readFileSync(file, "utf8");

/** Steps of the one job: each is the text from its "      - " line to the next. */
const stepsText = text.slice(text.indexOf("\n    steps:\n") + "\n    steps:\n".length);
const steps = stepsText
  .split(/\n(?=      - )/)
  .map((body) => ({
    body,
    name: body.match(/^\s*(?:- )?(?:id: \S+\n\s+)?name: (.+)$/m)?.[1] ?? "",
    cond: body.match(/^        if: (.+)$/m)?.[1] ?? "",
    run: body.match(/^        run: (.*)$/m)?.[1] ?? "",
  }));
const named = (prefix) => steps.filter((s) => s.name.startsWith(prefix));

/** The `env:` block of a step as text ("" if none). */
function envOf(step) {
  const m = step.body.match(/^        env:\n((?:          .*\n?|\s*\n)*)/m);
  return m ? m[1] : "";
}

test("the shell is bash (so -eo pipefail) by default and every multi-line run block says set -euo pipefail (or -uo for the tolerant delete)", () => {
  assert.match(text, /^defaults:\n {2}run:\n(?: {4}#.*\n)? {4}shell: bash$/m);
  const multi = steps.filter((s) => s.run === "|");
  assert.ok(multi.length >= 8);
  for (const s of multi) {
    const first = s.body.split(/^        run: \|\n/m)[1].split("\n")[0].trim();
    assert.match(first, /^set -(euo|uo) pipefail$/, `${s.name}: ${first}`);
  }
  // The only step allowed to carry on after a failure is the tolerant delete, and it still uses pipefail.
  assert.deepEqual(multi.filter((s) => /^set -uo /.test(s.body.split(/^        run: \|\n/m)[1].trim())).map((s) => s.name), ["Rehearsal, 5. delete the copy"]);
});

test("every production step needs apply AND a passed rehearsal", () => {
  const prod = named("Production,");
  assert.equal(prod.length, 3);
  // Exact strings: a loosened condition (e.g. "always() || ...") must fail this test.
  const gate = "inputs.apply && steps.checked.outputs.passed == 'true'";
  assert.deepEqual(
    prod.map((s) => s.cond),
    [`\${{ ${gate} }}`, `\${{ ${gate} }}`, `\${{ !cancelled() && ${gate} }}`],
  );
});

test("every use of the production secret is on an allowed line (anywhere in the file, run: lines included)", () => {
  const uses = [];
  for (const s of steps) {
    for (const line of s.body.split("\n")) {
      if (line.includes("secrets.PRODUCTION_DATABASE_URL")) uses.push(`${s.name} :: ${line.trim()}`);
    }
  }
  assert.deepEqual(uses, [
    "Inputs and secrets are there :: PRODUCTION_URL_PRESENT: ${{ secrets.PRODUCTION_DATABASE_URL != '' }}",
    "Rehearsal, 1. make a copy of production :: PRODUCTION_DATABASE_URL: ${{ secrets.PRODUCTION_DATABASE_URL }}",
    ...named("Production,").map((s) => `${s.name} :: POSTGRES_URL: \${{ secrets.PRODUCTION_DATABASE_URL }}`),
  ]);
});

test("only the production steps use PRODUCTION_DATABASE_URL as POSTGRES_URL; no rehearsal step has it except the create step (for the role names)", () => {
  for (const s of steps) {
    const production = s.name.startsWith("Production,");
    const create = s.name.startsWith("Rehearsal, 1.");
    const env = envOf(s);
    if (production) assert.match(env, /POSTGRES_URL: \$\{\{ secrets\.PRODUCTION_DATABASE_URL \}\}/, s.name);
    else if (!create) assert.doesNotMatch(env, /: \$\{\{ secrets\.PRODUCTION_DATABASE_URL \}\}/, s.name); // a presence check (!= '') is a boolean, not the value
    if (!production) assert.doesNotMatch(env, /POSTGRES_URL:/, s.name);
  }
  assert.match(envOf(named("Rehearsal, 1.")[0]), /PRODUCTION_DATABASE_URL: \$\{\{ secrets\.PRODUCTION_DATABASE_URL \}\}/);
  // The job-level env holds no secret at all.
  const jobEnv = text.match(/^    env:\n((?: {6}.*\n)+)/m)[1];
  assert.doesNotMatch(jobEnv, /secrets\./);
});

test("NEON_API_KEY is given only to the create and delete steps", () => {
  const withKey = steps.filter((s) => /NEON_API_KEY: \$\{\{ secrets\.NEON_API_KEY \}\}/.test(envOf(s))).map((s) => s.name);
  assert.deepEqual(withKey, ["Rehearsal, 1. make a copy of production", "Rehearsal, 5. delete the copy"]);
  assert.doesNotMatch(text.match(/^    env:\n((?: {6}.*\n)+)/m)[1], /NEON_API_KEY/);
});

test("a failed production apply names its migration, and says what is left only as true for that kind of migration", () => {
  const apply = named("Production, apply")[0].body;
  assert.match(apply, /migrate\.mjs --production --to "\$TO" 2>&1 \| tee "\$WORK\/apply\.txt"/);
  assert.match(apply, /grep -oE 'Migration \[0-9\]\{4\}_\[a-z0-9_\]\+ failed'/);
  assert.match(apply, /migrate: no-transaction/);
  assert.match(apply, /FAILED at \\`\$failed\\`\.\*\* It runs outside a transaction, so its statements before the failure stay and it was not recorded/);
  assert.match(apply, /FAILED at \\`\$failed\\`\.\*\* It ran in its own transaction, so it changed nothing/);
  // The old blanket claim is gone.
  assert.doesNotMatch(apply, /each migration runs in its own transaction/);
});

test("the copy is deleted whatever happened, and the apply input and default are as agreed", () => {
  assert.match(named("Rehearsal, 5.")[0].cond, /always\(\)/);
  assert.match(text, /to:\n(?: {8}.*\n)*? {8}default: "0038"/);
  assert.match(text, /apply:\n(?: {8}.*\n)*? {8}default: false/);
  assert.match(text, /^permissions:\n {2}contents: read$/m);
  assert.match(text, /group: production-database-migration/);
});

test("the passed output is only set at the very end of the last rehearsal step, after the schema check", () => {
  const checked = named("Rehearsal, 4.")[0];
  assert.match(checked.body, /id: checked/);
  const lines = checked.body.trimEnd().split("\n");
  assert.match(lines[lines.length - 1], /echo "passed=true" >> "\$GITHUB_OUTPUT"/);
  assert.equal(text.split('passed=true').length - 1, 1);
});
