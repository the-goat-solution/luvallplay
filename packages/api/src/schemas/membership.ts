// Membership self-service and casual booking (the website's Me).
import { z } from "zod";
import { dateKeySchema } from "./me.ts";

const tier = z.enum(["monthly", "quarterly"]);
/** The weekdays a membership can be for (as the club's payments are set up). */
const membershipDay = z.enum(["friday", "wednesday"]);
/** An ask to pay in cash (below: membership.cash). */
export const cashRequestSchema = z.object({
  id: z.number().int(),
  /** join: no membership yet; renew: the next period of a one-time membership. */
  kind: z.enum(["join", "renew"]),
  plan: tier,
  day: membershipDay,
  /** What to hand the club, in minor units of its currency. */
  amountCents: z.number().int(),
  createdAt: z.string(),
});
export const membershipStateResponse = z.object({
  membership: z.object({
    plan: tier,
    day: membershipDay,
    status: z.enum(["active", "ending", "upcoming", "past_due"]),
    periodStart: z.string().nullable(),
    periodEnd: z.string().nullable(),
    /** Renews by itself (a subscription), until turned off. */
    recurring: z.boolean(),
    cancelAtPeriodEnd: z.boolean(),
    /** How it was paid: "card", "cash", "bank_transfer". */
    method: z.string(),
    /** Plan and day changes and turning it off are possible (a card subscription). */
    manageable: z.boolean(),
    continuation: z.object({ plan: tier, periodStart: z.string().nullable(), periodEnd: z.string().nullable(), recurring: z.boolean() }).nullable(),
    daysLeft: z.number().int(),
  }).nullable(),
  /** Minor units of the club's currency. */
  prices: z.object({ monthly: z.number().int(), quarterly: z.number().int() }),
  days: z.array(membershipDay),
  /** Days the club has paused (no new memberships or changes to them). */
  pausedDays: z.array(z.string()),
  streak: z.number().int(),
  monthRank: z.number().int().nullable(),
  /** An ask to pay in cash, pending until the club confirms it received the cash (nothing is booked until then). */
  cashRequest: cashRequestSchema.nullable().optional(),
});
export const billingResponse = z.object({
  card: z.object({ brand: z.string(), last4: z.string(), expMonth: z.number().int(), expYear: z.number().int() }).nullable(),
  nextCharge: z.object({ date: z.string(), amountCents: z.number().int() }).nullable(),
  pendingChange: z.object({ plan: tier, day: membershipDay, from: z.string() }).nullable(),
  receipts: z.array(z.object({ date: z.string(), amountCents: z.number().int(), description: z.string(), url: z.string().nullable(), refunded: z.boolean() })),
});
const reason = z.string().min(1).max(60);
/** One membership change, as the website's /api/profile/membership/action. */
export const membershipActionRequest = z.discriminatedUnion("action", [
  z.object({ action: z.literal("change"), plan: tier, day: membershipDay, reason: reason.optional(), comment: z.string().max(1000).optional() }),
  z.object({ action: z.literal("cancel_change") }),
  z.object({ action: z.literal("cancel"), reason, comment: z.string().max(1000).optional() }),
  z.object({ action: z.literal("resume") }),
  z.object({ action: z.literal("renew"), plan: tier }),
  z.object({ action: z.literal("autorenew_setup") }),
  /** A past-due subscription: Stripe's hosted page for its open invoice. Nothing is taken from the client. */
  z.object({ action: z.literal("pay_overdue") }),
  z.object({ action: z.literal("autorenew_confirm"), plan: tier, setupIntentId: z.string().min(5).max(100) }),
]);
export const membershipActionResponse = z.object({
  ok: z.literal(true),
  /** change: when the new plan or day starts. */
  from: z.string().optional(),
  cleared: z.boolean().optional(),
  /** cancel: the last day. */
  endsOn: z.string().nullable().optional(),
  /** renew (a payment) and autorenew_setup (saving a card): confirm in the browser. */
  clientSecret: z.string().optional(),
  periodStart: z.string().optional(),
  periodEnd: z.string().optional(),
  /** pay_overdue: Stripe's hosted invoice page (409 nothing_to_pay when there is none). */
  url: z.string().url().optional(),
  /** renew: the price in major units, as the website shows it. */
  priceNzd: z.number().optional(),
});
export const portalResponse = z.object({ url: z.string().url() });
export const joinRequest = z.object({ plan: tier, day: membershipDay, recurring: z.boolean() });
export const paymentStartResponse = z.object({ clientSecret: z.string(), periodStart: z.string().nullable() });
export const bookRequest = z.object({ date: dateKeySchema });

// Paying in cash. A member asks to join, or to renew a one-time membership
// (with the same plan or another one: a plan change), paying the club in
// cash; it is pending, with no membership and no access, until an owner or
// admin confirms the cash was received (or rejects it). The member can
// withdraw it while it is pending.
export const cashAskRequest = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("join"), plan: tier, day: membershipDay }),
  z.object({ kind: z.literal("renew"), plan: tier }),
]);
export const cashAskResponse = z.object({ cashRequest: cashRequestSchema });
/** Owners and admins: the asks waiting for cash, oldest first (display names, never emails). */
export const cashRequestsResponse = z.object({
  requests: z.array(cashRequestSchema.extend({ name: z.string() })),
});
export const cashDecideRequest = z.object({ decision: z.enum(["confirm", "reject"]) });
