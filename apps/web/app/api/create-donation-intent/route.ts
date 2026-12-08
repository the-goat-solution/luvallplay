import { NextResponse } from "next/server";
import { z } from "zod";
import { parseBody } from "@/lib/zod3-issues";
import { clubConfig } from "@/lib/club";
import { payments } from "@/lib/payments";
import { checkRateLimit, getClientIp } from "@/lib/security";
import { formatMoney, roundToMinor } from "@/lib/money";

const bodySchema = z.object({
  amount: z.number().positive(),
  firstName: z.string().min(1).max(100),
  lastName: z.string().min(1).max(100),
  email: z.string().email().max(200),
  phone: z.string().max(30).optional(),
});

export async function POST(request: Request) {
  const ip = getClientIp(request);
  if (!checkRateLimit(`don:${ip}`, 10)) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  try {
    const body = parseBody(bodySchema, await request.json());
    const club = await clubConfig();
    const amountCents = roundToMinor(body.amount, club.currency);
    // The club's donation limits (Phase 3 step 4: settings, not constants).
    const { minAmount, maxAmount } = club.donations;
    if (amountCents < minAmount || amountCents > maxAmount) {
      return NextResponse.json(
        {
          error: `Amount must be between ${formatMoney(minAmount, club.currency, { trimZeros: true })} and ${formatMoney(maxAmount, club.currency, { trimZeros: true, code: true })}`,
        },
        { status: 400 },
      );
    }

    const payment = await payments().createPayment({
      amount: amountCents,
      currency: club.currency,
      metadata: {
        type: "donation",
        firstName: body.firstName,
        lastName: body.lastName,
        email: body.email,
        phone: body.phone ?? "",
      },
      receiptEmail: body.email,
      description: "Donation — Three Wolves Badminton Club",
      idempotencyKey: `donation-${body.email}-${amountCents}-${Date.now()}`,
    });

    if (!payment.clientSecret) {
      return NextResponse.json({ error: "Failed to create payment" }, { status: 500 });
    }

    return NextResponse.json({ clientSecret: payment.clientSecret });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Invalid request";
    const status = message.includes("STRIPE") ? 503 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
