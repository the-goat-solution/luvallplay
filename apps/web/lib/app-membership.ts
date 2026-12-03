// The players' app membership self-service and casual booking
// (/api/v1/app/clubs/{club}/membership…, /me/book). Every change is the
// website's own function (lib/membership-self-service.ts, lib/stripe.ts,
// lib/db.ts). Joining and booking are the same code as the website's routes
// (app/api/create-subscription and app/api/create-payment-intent):
// lib/payments/membership.ts.
import { revalidatePath } from "next/cache";
import type { BodyOf, ResponseOf } from "@luvallplay/api/contract";
import { appReturnOrigin } from "./app-api";
import type { ClubConfig } from "./club-config";
import { clubPrices, membershipStatus } from "./app-me";
import { clubClock } from "./club";
import { CASUAL_PRICE_CENTS } from "./constants";
import { getActiveRenewalOf, getAvailableSpots, isRegistrationLocked } from "./db";
import { getClubToday } from "./dates";
import { getPausedDays, isDayPaused, isSessionDatePaused } from "./day-requests";
import { getSiteUrl } from "./email-layout";
import {
  SelfServiceError,
  cancelAtPeriodEnd,
  cancelPendingChange,
  cardUpdatePortalUrl,
  confirmAutoRenewFromOneTime,
  createAutoRenewSetup,
  getBilling,
  getCurrentMembership,
  playDaysLeft,
  recordFeedback,
  resumeMembership,
  scheduleChangeAtRenewal,
  payOverdueUrl,
  startOneTimeRenewal,
} from "./membership-self-service";
import { createCasualPayment, joinMembership as join, oneTimeMembershipPriceCents } from "./payments/membership";
import type { Player } from "./player-db";
import { assertSessionBookable } from "./security";
import { getQuickStats } from "./stats-db";
import { isClubAdmin } from "@luvallplay/auth";
import { after } from "next/server";
import { getAccess } from "./admin-roles";
import { clubIdOf } from "./app-club-moderation";
import { sql } from "./database";
import { clubMoney } from "./money";
import { weekdayName } from "./club-brand";
import { sendAdminAlertEmail } from "./player-email";
import { adminViewOf, ask as askCash, listPending, pendingFor, publicOf, withdraw as withdrawCash } from "./membership-cash/store.ts";
import { decideCash, type DecideDeps } from "./membership-cash/confirm.ts";
import { tellAboutCash, type CashEvent } from "./membership-cash/notify.ts";

type Fail = { ok: false; status: number; code: string };
const fail = (status: number, code: string): Fail => ({ ok: false, status, code });
const DAYS = ["friday", "wednesday"] as const;

/** Tells the people a cash or membership event concerns, after the answer is sent (nobody waits for it). */
function tellLater(event: CashEvent): void {
  if (!process.env.POSTGRES_URL) return;
  const work = () => tellAboutCash(sql, event).then(() => undefined);
  try {
    after(work);
  } catch {
    // outside a request
    void work();
  }
}

/** The member's open ask to pay cash in this club (null without one, or before migration 0052). */
async function cashRequestOf(player: Player, club: ClubConfig) {
  if (!process.env.POSTGRES_URL) return null;
  const clubId = await clubIdOf(club);
  if (clubId === null) return null;
  const r = await pendingFor(sql, clubId, player.id);
  return r ? publicOf(r) : null;
}

export async function membershipState(player: Player, club: ClubConfig): Promise<ResponseOf<"membership.state">> {
  const [m, paused, quick, clock, cashRequest] = await Promise.all([getCurrentMembership(player.email), getPausedDays(), getQuickStats(player), clubClock(), cashRequestOf(player, club)]);
  const today = getClubToday(new Date(), clock).dateKey;
  const prices = clubPrices();
  return {
    membership: m
      ? {
          plan: m.plan,
          day: m.day,
          status: membershipStatus(m, today),
          periodStart: m.periodStart,
          periodEnd: m.periodEnd,
          recurring: m.recurring,
          cancelAtPeriodEnd: m.cancelAtPeriodEnd,
          method: m.method,
          manageable: m.recurring && !m.cancelAtPeriodEnd && Boolean(m.stripeSubscriptionId),
          continuation: m.continuation,
          daysLeft: await playDaysLeft(m),
        }
      : null,
    prices: { monthly: prices.monthly, quarterly: prices.quarterly },
    days: DAYS.filter((d) => club.memberships.days.includes(d)),
    pausedDays: paused,
    streak: quick.streak,
    monthRank: quick.monthRank,
    cashRequest,
  };
}

