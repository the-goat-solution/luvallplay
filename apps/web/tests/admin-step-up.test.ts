// Per-action step-up on the remaining sensitive admin actions (store-launch
// W3 task 3.1). Money and pricing changes need a sign-in code entered in the
// last five minutes, like refunds and cancellations already do (audit H8):
//
//   a free month · retrying a member's payment · the Stripe sync ·
//   saving a pricing plan · saving the club's session settings
//
// How the step-up itself behaves (the 401, the refusal row, the redirect) is
// covered in tests/admin-audit.test.ts; this pins which actions use it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

test("step-up: a free month, a payment retry and the Stripe sync need a fresh code", () => {
  for (const route of ["free-month", "retry-payment", "stripe-sync"]) {
    assert.match(read(`../app/api/admin/${route}/route.ts`), /\}, \{ stepUp: true \}\);\s*$/, route);
  }
});

test("step-up: the buttons for those routes send a stale code to the action's code screen", () => {
  // A 401 { scope: "action" } goes to /login?stepup=action, so the notice
  // says why a code is asked for again (MemberCancelButton does the same).
  for (const file of ["MemberFreeMonthButton", "MemberRetryButton", "StripeSyncButton"]) {
    const src = read(`../components/admin/${file}.tsx`);
    assert.match(src, /scope\?: string/, `${file} reads the 401's scope`);
    assert.match(src, /\/login\?stepup=\$\{kind\}/, `${file} sends stepup=action for an action step-up`);
  }
});

test("step-up: saving a pricing plan or the session settings needs a fresh code", () => {
  const src = read("../app/admin/(console)/settings/page.tsx");
  const action = (name: string) => {
    const start = src.indexOf(`async function ${name}(`);
    assert.ok(start >= 0, `${name} is in the page`);
    const end = src.indexOf("\n}\n", start);
    return src.slice(start, end);
  };
  assert.match(action("savePlan"), /requireFreshAdminActor\(PATH, "settings\.pricing_plan_saved", /);
  assert.match(action("saveSettings"), /requireFreshAdminActor\(PATH, "settings\.club_saved", "club_settings"\)/);
  // No server action on the page is left on the plain 12-hour check.
  assert.doesNotMatch(src, /requireAdminActor\(/);
});

test("step-up: the audit log names the settings saves, done or not", async () => {
  const { auditLabel } = await import("../lib/admin-audit-labels.ts");
  for (const code of ["settings.pricing_plan_saved", "settings.club_saved"]) {
    assert.notEqual(auditLabel(code), code, `${code} needs a label in lib/admin-audit-labels.ts`);
  }
});
