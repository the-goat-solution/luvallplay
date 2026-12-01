// Unit U17 (8.8): the contract step of migration 0002. Pricing plans come from
// the database only; Sanity is no longer a source of prices or Stripe price ids.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

test("getPricingPlans does not read Sanity", () => {
  const src = read("../lib/business-config.ts");
  assert.ok(!/sanity-queries/.test(src), "business-config.ts must not import sanity-queries");
  assert.ok(!/fetchPricingPlans/.test(src));
});

test("the Sanity pricing query is gone", () => {
  assert.ok(!/fetchPricingPlans|_type == "pricingPlan"/.test(read("../lib/sanity-queries.ts")));
});

test("with no database, getPricingPlans says 'none' and the site shows its built-in prices", async () => {
  const saved = process.env.POSTGRES_URL;
  delete process.env.POSTGRES_URL;
  try {
    const { getPricingPlans } = await import("../lib/business-config.ts");
    assert.equal(await getPricingPlans(), null);
  } finally {
    if (saved !== undefined) process.env.POSTGRES_URL = saved;
  }
});
