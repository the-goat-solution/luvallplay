// The platform moderators' own emails (Social plan, Task 7): a serious
// report has been filed, a report is three quarters of the way to its
// deadline, an overdue club report has moved to the platform's queue.
//
// Rules of this file:
// - They go to PLATFORM_MODERATOR_EMAILS only: Luvallplay's moderators,
//   a setting of the deployment. Never to a club's ALERT_ADMIN_EMAILS (the
//   club's admin alert goes to one club's inbox, whoever the report is
//   about), and with no address set nothing is sent: there is no fallback.
// - An email names reports by number, with the reason and the deadline,
//   and links to the platform's queue. Never the content, the reporter's
//   words, a person or a club's name.
// - Sent with the app's email sender (lib/email.ts), so outside production
//   it is captured and never leaves (lib/side-effects.ts).
import type { ReportReason } from "@luvallplay/core/social";
import { getResend } from "../email";
import { ctaButton, escapeHtml, getSiteUrl, heading, paragraph, renderEmailLayout, withDisplayName } from "../email-layout";

type Env = Record<string, string | undefined>;

/** One report as an email names it. */
export type AlertedReport = { id: number; reason: ReportReason; dueAt: string };

/** What one email is about. Any list may be empty; with all three empty nothing is sent. */
export type ModerationAlert = {
  /** Serious reports just filed. */
  serious: AlertedReport[];
  /** Reports three quarters of the way to their deadline (or past it, never alerted). */
  nearing: AlertedReport[];
  /** Club reports past their deadline, now in the platform's queue. */
  escalated: AlertedReport[];
};

const ADDRESS = /^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/;

/** The platform's moderators: PLATFORM_MODERATOR_EMAILS, comma-separated. Nothing else. */
export function moderatorRecipients(env: Env = process.env): string[] {
  return [...new Set((env.PLATFORM_MODERATOR_EMAILS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter((s) => ADDRESS.test(s)))];
}

const PATH = "/admin/platform/moderation";
const when = (iso: string) => `${new Date(iso).toISOString().slice(0, 16).replace("T", " ")} UTC`;
const line = (r: AlertedReport) => `Report #${r.id}: ${r.reason}, due ${when(r.dueAt)}`;

/**
 * Emails the platform's moderators. True when an email was handed to the
 * sender; false when there was nothing to say, no moderator address, or no
 * sender configured. A sender's error is thrown (the caller decides whether
 * to try again).
 */
export async function sendModerationAlert(alert: ModerationAlert, env: Env = process.env): Promise<boolean> {
  const to = moderatorRecipients(env);
  const total = alert.serious.length + alert.nearing.length + alert.escalated.length;
  if (total === 0 || to.length === 0 || !env.RESEND_API_KEY || !env.EMAIL_FROM) return false;
  const sections: [string, AlertedReport[]][] = [
    ["Serious reports filed (due within 12 hours)", alert.serious],
    ["Close to their deadline", alert.nearing],
    ["Past their deadline: moved from a club's queue to the platform's", alert.escalated],
  ];
  const subject = alert.serious.length
    ? `Serious report to review: ${alert.serious.map((r) => `#${r.id} ${r.reason}`).join(", ")}`.slice(0, 160)
    : `${total} report${total === 1 ? "" : "s"} close to or past the deadline`;
  const url = `${getSiteUrl()}${PATH}`;
  const shown = sections.filter(([, list]) => list.length > 0);
  const bodyHtml = `
    ${heading("Reports to review")}
    ${shown.map(([title, list]) => `${paragraph(`<strong>${escapeHtml(title)}</strong>`)}${list.map((r) => paragraph(escapeHtml(line(r)))).join("")}`).join("")}
    ${ctaButton("Open the moderation queue", url)}
  `;
  const text = [...shown.flatMap(([title, list]) => [title, ...list.map(line), ""]), url].join("\n");
  await getResend().emails.send({ from: withDisplayName(env.EMAIL_FROM), to, subject, html: renderEmailLayout({ title: "Reports to review", bodyHtml }), text });
  return true;
}
