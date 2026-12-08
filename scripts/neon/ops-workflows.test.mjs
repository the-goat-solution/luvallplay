// Pins the safety rules of .github/workflows/neon-restore-point.yml and
// .github/workflows/db-production-ops.yml with a plain text parse (no YAML
// library is installed where this runs), in the style of migrate-workflow.test.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../.github/workflows");

function load(name) {
  const text = readFileSync(path.join(dir, name), "utf8");
  const stepsText = text.slice(text.indexOf("\n    steps:\n") + "\n    steps:\n".length);
  const steps = stepsText
    .split(/\n(?=      - )/)
    .map((body) => ({
      body,
      name: body.match(/^\s*(?:- )?(?:id: \S+\n\s+)?name: (.+)$/m)?.[1] ?? "",
      cond: body.match(/^        if: (.+)$/m)?.[1] ?? "",
      run: body.match(/^        run: (.*)$/m)?.[1] ?? "",
      script: body.split(/^        run: \|\n/m)[1] ?? "",
    }));
  const envOf = (step) => step.body.match(/^        env:\n((?:          .*\n?|\s*\n)*)/m)?.[1] ?? "";
  const jobEnv = text.match(/^    env:\n((?: {6}.*\n)+)/m)[1];
  return { text, steps, envOf, jobEnv, named: (p) => steps.filter((s) => s.name.startsWith(p)) };
}
const restore = load("neon-restore-point.yml");
const ops = load("db-production-ops.yml");

