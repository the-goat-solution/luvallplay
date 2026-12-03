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
  for (const route of ["free-month", "close-play-day", "retry-payment", "stripe-sync"]) {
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

// Store-launch U13: the remaining sensitive admin actions. "fresh" = a code
// entered in the last five minutes; "plain" = the 12-hour sign-in re-checked
// inside the action (defence in depth; low-risk or everyday desk tasks).
type Guard = { fn: string; mode: "fresh"; code: string } | { fn: string; mode: "plain" };
const fresh = (fn: string, code: string): Guard => ({ fn, mode: "fresh", code });
const plain = (fn: string): Guard => ({ fn, mode: "plain" });
// Why each plain choice stays plain (a fresh code is an emailed code, 3 per 15
// minutes, and a refused action loses the typed form, so high-frequency desk
// work on a play day can't ask for one every five minutes):
//   shop collected / cashCollected / cancel: handing over and taking cash at the desk, many times a session.
//   bank reconcile / acceptSuggestion / matchMany: bookkeeping that only links a bank line to an entry, no money moves.
//   jersey markPaid / markUnpaid / setStatus: the same desk work for jersey orders, reversible by the opposite button.
//   members addOfflineMember: eight typed fields at the desk; the member is added, nobody's email or money is changed.
//   financials saveEntry: a long form; it records an entry, deleting or syncing the ledger stays fresh.
//   previewWelcome (mails only the admin), backfillStats (recalculates), saveMinigameName, confirmCheckIn (coach's
//   everyday check-ins), syncBank / runAutoMatch / unreconcile (re-reads or undoes a link), size charts, jersey edit/new.
const GUARDS: Record<string, { path: string; actions: Guard[] }> = {
  "players/page.tsx": {
    path: "/admin/players",
    actions: [
      fresh("changeEmail", "players.email_changed"), fresh("applyMerge", "players.merged"), fresh("toggleSms", "players.sms_switch"),
      fresh("sendWelcome", "players.welcome_sent"), fresh("importMembers", "players.imported"),
      plain("previewWelcome"), plain("backfillStats"), plain("saveMinigameName"), plain("confirmCheckIn"),
    ],
  },
  "financials/page.tsx": {
    path: "/admin/financials",
    actions: [plain("saveEntry"), fresh("deleteEntry", "finance.entry_deleted"), fresh("syncNow", "finance.sync")],
  },
  "financials/bank/page.tsx": {
    path: "/admin/financials/bank",
    actions: [
      fresh("saveOpening", "bank.opening_saved"), fresh("importCsv", "bank.csv_imported"), fresh("updateRule", "bank.rule_updated"),
      plain("reconcile"), plain("acceptSuggestion"), plain("matchMany"),
      plain("syncBank"), plain("runAutoMatch"), plain("unreconcile"),
    ],
  },
  "members/page.tsx": { path: "/admin/members", actions: [plain("addOfflineMember")] },
  "shop/page.tsx": {
    path: "/admin/shop",
    actions: [
      plain("cashCollected"), plain("collected"), plain("cancel"),
      fresh("saveStock", "shop.stock_saved"), fresh("saveProductAction", "shop.product_saved"),
      plain("uploadSizeChart"), plain("removeSizeChart"),
    ],
  },
  "jersey/page.tsx": { path: "/admin/jersey", actions: [plain("markPaid"), plain("markUnpaid"), plain("setStatus")] },
  "jersey/[id]/page.tsx": { path: "/admin/jersey", actions: [plain("save")] },
  "jersey/new/page.tsx": { path: "/admin/jersey", actions: [plain("create")] },
  "juniors/setup/page.tsx": {
    path: "/admin/juniors/setup",
    actions: [fresh("switchOn", "juniors.switch_on"), fresh("switchOff", "juniors.switch_off")],
  },
  "juniors/forms/page.tsx": {
    path: "/admin/juniors/forms",
    actions: [fresh("publish", "juniors.form.publish"), fresh("retire", "juniors.form.retire")],
  },
  "people/admins/page.tsx": { path: "/admin/people/admins", actions: [fresh("cancelInvite", "admin.invite_revoked")] },
};

function actionBody(src: string, name: string): string {
  const start = src.indexOf(`async function ${name}(`);
  assert.ok(start >= 0, `${name} is in the page`);
  const end = src.indexOf("\n}\n", start);
  return src.slice(start, end);
}

test("step-up: every listed admin action checks the admin inside the action", () => {
  for (const [file, { path, actions }] of Object.entries(GUARDS)) {
    const src = read(`../app/admin/(console)/${file}`);
    for (const g of actions) {
      const body = actionBody(src, g.fn);
      const guard =
        g.mode === "fresh"
          ? new RegExp(`await requireFreshAdminActor\\\(PATH, "${g.code.replaceAll(".", "\\.")}"|await requireFreshAdminActor\\\("${path}", "${g.code.replaceAll(".", "\\.")}"`)
          : /await requireAdminActor\(/;
      assert.match(body, guard, `${file} ${g.fn}`);
      if (g.mode === "plain") assert.doesNotMatch(body, /requireFreshAdminActor/, `${file} ${g.fn} stays plain on purpose`);
    }
  }
});

test("step-up: no plain requireAdminActor is left on the sensitive actions", () => {
  for (const [file, { actions }] of Object.entries(GUARDS)) {
    const src = read(`../app/admin/(console)/${file}`);
    for (const g of actions.filter((a) => a.mode === "fresh")) {
      assert.doesNotMatch(actionBody(src, g.fn), /requireAdminActor\(/, `${file} ${g.fn}`);
    }
  }
});

test("step-up: the audit log names every newly guarded action", async () => {
  const { auditLabel } = await import("../lib/admin-audit-labels.ts");
  for (const { actions } of Object.values(GUARDS)) {
    for (const g of actions) if (g.mode === "fresh") assert.notEqual(auditLabel(g.code), g.code, `${g.code} needs a label`);
  }
});

test("step-up: a stale code is refused, recorded, sent to the code screen, and the action body never runs", async () => {
  const { requireFreshAdminActor } = await import("../lib/admin-step-up.ts");
  const ctx = { kind: "player", player: { id: 7 }, access: {}, signedInAt: new Date(Date.now() - 60 * 60_000), stepUpFresh: true };
  const rows: unknown[] = [];
  const redirects: string[] = [];
  const deps = {
    requireActor: async () => ({ ctx, actor: {} }),
    record: async (_c: unknown, r: unknown) => void rows.push(r),
    redirect: (url: string): never => {
      redirects.push(url);
      throw new Error("NEXT_REDIRECT");
    },
  };
  let bodyRan = false;
  await assert.rejects(async () => {
    await requireFreshAdminActor("/admin/players", "players.email_changed", "player:3", deps as never);
    bodyRan = true;
  }, /NEXT_REDIRECT/);
  assert.equal(bodyRan, false);
  assert.deepEqual(redirects, ["/login?stepup=action&next=%2Fadmin%2Fplayers"]);
  assert.deepEqual(rows, [{ action: "players.email_changed", target: "player:3", outcome: "refused", reason: "asked for a fresh sign-in code" }]);

  // A code from a minute ago goes through, with no row and no redirect.
  const fresh = { ...ctx, signedInAt: new Date(Date.now() - 60_000) };
  const ok = await requireFreshAdminActor("/admin/players", "players.email_changed", "player:3", { ...deps, requireActor: async () => ({ ctx: fresh, actor: {} }) } as never);
  assert.equal(ok.ctx, fresh);
  assert.equal(rows.length, 1);
  assert.equal(redirects.length, 1);
});
