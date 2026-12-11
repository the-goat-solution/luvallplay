// An owner's or admin's decision on an ask to pay a membership in cash
// (lib/membership-cash/store.ts). Shared by the app's endpoint
// (membership.cashDecide) and the admin console's Members page.
//
// Confirming makes the membership exactly as the admin console's "add a cash
// member" does (app/admin/(console)/members/page.tsx addOfflineMember): the
// nearest play day with room is reserved (for a renewal, the first after the
// current membership ends), the payment is recorded in Stripe as an invoice
// paid out of band (so Stripe stays the one list of who paid; the invoice's
// metadata lets the webhook's backstop activate it too, guarded), the
// membership is activated, the confirmation email is sent, and the payment
// goes into the finance ledger as cash for the next cash deposit.
//
// The ask is claimed first (one statement), so two admins can't both confirm
// it. When the membership can't be made (no room left on the day, already a
// member, the payment record failed) the ask is put back to pending and the
// reason is answered: nothing is lost, and the admin can try again or reject.
import { clubClock } from "../club";
import { getClubToday } from "../dates";
import { activateMembershipByPaymentIntentId, assignAndReserveMembershipAccessStart, attachStripeIdToMembership, getActiveRenewalOf, listMemberMiniGameDates, releasePendingMembership } from "../db";
import { sendMembershipConfirmationEmail } from "../email";
import { clubMajor } from "../money";
import { reconcileOfflinePayment, recordOfflinePayment, type OfflinePaymentInput, type RecordedOfflinePayment } from "../offline-payment-stripe";
import { membershipDescription } from "../payments/membership";
import { claim, release, setMembership, type CashRequestRow, type Db, type Result } from "./store.ts";

export type DecideCode = "not_found" | "decided" | "sessions_full" | "already_member" | "already_renewed" | "invalid_date" | "not_one_time" | "payment_failed";

export type Decided = { request: CashRequestRow; confirmed: boolean; membershipId: number | null; periodStart: string | null };

export type DecideDeps = {
  /** Records the payment (Stripe's invoice paid out of band). Tests pass their own. */
  record?: (input: OfflinePaymentInput) => Promise<RecordedOfflinePayment>;
  /** Puts it in the finance ledger. Best effort. */
  reconcile?: (recorded: RecordedOfflinePayment) => Promise<unknown>;
  /** Sends the confirmation email (default true). */
  email?: boolean;
};

type Member = { email: string; firstName: string; lastName: string; phone: string | null };

export async function decideCash(db: Db, clubId: number, requestId: number, deciderId: number, decision: "confirm" | "reject", deps: DecideDeps = {}): Promise<Result<Decided, DecideCode>> {
  const claimed = await claim(db, clubId, requestId, deciderId, decision);
  if (!claimed.ok) return claimed;
  const req = claimed.value;
  if (decision === "reject") return { ok: true, value: { request: req, confirmed: false, membershipId: null, periodStart: null } };

  const fail = async (code: DecideCode): Promise<{ ok: false; code: DecideCode }> => {
    await release(db, clubId, requestId);
    return { ok: false, code };
  };

  const p = (await db.query(`SELECT email, first_name, last_name, phone FROM players WHERE id = $1 AND deleted_at IS NULL`, [req.playerId])).rows[0];
  if (!p) return fail("not_found");
  const member: Member = { email: String(p.email), firstName: String(p.first_name ?? ""), lastName: String(p.last_name ?? ""), phone: (p.phone as string | null) ?? null };

  let renewalOf: { membershipId: number; periodEnd: string } | undefined;
  if (req.kind === "renew" && req.renewalOf !== null) {
    const m = (await db.query(`SELECT id, period_end::text AS period_end, recurring FROM memberships WHERE id = $1 AND tenant_id = $2`, [req.renewalOf, clubId])).rows[0];
    // Still a one-time membership with an end (one that has ended since is fine: the renewal starts on the nearest day).
    if (!m || m.recurring === true || !m.period_end) return fail("not_one_time");
    if (await getActiveRenewalOf(req.renewalOf)) return fail("already_renewed");
    renewalOf = { membershipId: req.renewalOf, periodEnd: String(m.period_end) };
  }

  const assignment = await assignAndReserveMembershipAccessStart(req.plan, req.day, { ...member, recurring: false }, undefined, renewalOf);
  if (assignment.blocked) return fail(assignment.reason === "already_member" ? (renewalOf ? "already_renewed" : "already_member") : assignment.reason);

  let recorded: RecordedOfflinePayment;
  try {
    recorded = await (deps.record ?? recordOfflinePayment)({
      method: "cash",
      ...member,
      phone: member.phone ?? "",
      amountCents: req.amountCents,
      description: await membershipDescription(req.plan, req.day, renewalOf ? "renewal" : undefined),
      metadata: {
        type: "membership",
        plan: req.plan,
        day: req.day,
        firstName: member.firstName,
        lastName: member.lastName,
        email: member.email,
        phone: member.phone ?? "",
        membershipId: String(assignment.membershipId),
        cashRequestId: String(req.id),
        ...(renewalOf ? { renewalOf: String(renewalOf.membershipId) } : {}),
      },
      customerMetadata: { plan: req.plan, day: req.day },
    });
  } catch (e) {
    // Nothing was paid: give the reserved place back now, not after the hold time.
    console.error("[membership-cash] recording the cash payment failed:", e instanceof Error ? e.message : "unknown error");
    await releasePendingMembership(assignment.membershipId).catch(() => undefined);
    return fail("payment_failed");
  }

  await attachStripeIdToMembership(assignment.membershipId, { stripePaymentIntentId: recorded.paymentRef });
  // Guarded (status not already active), so the webhook's backstop for the same invoice can't do it twice.
  const activated = await activateMembershipByPaymentIntentId(recorded.paymentRef);
  await setMembership(db, clubId, requestId, assignment.membershipId);

  if (activated?.periodStart && activated.periodEnd && deps.email !== false) {
    const { dateKey: today } = getClubToday(new Date(), await clubClock());
    await sendMembershipConfirmationEmail(activated.email, {
      firstName: activated.name,
      plan: activated.plan,
      day: activated.day,
      priceNzd: clubMajor(req.amountCents),
      recurring: false,
      periodStart: activated.periodStart,
      periodEnd: activated.periodEnd,
      delayed: activated.periodStart > today,
      renewal: Boolean(renewalOf),
      miniGameDates: await listMemberMiniGameDates(activated.day, activated.periodStart, activated.periodEnd).catch(() => []),
    }).catch((e) => console.error("[membership-cash] confirmation email failed:", e instanceof Error ? e.message : "unknown error"));
  }
  await (deps.reconcile ?? ((r: RecordedOfflinePayment) => reconcileOfflinePayment(r, "cash")))(recorded);

  return { ok: true, value: { request: req, confirmed: true, membershipId: assignment.membershipId, periodStart: assignment.periodStart } };
}