for (const [label, w] of [["restore point", restore], ["production ops", ops]]) {
  test(`${label}: bash by default, every multi-line run starts with set -euo pipefail, minimal permissions, no secret at job level`, () => {
    assert.match(w.text, /^defaults:\n {2}run:\n(?: {4}#.*\n)? {4}shell: bash$/m);
    assert.match(w.text, /^permissions:\n {2}contents: read$/m);
    const multi = w.steps.filter((s) => s.run === "|");
    assert.ok(multi.length >= 2);
    for (const s of multi) assert.equal(s.script.split("\n")[0].trim(), "set -euo pipefail", s.name);
    assert.doesNotMatch(w.jobEnv, /secrets\./);
    assert.match(w.text, /^on:\n {2}workflow_dispatch:/m);
    assert.doesNotMatch(w.text, /^ {2}(push|pull_request|schedule):/m);
  });

  test(`${label}: no run script has an expression in it (inputs reach scripts only through env), and none prints a connection string`, () => {
    for (const s of w.steps.filter((x) => x.script)) {
      assert.doesNotMatch(s.script, /\$\{\{/, s.name);
      assert.doesNotMatch(s.script.split("\n").filter((l) => !l.includes("::add-mask::")).join("\n"), /echo[^\n]*\$\{?(POSTGRES_URL|PRODUCTION_DATABASE_URL|BACKUP_ROLE_PASSWORD|NEON_API_KEY)\b/, s.name);
      assert.doesNotMatch(s.script, /\bset -x\b/, s.name);
    }
  });
}

test("restore point: name is required, checked against ^restore-[a-z0-9-]{1,40}$, apply defaults to off", () => {
  assert.match(restore.text, /name:\n(?: {8}.*\n)*? {8}required: true/);
  assert.match(restore.text, /apply:\n(?: {8}.*\n)*? {8}default: false/);
  assert.ok(restore.text.includes('[[ "$RESTORE_NAME" =~ ^restore-[a-z0-9-]{1,40}$ ]]'));
  assert.match(restore.text, /group: neon-restore-point/);
});

test("restore point: NEON_API_KEY only on the one step that calls Neon, no database secret anywhere, --apply only when apply is on", () => {
  const withKey = restore.steps.filter((s) => /NEON_API_KEY: \$\{\{ secrets\.NEON_API_KEY \}\}/.test(restore.envOf(s))).map((s) => s.name);
  assert.deepEqual(withKey, ["Restore point"]);
  const secretLines = restore.text.split("\n").filter((l) => l.includes("secrets."));
  assert.deepEqual(secretLines.map((l) => l.trim()), ["NEON_KEY_PRESENT: ${{ secrets.NEON_API_KEY != '' }}", "NEON_API_KEY: ${{ secrets.NEON_API_KEY }}"]);
  assert.doesNotMatch(restore.text, /DATABASE_URL|POSTGRES_URL/);
  const step = restore.named("Restore point")[0];
  assert.match(step.script, /if \[ "\$APPLY" = "true" \]; then flags\+=\(--apply\); fi/);
  assert.equal(step.script.split("--apply").length - 1, 1);
  assert.doesNotMatch(step.script, /pnpm|psql/);
});

test("production ops: operations are a fixed choice, apply defaults to off, confirm and age_recipient are plain inputs", () => {
  assert.match(ops.text, /operation:\n(?: {8}.*\n)*? {8}type: choice\n(?: {8}.*\n)*? {8}options:\n {10}- check\n {10}- social-on\n {10}- social-off\n {10}- market-on\n {10}- market-off\n {10}- polls-on\n {10}- polls-off\n {10}- directory-listed-on\n {10}- backup-role\n {10}- backup-password-reset\n/);
  assert.match(ops.text, /apply:\n(?: {8}.*\n)*? {8}default: false/);
  assert.match(ops.text, /confirm:\n(?: {8}.*\n)*? {8}type: string/);
  assert.match(ops.text, /^  group: production-database-ops$/m);
  assert.doesNotMatch(ops.text, /group: production-database-migration/);
  assert.match(ops.text, /cancel-in-progress: false/);
});

test("production ops: the production secret is used on exactly these lines, and only as POSTGRES_URL on the two production steps", () => {
  const uses = [];
  for (const s of ops.steps) for (const line of s.body.split("\n")) if (line.includes("secrets.PRODUCTION_DATABASE_URL")) uses.push(`${s.name} :: ${line.trim()}`);
  assert.deepEqual(uses, [
    "Inputs and secrets are there :: PRODUCTION_URL_PRESENT: ${{ secrets.PRODUCTION_DATABASE_URL != '' }}",
    "Operation on production :: POSTGRES_URL: ${{ secrets.PRODUCTION_DATABASE_URL }}",
    "Migrations on production (check only) :: POSTGRES_URL: ${{ secrets.PRODUCTION_DATABASE_URL }}",
  ]);
  const others = ops.text.split("\n").filter((l) => l.includes("secrets.") && !l.includes("PRODUCTION_DATABASE_URL"));
  assert.deepEqual(others, [], "no other secret is used");
  for (const name of ["Encrypt", "Upload", "Remove"]) for (const s of ops.named(name)) assert.doesNotMatch(s.body, /secrets\.|POSTGRES_URL/, s.name);
});

test("production ops: the workflow itself refuses apply without the exact confirm, and passes --apply/--confirm to the script only when apply is on", () => {
  const first = ops.named("Inputs and secrets")[0].script;
  assert.ok(first.includes('if [ "$OPERATION" != "check" ] && [ "$APPLY" = "true" ] && [ "$CONFIRM" != "$OPERATION" ]; then'));
  const op = ops.named("Operation on production")[0];
  assert.match(op.script, /if \[ "\$APPLY" = "true" \]; then flags\+=\(--apply --confirm "\$CONFIRM"\); fi/);
  assert.equal(op.script.split("--apply").length - 1, 1);
  assert.match(op.script, /node scripts\/db\/ops\.mjs "\$OPERATION" "\$\{flags\[@\]\}"/);
});

test("production ops: the backup password is made in the job, masked at once, and given only to the operation step's script", () => {
  const op = ops.named("Operation on production")[0];
  assert.match(op.script, /BACKUP_ROLE_PASSWORD="\$\(openssl rand -hex 24\)"\n\s+echo "::add-mask::\$BACKUP_ROLE_PASSWORD"/);
  for (const s of ops.steps.filter((x) => x !== op)) assert.doesNotMatch(s.body, /BACKUP_ROLE_PASSWORD/, s.name);
  assert.doesNotMatch(op.script, /openssl rand[^\n]*\|/, "no pipe after openssl (a SIGPIPE would fail the step under pipefail)");
});

test("production ops: the connection string is encrypted to the public key and only the .age file is uploaded, for 1 day", () => {
  const enc = ops.named("Encrypt")[0];
  assert.match(enc.cond, /steps\.operation\.outputs\.url_written == 'true'/);
  assert.ok(enc.script.includes('age -r "$AGE_RECIPIENT" -o "$WORK/out/backup-database-url.age" "$WORK/url/backup-database-url"'));
  assert.ok(enc.script.includes('rm -f "$WORK/url/backup-database-url"'));
  assert.ok(ops.named("Inputs and secrets")[0].script.includes('[[ "$AGE_RECIPIENT" =~ ^age1[a-z0-9]{58}$ ]]'));
  const up = ops.named("Upload")[0];
  assert.match(up.cond, /steps\.operation\.outputs\.url_written == 'true'/);
  assert.match(up.body, /uses: actions\/upload-artifact@v4/);
  assert.match(up.body, /retention-days: 1\n/);
  assert.match(up.body, /if-no-files-found: error/);
  assert.match(up.body, /path: \$\{\{ github\.workspace \}\}\/ops-work\/out\/backup-database-url\.age\n/);
  assert.doesNotMatch(up.body, /ops-work\/url|include-hidden-files/);
  // The artifact directory is not a hidden one (upload-artifact skips those).
  assert.doesNotMatch(ops.text, /\/\.ops/);
});

test("production ops: the plain text is removed whatever happened, and the owner's two commands are in the summary", () => {
  const rm = ops.named("Remove the plain text")[0];
  assert.match(rm.cond, /always\(\)/);
  assert.ok(rm.script.includes('rm -rf "$WORK/url"'));
  assert.ok(ops.text.includes("gh run download ${GITHUB_RUN_ID} -R ${GITHUB_REPOSITORY} -n backup-database-url-${GITHUB_RUN_ID} -D /tmp/backup-url"));
  assert.ok(ops.text.includes("age -d -i luvallplay-backup-key.txt /tmp/backup-url/backup-database-url.age | gh secret set BACKUP_DATABASE_URL -R ${GITHUB_REPOSITORY}"));
});

const ALLOWED = "${{ !(github.ref == 'refs/heads/main' || github.ref == 'refs/heads/claude/pensive-dirac-j0r4ll') }}";
for (const [label, w] of [["restore point", restore], ["production ops", ops]]) {
  test(`${label}: the first step fails (not a silent skip) unless the ref is main or the reviewed branch, and nothing runs before it`, () => {
    const first = w.steps[0];
    assert.equal(first.name, "Allowed branch");
    assert.equal(first.cond, ALLOWED);
    assert.match(first.body, /REF: \$\{\{ github\.ref \}\}/);
    assert.match(first.script, /exit 1\s*$/);
    assert.doesNotMatch(first.script, /\$\{\{/);
    // No job-level `if:` that would skip the job silently.
    assert.doesNotMatch(w.text, /^ {4}if: /m);
  });
}

test("production ops: age is installed and the recipient proven BEFORE the operation step (and so before any production change)", () => {
  const names = ops.steps.map((s) => s.name);
  const iAge = names.findIndex((n) => n.startsWith("Age works"));
  const iOp = names.indexOf("Operation on production");
  const iEnc = names.findIndex((n) => n.startsWith("Encrypt"));
  assert.ok(iAge > 0 && iAge < iOp && iOp < iEnc, names.join(" | "));
  const age = ops.steps[iAge];
  assert.equal(age.cond, "${{ (inputs.operation == 'backup-role' || inputs.operation == 'backup-password-reset') && inputs.apply && inputs.confirm == inputs.operation }}");
  assert.ok(age.script.includes("apt-get install -y -qq age"));
  assert.ok(age.script.includes('printf test | age -r "$AGE_RECIPIENT" > /dev/null'));
  assert.doesNotMatch(age.body, /secrets\.|POSTGRES_URL/);
  assert.doesNotMatch(ops.steps[iEnc].script, /apt-get/);
});

test("production ops: backup-password-reset gets the same handling as backup-role: recipient checked, age proven first, password made and masked, file only on success", () => {
  assert.match(ops.text, /options:\n(?: {10}- .*\n)+? {10}- backup-password-reset\n/);
  const inputs = ops.named("Inputs and secrets")[0].script;
  assert.ok(inputs.includes('if { [ "$OPERATION" = "backup-role" ] || [ "$OPERATION" = "backup-password-reset" ]; } && [ "$APPLY" = "true" ]; then\n            if ! [[ "$AGE_RECIPIENT" =~ ^age1[a-z0-9]{58}$ ]]; then'));
  const names = ops.steps.map((s) => s.name);
  assert.ok(names.findIndex((n) => n.startsWith("Age works")) < names.indexOf("Operation on production"));
  const op = ops.named("Operation on production")[0];
  assert.ok(op.script.includes('if { [ "$OPERATION" = "backup-role" ] || [ "$OPERATION" = "backup-password-reset" ]; } && [ "$APPLY" = "true" ]; then\n            # Made here'));
  assert.match(op.script, /BACKUP_ROLE_PASSWORD="\$\(openssl rand -hex 24\)"\n\s+echo "::add-mask::\$BACKUP_ROLE_PASSWORD"/);
  // The same url_written / encrypt / upload path serves both operations (no operation name in it).
  assert.ok(op.script.includes('if [ "$code" = 0 ] && [ -f "$WORK/url/backup-database-url" ]; then echo "url_written=true"'));
  for (const s of [ops.named("Encrypt")[0], ops.named("Upload")[0]]) assert.doesNotMatch(s.cond, /backup-role|backup-password-reset/);
});

test("production ops: with apply on, a running or queued production migration stops it before the operation; read with actions: read only", () => {
  const names = ops.steps.map((s) => s.name);
  const i = names.indexOf("No production migration is running");
  assert.ok(i > 0 && i < names.indexOf("Operation on production"));
  const s = ops.steps[i];
  assert.equal(s.cond, "${{ inputs.operation != 'check' && inputs.apply }}");
  assert.ok(s.script.includes("for status in in_progress queued; do"));
  assert.ok(s.script.includes("--workflow db-migrate-production.yml"));
  assert.match(s.body, /GH_TOKEN: \$\{\{ github\.token \}\}/);
  assert.match(ops.text, /^permissions:\n {2}contents: read\n(?: {2}#.*\n)? {2}actions: read\n/m);
  assert.doesNotMatch(ops.text, /(write|admin)$/m);
});

test("production ops: the artifact step runs only when the operation succeeded and wrote the file (url_written only with exit code 0)", () => {
  const op = ops.named("Operation on production")[0];
  assert.ok(op.script.includes('if [ "$code" = 0 ] && [ -f "$WORK/url/backup-database-url" ]; then echo "url_written=true" >> "$GITHUB_OUTPUT"; fi'));
  assert.equal(op.script.split("url_written").length - 1, 1);
  assert.equal(ops.text.split("url_written == 'true'").length - 1, 2);
});

test("production ops: the summary gets the output even when the operation fails, and the exit code is kept", () => {
  const op = ops.named("Operation on production")[0];
  assert.match(op.script, /code=0\n\s+node scripts\/db\/ops\.mjs[^\n]*\|\| code=\$\?/);
  assert.match(op.script, /GITHUB_STEP_SUMMARY/);
  assert.match(op.script, /exit "\$code"\s*$/);
  assert.match(ops.named("Migrations on production")[0].cond, /inputs\.operation == 'check'/);
});