/**
 * Ask to pay in cash: to join, or to renew a one-time membership (the same
 * plan or another: a plan change). Nothing is booked until an owner or admin
 * confirms the cash was received (lib/membership-cash). The club's owners and
 * admins are told (in the app, and the club's admin email address).
 */
export async function askToPayCash(player: Player, club: ClubConfig, body: BodyOf<"membership.cash">): Promise<ResponseOf<"membership.cash"> | Fail> {
  const clubId = await clubIdOf(club);
  if (clubId === null) return fail(404, "not_found");
  const m = await getCurrentMembership(player.email);
  let input: Parameters<typeof askCash>[3];
  if (body.kind === "join") {
    if (m) return fail(409, "already_member");
    if (!club.memberships.days.includes(body.day)) return fail(400, "bad_day");
    if (await isDayPaused(body.day)) return fail(409, "day_paused");
    input = { kind: "join", plan: body.plan, day: body.day, amountCents: oneTimeMembershipPriceCents(body.plan) };
  } else {
    if (!m) return fail(404, "no_membership");
    if (m.recurring || !m.periodEnd) return fail(409, "not_one_time");
    if (await getActiveRenewalOf(m.id)) return fail(409, "already_renewed");
    input = { kind: "renew", plan: body.plan, day: m.day, amountCents: oneTimeMembershipPriceCents(body.plan), renewalOf: m.id };
  }
  const r = await askCash(sql, clubId, player.id, input);
  if (!r.ok) return fail(409, r.code);
  tellLater({ type: "asked", requestId: r.value.id, clubId, clubName: club.name, actorId: player.id, money: clubMoney });
  // The club's admin email, as a member cancelling already does (lib/membership-self-service.ts).
  const plan = input.plan === "quarterly" ? "Quarterly" : "Monthly";
  const day = weekdayName(input.day);
  void sendAdminAlertEmail({
    subject: `Cash membership to confirm: ${player.firstName} ${player.lastName}`,
    heading: input.kind === "renew" ? "A member will renew in cash" : "A new member will pay in cash",
    lines: [
      `${player.firstName} ${player.lastName} (${player.email}) — ${plan}, ${day}: ${clubMoney(input.amountCents)} in cash.`,
      "Nothing is booked until you confirm you have the cash. Confirm or reject it on the Members page.",
    ],
    cta: { label: "Open Members", path: "/admin/members#cash" },
  }).catch((e) => console.error("[membership-cash] admin email failed:", e instanceof Error ? e.message : "unknown error"));
  return { cashRequest: publicOf(r.value) };
}

/** Takes back the member's own open ask (nothing was paid). */
export async function withdrawCashAsk(player: Player, club: ClubConfig): Promise<{ ok: true } | Fail> {
  const clubId = await clubIdOf(club);
  if (clubId === null) return fail(404, "not_found");
  const r = await withdrawCash(sql, clubId, player.id);
  return r.ok ? { ok: true } : fail(404, r.code);
}

/** Owners and admins of this club (a platform admin counts), checked on the server for every read and write. */
async function managingClubId(player: Player, club: ClubConfig): Promise<number | Fail> {
  const clubId = await clubIdOf(club);
  if (clubId === null) return fail(404, "not_found");
  const access = await getAccess(sql, player.id, player.email);
  return isClubAdmin(access) ? clubId : fail(403, "forbidden");
}

export async function cashAsksFor(player: Player, club: ClubConfig): Promise<ResponseOf<"membership.cashRequests"> | Fail> {
  const clubId = await managingClubId(player, club);
  if (typeof clubId !== "number") return clubId;
  return adminViewOf(await listPending(sql, clubId));
}

const DECIDE_STATUS: Record<string, number> = { not_found: 404 };

/** An owner's or admin's decision: confirm the cash was received (the membership is made) or reject it. */
export async function decideCashAsk(player: Player, club: ClubConfig, id: number, body: BodyOf<"membership.cashDecide">, deps: DecideDeps = {}): Promise<ResponseOf<"membership.cashDecide"> | Fail> {
  const clubId = await managingClubId(player, club);
  if (typeof clubId !== "number") return clubId;
  const r = await decideCash(sql, clubId, id, player.id, body.decision, deps);
  if (!r.ok) return fail(DECIDE_STATUS[r.code] ?? 409, r.code);
  tellLater({ type: "decided", requestId: id, clubId, clubName: club.name, actorId: player.id, confirmed: r.value.confirmed, periodStart: r.value.periodStart });
  return adminViewOf(await listPending(sql, clubId));
}

