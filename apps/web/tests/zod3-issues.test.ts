// lib/zod3-issues.ts: the five website payment routes answer a bad body
// with the issues as zod 3 wrote them. Pinned here against answers recorded
// once from zod 3.25.76 itself (golden/zod3-issues.json; recordedWith says
// so), for each route's own body schema: read from its route file (a route
// file may only export its handlers) and built with zod 4.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { z } from "zod";
import { InvalidBodyError, parseBody } from "../lib/zod3-issues.ts";

type Case = { name: string; input: unknown; error: string | null };
const golden = JSON.parse(readFileSync(new URL("./golden/zod3-issues.json", import.meta.url), "utf8")) as { recordedWith: string; cases: Record<string, Case[]> };

function routeSchema(route: string): z.ZodType {
  const src = readFileSync(new URL(`../app/api/${route}/route.ts`, import.meta.url), "utf8");
  const m = /\nconst bodySchema = (z\.object\(\{\n[\s\S]*?\n\}\));\n/.exec(src);
  assert.ok(m, `${route}: const bodySchema = z.object({ … });`);
  return new Function("z", `return ${m[1]};`)(z) as z.ZodType;
}

function answer(schema: z.ZodType, input: unknown): string | null {
  try {
    parseBody(schema, input);
    return null;
  } catch (e) {
    assert.ok(e instanceof InvalidBodyError, "a refusal is an InvalidBodyError");
    return e.message;
  }
}

test("the recording is zod 3.25.76's, for the five payment routes", () => {
  assert.equal(golden.recordedWith, "zod 3.25.76");
  assert.deepEqual(Object.keys(golden.cases).sort(), ["admin/cancel-membership", "create-donation-intent", "create-donation-subscription", "create-payment-intent", "create-subscription"]);
  // What the recording covers, route by route.
  for (const [route, cases] of Object.entries(golden.cases)) {
    const names = cases.map((c) => c.name);
    for (const kind of ["valid", "body null", "body an array", "body empty", "every field bad", "every field bad, keys reversed"]) assert.ok(names.includes(kind), `${route}: ${kind}`);
    assert.ok(names.some((n) => n.endsWith(": missing")), `${route}: a missing field`);
    assert.ok(names.some((n) => n.endsWith(": array")), `${route}: an array where something else belongs`);
  }
  const all = Object.values(golden.cases).flat().map((c) => c.error ?? "");
  for (const words of ["Required", "Expected string, received array", "String must contain at least 1 character(s)", "String must contain at most 100 character(s)", "Number must be greater than 0", "Expected integer, received float", "Invalid email", "\"validation\": \"regex\"", "Invalid enum value. Expected 'monthly' | 'quarterly', received 'yearly'", "Expected 'friday' | 'wednesday', received number", "Expected object, received null"]) {
    assert.ok(all.some((e) => e.includes(words)), `recorded: ${words}`);
  }
});

for (const [route, cases] of Object.entries(golden.cases)) {
  test(`${route}: every refusal is worded exactly as zod 3.25.76 worded it`, () => {
    const schema = routeSchema(route);
    for (const c of cases) assert.equal(answer(schema, c.input), c.error, `${route}, ${c.name}`);
  });
}

test("where zod 3 has no answer to copy, the nearest zod 3 words", () => {
  const cancel = routeSchema("admin/cancel-membership");
  const donation = routeSchema("create-donation-intent");
  const body = (amount: number) => ({ amount, firstName: "Ana", lastName: "Ngata", email: "ana@example.test" });
  // ±Infinity (JSON's 1e999): zod 3 took it as a number, zod 4 refuses it.
  assert.deepEqual(JSON.parse(answer(donation, body(Infinity))!), [{ code: "not_finite", message: "Number must be finite", path: ["amount"] }]);
  assert.deepEqual(JSON.parse(answer(cancel, { membershipId: -Infinity })!), [{ code: "not_finite", message: "Number must be finite", path: ["membershipId"] }]);
  // Integers beyond 2^53: zod 3's .int() took them, zod 4's doesn't.
  assert.deepEqual(JSON.parse(answer(cancel, { membershipId: 2 ** 60 })!), [{ code: "too_big", maximum: Number.MAX_SAFE_INTEGER, type: "number", inclusive: true, exact: false, message: `Number must be less than or equal to ${Number.MAX_SAFE_INTEGER}`, path: ["membershipId"] }]);
  // zod 4 stops at a failed .int(): one issue where zod 3 also said "greater than 0".
  assert.deepEqual(JSON.parse(answer(cancel, { membershipId: -1.5 })!), [{ code: "invalid_type", expected: "integer", received: "float", message: "Expected integer, received float", path: ["membershipId"] }]);
});

test("InvalidBodyError is not a z.ZodError, and a good body passes through parsed", () => {
  const schema = routeSchema("create-subscription");
  const data = parseBody(schema, { plan: "monthly", day: "friday", firstName: "Ana", lastName: "Ngata", email: "ana@example.test" });
  assert.deepEqual(data, { plan: "monthly", day: "friday", firstName: "Ana", lastName: "Ngata", email: "ana@example.test", phone: "", recurring: true });
  try {
    parseBody(schema, null);
    assert.fail("refused");
  } catch (e) {
    assert.ok(e instanceof InvalidBodyError && !(e instanceof z.ZodError));
  }
});
