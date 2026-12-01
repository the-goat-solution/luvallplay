// "Pay the overdue bill": the hosted page of a past-due membership's own
// open invoice (membership-self-service.payOverdueUrl). Read-only; the URL
// is always Stripe's, never the client's.
import { test } from "node:test";
import assert from "node:assert/strict";
import Stripe from "stripe";

process.env.STRIPE_SECRET_KEY = "sk_test_overdue";
delete process.env.POSTGRES_URL;

const selfService = await import("../lib/membership-self-service.ts");
const { setPaymentsProvider } = await import("../lib/payments/index.ts");
const { stripeProvider } = await import("../lib/payments/stripe-provider.ts");

type Invoice = { id: string; status: string; customer: string; subscription: string; hosted_invoice_url: string | null };

/** `subCustomer`: the customer the subscription belongs to. */
function stubStripe(invoices: Invoice[], subCustomer = "cus_a") {
  const calls: unknown[][] = [];
  const client = {
    invoices: {
      list: async (params: { subscription: string; status: string; limit: number }) => {
        calls.push([params]);
        return { data: invoices.filter((i) => i.subscription === params.subscription && i.status === params.status) };
      },
    },
    subscriptions: { retrieve: async (id: string) => ({ id, customer: subCustomer }) },
  } as unknown as Stripe;
  setPaymentsProvider(stripeProvider(() => client, () => undefined, () => true));
  return calls;
}

const player = { id: 1, email: "a@example.com", firstName: "A", lastName: "B", phone: null, stripeCustomerId: "cus_a" } as never;
const member = (over: Record<string, unknown> = {}) =>
  ({ id: 5, plan: "monthly", day: "friday", status: "past_due", periodStart: "2026-10-01", periodEnd: "2026-10-28", recurring: true, cancelAtPeriodEnd: false, method: "card", stripeSubscriptionId: "sub_a", continuation: null, ...over }) as never;
const open: Invoice = { id: "in_1", status: "open", customer: "cus_a", subscription: "sub_a", hosted_invoice_url: "https://invoice.stripe.com/i/acct/in_1" };

/** Silences and records the mismatch log. */
function quietWarn() {
  const lines: string[] = [];
  const original = console.warn;
  console.warn = (...a: unknown[]) => void lines.push(a.join(" "));
  return { lines, restore: () => void (console.warn = original) };
}

test("own past-due membership with an open invoice: Stripe's hosted url, asked for the open invoices of that subscription only", async () => {
  const calls = stubStripe([open]);
  assert.equal(await selfService.payOverdueUrl(player, member()), open.hosted_invoice_url);
  assert.deepEqual(calls, [[{ subscription: "sub_a", status: "open", limit: 1 }]]);
});

test("paid or no open invoice: nothing_to_pay", async () => {
  stubStripe([{ ...open, status: "paid" }]);
  await assert.rejects(selfService.payOverdueUrl(player, member()), { code: "nothing_to_pay" });
  stubStripe([]);
  await assert.rejects(selfService.payOverdueUrl(player, member()), { code: "nothing_to_pay" });
  stubStripe([{ ...open, hosted_invoice_url: null }]);
  await assert.rejects(selfService.payOverdueUrl(player, member()), { code: "nothing_to_pay" });
});

test("a player whose saved customer differs from the subscription's (after a merge) still gets their bill", async () => {
  stubStripe([{ ...open, customer: "cus_old" }], "cus_old");
  assert.equal(await selfService.payOverdueUrl(player, member()), open.hosted_invoice_url);
});

test("an invoice of another customer than the subscription's: contact_club, logged with ids only", async () => {
  stubStripe([{ ...open, customer: "cus_other" }]);
  const w = quietWarn();
  try {
    await assert.rejects(selfService.payOverdueUrl(player, member()), { code: "contact_club" });
    assert.equal(w.lines.length, 1);
    assert.match(w.lines[0], /player 1, membership 5, subscription sub_a/);
    assert.doesNotMatch(w.lines[0], /example\.com/);
  } finally {
    w.restore();
  }
});

test("a page that isn't Stripe's invoice page is never returned", async () => {
  const w = quietWarn();
  try {
    for (const url of ["https://evil.example.com/i/1", "http://invoice.stripe.com/i/1", "https://invoice.stripe.com.evil.com/i/1", "javascript:alert(1)"]) {
      stubStripe([{ ...open, hosted_invoice_url: url }]);
      await assert.rejects(selfService.payOverdueUrl(player, member()), { code: "contact_club" }, url);
    }
  } finally {
    w.restore();
  }
});

test("not past due, one-time or without a subscription: nothing_to_pay, and Stripe is not asked", async () => {
  const calls = stubStripe([open]);
  for (const m of [member({ status: "active" }), member({ recurring: false }), member({ stripeSubscriptionId: null })]) {
    await assert.rejects(selfService.payOverdueUrl(player, m), { code: "nothing_to_pay" });
  }
  assert.equal(calls.length, 0);
});