export async function billingFor(player: Player) {
  return getBilling(player, await getCurrentMembership(player.email));
}

/**
 * One change, as the website's /api/profile/membership/action. A plan or day
 * change, turning auto-renew off and resuming it are also told to the club's
 * owners and admins (Inbox only), when the club is known.
 */
export async function membershipAction(player: Player, body: BodyOf<"membership.action">, club?: ClubConfig): Promise<({ ok: true } & Record<string, unknown>) | Fail> {
  try {
    if (body.action === "autorenew_setup") return { ok: true, ...(await createAutoRenewSetup(player)) };
    const m = await getCurrentMembership(player.email);
    if (!m) return fail(404, "no_membership");
    let result: Record<string, unknown> = {};
    switch (body.action) {
      case "change":
        // A downgrade goes through the extra steps, with a reason.
        if (m.plan === "quarterly" && body.plan === "monthly") {
          if (!body.reason) return fail(400, "reason_required");
          await recordFeedback(player.id, m.id, "downgrade", body.reason, body.comment ?? null);
        }
        result = await scheduleChangeAtRenewal(m, body.plan, body.day);
        break;
      case "cancel_change":
        await cancelPendingChange(m);
        break;
      case "cancel":
        result = { endsOn: await cancelAtPeriodEnd(player, m, body.reason, body.comment ?? null) };
        break;
      case "resume":
        await resumeMembership(m);
        break;
      case "renew":
        result = await startOneTimeRenewal(player, m, body.plan);
        break;
      case "pay_overdue":
        result = { url: await payOverdueUrl(player, m) };
        break;
      case "autorenew_confirm":
        result = await confirmAutoRenewFromOneTime(player, m, body.plan, body.setupIntentId);
        break;
    }
    try {
      revalidatePath("/profile");
    } catch {
      // Outside a request (tests).
    }
    if (club && (body.action === "change" || body.action === "cancel" || body.action === "resume") && !("cleared" in result)) {
      const clubId = await clubIdOf(club);
      if (clubId !== null) {
        const from = body.action === "cancel" ? ((result.endsOn as string | null) ?? m.periodEnd) : body.action === "change" ? ((result.from as string | undefined) ?? null) : null;
        tellLater({
          type: "changed",
          clubId,
          clubName: club.name,
          actorId: player.id,
          change: body.action,
          plan: body.action === "change" ? body.plan : m.plan,
          day: body.action === "change" ? body.day : m.day,
          from,
        });
      }
    }
    return { ok: true, ...result };
  } catch (err) {
    if (err instanceof SelfServiceError) return fail(409, err.code);
    throw err;
  }
}

/** Stripe's page for updating the card, returning to the app (when called from it) or the website. */
export async function portalUrl(player: Player, request: Request): Promise<string> {
  const origin = appReturnOrigin(request.headers.get("origin"));
  const back = origin ? `${origin}/membership?card=updated` : `${getSiteUrl()}/profile?card=updated`;
  return cardUpdatePortalUrl(player, back);
}

/** Joining, exactly as the website's /api/create-subscription: the one membership path (lib/payments/membership.ts). */
export async function joinMembership(player: Player, body: BodyOf<"membership.join">): Promise<{ ok: true; clientSecret: string; periodStart: string } | Fail> {
  const result = await join({ email: player.email, firstName: player.firstName, lastName: player.lastName, phone: player.phone ?? "" }, { plan: body.plan, day: body.day, recurring: body.recurring });
  if (result.ok) return { ok: true, clientSecret: result.clientSecret, periodStart: result.periodStart };
  return result.kind === "no_payment" ? fail(500, "failed") : fail(409, result.reason);
}

/** A casual spot, as the website's /api/create-payment-intent for a signed-in player; the webhook books it once paid. */
export async function bookCasual(player: Player, date: string): Promise<{ ok: true; clientSecret: string; periodStart: null } | Fail> {
  try {
    await assertSessionBookable(date);
  } catch {
    return fail(409, "not_bookable");
  }
  if (await isSessionDatePaused(date)) return fail(409, "day_paused");
  if (await isRegistrationLocked(date)) return fail(409, "locked");
  if ((await getAvailableSpots(date)) <= 0) return fail(409, "full");
  const payment = await createCasualPayment({ sessionDate: date, firstName: player.firstName, lastName: player.lastName, email: player.email, phone: player.phone ?? "", amount: CASUAL_PRICE_CENTS });
  if (!payment.clientSecret) return fail(500, "failed");
  return { ok: true, clientSecret: payment.clientSecret, periodStart: null };
}
