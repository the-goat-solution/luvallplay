// A translated word is for showing. What the admin stores or matches on stays language-neutral (U8 fix round 1).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (rel: string) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");

test("bank match reasons are stored in English and worded on display", () => {
  const bank = read("app/admin/(console)/financials/bank/page.tsx");
  assert.doesNotMatch(bank, /reason:\s*t\(/);
  assert.match(bank, /reason: at\("en", "bank_reason_by_hand"\)/);
  assert.match(bank, /matchReasonText\(tr, t\.matchReason\)/);
});

test("the ledger entry made for a bank difference is named in English, not in the admin's language", () => {
  assert.doesNotMatch(read("components/admin/finance/MatchManyPanel.tsx"), /defaultValue=\{`\$\{t\(/);
});
