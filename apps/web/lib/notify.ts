import { meteredResend } from "./usage-hooks";
import { Resend } from "resend";
import { capturingResend, sideEffectAllowed } from "./side-effects.ts";
import { heading, paragraph, renderEmailLayout, withDisplayName } from "./email-layout";

let resend: Resend | null = null;

export function getResend(): Resend {
  if (!process.env.RESEND_API_KEY) {
    throw new Error("RESEND_API_KEY is not configured");
  }
  // Outside production every email is captured, never sent (lib/side-effects.ts).
  if (!sideEffectAllowed("email")) return capturingResend() as unknown as Resend;
  if (!resend) {
    resend = meteredResend(new Resend(process.env.RESEND_API_KEY));
  }
  return resend;
}

export async function sendHeadcountAlertEmail(input: {
  date: string;
  state: "under" | "over";
  total: number;
  casual: number;
  members: number;
}): Promise<void> {
  const to = (process.env.ALERT_ADMIN_EMAILS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (to.length === 0) return;

  const subject =
    input.state === "under"
      ? `Low headcount for ${input.date} (${input.total}/8-12)`
      : `High headcount for ${input.date} (${input.total}/8-12)`;

  const action =
    input.state === "under"
      ? "Below the comfortable 8-12 range — consider recruiting more players."
      : "Above the comfortable 8-12 range — consider booking an additional court (pending availability).";

  const bodyHtml = `
    ${heading(subject)}
    ${paragraph(`Session <strong>${input.date}</strong>: <strong>${input.total}</strong> total players (${input.casual} casual + ${input.members} active members).`)}
    ${paragraph(action)}
  `;
  const text = `Session ${input.date}: ${input.total} total players (${input.casual} casual + ${input.members} active members).\n\n${action}`;

  // From the deployment's verified sending address, like every other email.
  // It used to come from its own setting, which production had set to
  // Resend's sandbox sender (onboarding@ on its test domain): Resend refused every
  // alert with validation_error (production, Dec 2026).
  const from = process.env.EMAIL_FROM?.trim();
  if (!from) throw new Error("EMAIL_FROM is not configured");
  const resend = getResend();
  const result = await resend.emails.send({
    from: withDisplayName(from),
    to,
    subject,
    html: renderEmailLayout({ title: subject, bodyHtml }),
    text,
  });
  // Resend answers a refused email with `error` instead of throwing. The
  // caller (the headcount cron) only records the alert as sent when this
  // returns, so a refusal has to reach it as an error.
  if (result?.error) {
    throw new Error(`Headcount alert email not sent: ${resendErrorText(result.error)}`);
  }
}

/** Resend's refusal, as its name and message, with any email address hidden. */
export function resendErrorText(error: { name?: string; message?: string } | null | undefined): string {
  const name = error?.name ?? "error";
  const message = (error?.message ?? "").replace(/[^\s<>()"',;:]+@[^\s<>()"',;:]+/g, "[address]").slice(0, 300);
  return message ? `${name}: ${message}` : name;
}
