import { NextResponse } from "next/server";
import { z } from "zod";
import {
  closePlayDaySession,
  countLiveBookingsOnDate,
  getPlayDaySession,
  hasLaterMembership,
  listMembershipsAffectedByClosure,
  recordFreeDays,
} from "@/lib/db";
import { clubClock } from "@/lib/club";
import { getClubToday } from "@/lib/dates";
import { DOW_TO_WEEKDAY } from "@/lib/constants";
import { addFreeDaysBeforeNextCharge } from "@/lib/stripe";
import { checkRateLimit, getClientIp, isAdminRequest } from "@/lib/security";
import { auditedRoute } from "@/lib/admin-audit";

export const runtime = "nodejs";

// A closed play day is made up with one more week, i.e. one more play day on
// the member's own weekday.
const EXTRA_DAYS = 7;

const bodySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  // Default true: look first, then send the same request with dryRun false.
  dryRun: z.boolean().default(true),
  // After a partial failure: members already given their extra week.
  skipMembershipIds: z.array(z.number().int().positive()).default([]),
});

type Outcome = { id: number; name: string; result: "extended" | "skipped" | "failed"; reason?: string };

// The venue is shut on `date`: every active member of that weekday whose
// access covers it gets 7 more days (a one-time membership's end date moves;
// a subscription's next charge is pushed back 7 days, as for a quarterly free
// month), and the date stops being a play day. Casual bookings are counted,
// not refunded: someone has to do that by hand. The calendar event must be
// deleted first (the sync would not bring the date back, but the site would
// still show the old event).
export const POST = auditedRoute("membership.play_day_closure", async function POST(request: Request) {
  if (!(await isAdminRequest(request))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!checkRateLimit(`admin-close-play-day:${getClientIp(request)}`, 10)) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }
  if (!process.env.POSTGRES_URL) {
    return NextResponse.json({ error: "Database is not configured" }, { status: 503 });
  }

  let body: z.infer<typeof bodySchema>;
  try {
    body = bodySchema.parse(await request.json());
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const parsed = new Date(`${body.date}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== body.date) {
    return NextResponse.json({ error: "Not a real date" }, { status: 400 });
  }
  const today = getClubToday(new Date(), await clubClock()).dateKey;
  if (body.date < today) {
    return NextResponse.json({ error: "That play day has already happened." }, { status: 400 });
  }
  // Closing twice must not give the week twice: once closed, it is no play day.
  if (!(await getPlayDaySession(body.date))) {
    return NextResponse.json({ error: "That date is not an open play day (already closed, or never one)." }, { status: 409 });
  }

  const day = DOW_TO_WEEKDAY[parsed.getUTCDay()];
  const skip = new Set(body.skipMembershipIds);
  const members = (await listMembershipsAffectedByClosure(body.date, day)).filter((m) => !skip.has(m.id));
  const bookings = await countLiveBookingsOnDate(body.date);

  if (body.dryRun) {
    return NextResponse.json({
      ok: true,
      dryRun: true,
      date: body.date,
      day,
      extraDays: EXTRA_DAYS,
      casualBookingsToRefund: bookings,
      members: members.map((m) => ({ id: m.id, name: m.name, plan: m.plan, recurring: m.recurring, periodEnd: m.periodEnd, cancelAtPeriodEnd: m.cancelAtPeriodEnd })),
    });
  }

  const outcomes: Outcome[] = [];
  for (const m of members) {
    try {
      if (!m.recurring) {
        if (!m.periodEnd || (await hasLaterMembership(m))) {
          outcomes.push({ id: m.id, name: m.name, result: "skipped", reason: "already renewed: give the week on the newer membership by hand" });
          continue;
        }
        await recordFreeDays(m.id, EXTRA_DAYS, true);
      } else if (!m.stripeSubscriptionId) {
        outcomes.push({ id: m.id, name: m.name, result: "skipped", reason: "no Stripe subscription to adjust" });
        continue;
      } else if (m.cancelAtPeriodEnd) {
        outcomes.push({ id: m.id, name: m.name, result: "skipped", reason: "set to cancel at period end: extend by hand" });
        continue;
      } else {
        await addFreeDaysBeforeNextCharge(m.stripeSubscriptionId, EXTRA_DAYS);
        await recordFreeDays(m.id, EXTRA_DAYS, true);
      }
      outcomes.push({ id: m.id, name: m.name, result: "extended" });
    } catch (e) {
      outcomes.push({ id: m.id, name: m.name, result: "failed", reason: e instanceof Error ? e.message : "Could not reach Stripe" });
    }
  }

  const failed = outcomes.filter((o) => o.result === "failed");
  // Leave the day open while anything failed, so the same request can be
  // sent again with skipMembershipIds set to the ones already done.
  const closed = failed.length === 0 ? await closePlayDaySession(body.date) : false;
  const body2 = {
    ok: failed.length === 0,
    dryRun: false,
    date: body.date,
    closed,
    casualBookingsToRefund: bookings,
    extended: outcomes.filter((o) => o.result === "extended").map((o) => o.id),
    outcomes,
  };
  return NextResponse.json(body2, { status: failed.length ? 502 : 200 });
}, { stepUp: true });
