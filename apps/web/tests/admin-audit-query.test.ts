// The audit log page's filter and paging (W7 7.3): what the URL may ask for.
import { test } from "node:test";
import assert from "node:assert/strict";
import { AUDIT_PAGE_SIZE, auditQueryString, parseAuditQuery } from "../lib/admin-audit-filter.ts";

test("an empty URL asks for the whole log, page 1", () => {
  assert.deepEqual(parseAuditQuery({}), { filter: {}, page: 1 });
  assert.ok(AUDIT_PAGE_SIZE >= 25 && AUDIT_PAGE_SIZE <= 100);
});

test("a good URL becomes a filter", () => {
  assert.deepEqual(
    parseAuditQuery({ actor: " pete ", action: "admin.granted", outcome: "refused", from: "2026-11-01", to: "2026-11-30", page: "3" }),
    { filter: { actor: "pete", action: "admin.granted", outcome: "refused", from: "2026-11-01", to: "2026-11-30" }, page: 3 },
  );
});

test("anything unreadable is dropped, not trusted", () => {
  const q = parseAuditQuery({ outcome: "exploded", from: "2026-02-31", to: "yesterday", page: "-4", actor: "   " });
  assert.deepEqual(q, { filter: {}, page: 1 });
  assert.equal(parseAuditQuery({ page: "2.5" }).page, 2, "parseInt: the whole-number part");
  assert.equal(parseAuditQuery({ page: ["4", "5"] }).page, 4, "a repeated parameter uses the first");
});

test("a range typed backwards is turned round", () => {
  assert.deepEqual(parseAuditQuery({ from: "2026-12-01", to: "2026-11-01" }).filter, { from: "2026-11-01", to: "2026-12-01" });
});

test("the query string leaves out empty parts and page 1, and reads back the same", () => {
  assert.equal(auditQueryString({}), "");
  const filter = { actor: "Pete & Co", outcome: "failed" as const, from: "2026-11-01" };
  const qs = auditQueryString(filter, 2);
  assert.equal(qs, "?actor=Pete+%26+Co&outcome=failed&from=2026-11-01&page=2");
  const back = parseAuditQuery(Object.fromEntries(new URLSearchParams(qs)));
  assert.deepEqual(back, { filter, page: 2 });
});
