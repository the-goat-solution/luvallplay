import { eq, sql } from "drizzle-orm";
import { orm, schema } from "../database.ts";

const { memberships } = schema;

/**
 * Mirrors a membership subscription's status (and cancel flag) from Stripe.
 *
 * One exception: a membership still waiting for its first payment ('pending')
 * is never made 'active' here. On a new subscription Stripe's "subscription
 * updated (active)" can arrive before "invoice paid". If this activated the
 * row, the invoice handler's guarded activation (activateMembershipBySubscriptionId)
 * would find nothing left to do, and the account link, the "Membership
 * confirmed" notice and the confirmation email would all be skipped. The
 * invoice activates it; every other change (and the cancel flag) is mirrored
 * as it comes.
 */
export async function setMembershipStatusBySubscription(stripeSubscriptionId: string, status: string, cancelAtPeriodEnd?: boolean): Promise<void> {
  const newStatus = status === "active" ? sql<string>`CASE WHEN ${memberships.status} = 'pending' THEN ${memberships.status} ELSE ${status} END` : status;
  await orm()
    .update(memberships)
    .set(cancelAtPeriodEnd === undefined ? { status: newStatus } : { status: newStatus, cancel_at_period_end: cancelAtPeriodEnd })
    .where(eq(memberships.stripe_subscription_id, stripeSubscriptionId));
}
