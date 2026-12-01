// What the membership screen offers for a membership, as one pure answer.
// "pay_overdue" opens Stripe's own invoice page for a past-due subscription
// (membership.action pay_overdue); "renew" is the one-time membership's
// renew / turn on auto-renew pair; "resume" undoes turning off.
import type { Member } from "./data.ts";

export type ActionInput = Pick<Member, "status" | "recurring" | "cancelAtPeriodEnd" | "method" | "continuation" | "periodEnd">;
export type MembershipAction = "pay_overdue" | "renew" | "resume" | "none";

export function membershipAction(m: ActionInput): { action: MembershipAction; updateCard: boolean } {
  // Past due is a subscription's unpaid invoice; cash and bank transfer have none.
  // "Update card" (the card portal) stays with it, as for any subscription, card on file or not.
  if (m.status === "past_due") {
    return m.recurring && m.method !== "cash" && m.method !== "bank_transfer" ? { action: "pay_overdue", updateCard: true } : { action: "none", updateCard: false };
  }
  if (m.cancelAtPeriodEnd) return { action: "resume", updateCard: false };
  // A one-time membership (cash and bank transfer included) can be paid for again by card.
  if (!m.recurring && !m.continuation && m.periodEnd) return { action: "renew", updateCard: false };
  return { action: "none", updateCard: false };
}
