// The platform moderators' own emails (Social plan, Task 7): a serious
// report has been filed, a report is three quarters of the way to its
// deadline, an overdue club report has moved to the platform's queue. And
// one more: an account's deletion finished but left photo files in a store
// this deployment can't remove them from (sendFilesLeftAlert; counts only).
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
  /**
   * Reports (not serious) just filed straight into the platform's queue
   * because the club they were made in has no review queue of its own
   * (lib/app-club-moderation.ts): nobody else would be told about them.
   */
  filed?: AlertedReport[];
};

const ADDRESS = /^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/;

/** The platform's moderators: PLATFORM_MODERATOR_EMAILS, comma-separated. Nothing else. */
export function moderatorRecipients(env: Env = process.env): string[] {
  return [...new Set((env.PLATFORM_MODERATOR_EMAILS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter((s) => ADDRESS.test(s)))];
}

const PATH = "/admin/platform/moderation";
const when = (iso: string) => `${new Date(iso).toISOString().slice(0, 16).replace("T", " ")} UTC`;
const line = (r: AlertedReport) => `Report #${r.id}: ${r.reason}, due ${when(r.dueAt)}`;

/** The three settings an alert needs. Their names only: the system check (lib/setup-check.ts) and the log line below use them. */
export const ALERT_SETTINGS = ["PLATFORM_MODERATOR_EMAILS", "RESEND_API_KEY", "EMAIL_FROM"] as const;

/** Which of the alert's settings are missing here (PLATFORM_MODERATOR_EMAILS also when it holds no usable address). */
export function missingAlertSettings(env: Env = process.env): string[] {
  return ALERT_SETTINGS.filter((name) => (name === "PLATFORM_MODERATOR_EMAILS" ? moderatorRecipients(env).length === 0 : !env[name]?.trim()));
}

/**
 * The System check's row for these emails (Admin → System check, lib/setup-check.ts).
 * `moderationOn`: Social or the Marketplace may be on for a club here, so
 * Moderation is (lib/moderation/menu.ts moderationAnywhere). Then a missing
 * setting is red: a serious report would wait with nobody told. Otherwise it
 * is a warning, because every club's members can still report an Arena note,
 * a pair's name or a photo. Setting names only, never an address.
 */
export function moderationAlertCheck(moderationOn: boolean, env: Env = process.env): { area: string; name: string; status: "ok" | "warn" | "fail"; detail: string; fix?: string } {
  const area = "Moderation";
  const name = "Moderators' emails";
  const missing = missingAlertSettings(env);
  if (missing.length === 0) {
    const n = moderatorRecipients(env).length;
    return { area, name, status: "ok", detail: `Reports are emailed to ${n} moderator address${n === 1 ? "" : "es"} (PLATFORM_MODERATOR_EMAILS).` };
  }
  return {
    area,
    name,
    status: moderationOn ? "fail" : "warn",
    detail: `Not set: ${missing.join(", ")}. Nobody is emailed about a serious report, a report from a club with no review queue of its own, or one close to its deadline${moderationOn ? "; Social or the Marketplace is on here" : ""}.`,
    fix: `Set ${missing.join(", ")} in the hosting environment's settings (PLATFORM_MODERATOR_EMAILS: Luvallplay's moderators' addresses, comma-separated), then redeploy.`,
  };
}

/**
 * Says in the server's log that an alert could not be sent, and why. A
 * moderator who is never emailed can't know a report is waiting, so this
 * must not pass silently. Setting names and a count only: never an address,
 * a report's number or its content.
 */
function logNotSent(what: string, count: number, missing: string[]): void {
  console.error(`[moderation] ${what} NOT sent (${count} item${count === 1 ? "" : "s"}): ${missing.join(", ")} ${missing.length === 1 ? "is" : "are"} not set.`);
}

/**
 * Emails the platform's moderators. True when an email was handed to the
 * sender; false when there was nothing to say, no moderator address, or no
 * sender configured (the last two are logged as an error). A sender's error
 * is thrown (the caller decides whether to try again).
 */
export async function sendModerationAlert(alert: ModerationAlert, env: Env = process.env): Promise<boolean> {
  const to = moderatorRecipients(env);
  const filed = alert.filed ?? [];
  const total = alert.serious.length + alert.nearing.length + alert.escalated.length + filed.length;
  if (total === 0) return false;
  const missing = missingAlertSettings(env);
  if (missing.length > 0) {
    logNotSent("the moderators' email about reports was", total, missing);
    return false;
  }
  const sections: [string, AlertedReport[]][] = [
    ["Serious reports filed (due within 12 hours)", alert.serious],
    ["New reports from a club with no review queue of its own", filed],
    ["Close to their deadline", alert.nearing],
    ["Past their deadline: moved from a club's queue to the platform's", alert.escalated],
  ];
  const subject = alert.serious.length
    ? `Serious report to review: ${alert.serious.map((r) => `#${r.id} ${r.reason}`).join(", ")}`.slice(0, 160)
    : filed.length && filed.length === total
      ? `New report to review: ${filed.map((r) => `#${r.id} ${r.reason}`).join(", ")}`.slice(0, 160)
      : `${total} report${total === 1 ? "" : "s"} close to or past the deadline`;
  const url = `${getSiteUrl()}${PATH}`;
  const shown = sections.filter(([, list]) => list.length > 0);
  const bodyHtml = `
    ${heading("Reports to review")}
    ${shown.map(([title, list]) => `${paragraph(`<strong>${escapeHtml(title)}</strong>`)}${list.map((r) => paragraph(escapeHtml(line(r)))).join("")}`).join("")}
    ${ctaButton("Open the moderation queue", url)}
  `;
  const text = [...shown.flatMap(([title, list]) => [title, ...list.map(line), ""]), url].join("\n");
  await getResend().emails.send({ from: withDisplayName(env.EMAIL_FROM!), to, subject, html: renderEmailLayout({ title: "Reports to review", bodyHtml }), text });
  return true;
}

/** Photo files a deleted account left in a store that this deployment can't remove them from (lib/social/photos.ts, UnremovableFiles). */
export type FilesLeftAlert = {
  /** Whose files: Social's post and listing photos (forgetSocial) or the Marketplace's listing photos (forgetMarket). */
  area: "social" | "market";
  /** How many files. */
  files: number;
  /** `no_store`: no photo store is connected. `not_ours`: the files are in a store this deployment doesn't use (it moved). */
  reason: "no_store" | "not_ours";
};

const LEFT_BECAUSE: Record<FilesLeftAlert["reason"], string> = {
  no_store: "no photo store is connected to this deployment",
  not_ours: "they are in a photo store this deployment no longer uses",
};

/**
 * Tells the platform's moderators (the same list, PLATFORM_MODERATOR_EMAILS)
 * that an account's deletion finished but left photo files behind. Counts
 * and the reason only: never a URL (a photo's URL carries the account's id),
 * an id or a name. The server's log line next to it has the photo ids and
 * the store's host. True when an email was handed to the sender; a sender's
 * error is thrown (the deletion's callers log it and carry on).
 */
export async function sendFilesLeftAlert(alert: FilesLeftAlert, env: Env = process.env): Promise<boolean> {
  const to = moderatorRecipients(env);
  if (!(alert.files > 0)) return false;
  const missing = missingAlertSettings(env);
  if (missing.length > 0) {
    logNotSent("the moderators' email about photo files left after an account deletion was", alert.files, missing);
    return false;
  }
  const what = alert.area === "market" ? "Marketplace listing" : "Social post or listing";
  const lines = [
    `An account was deleted. ${alert.files} of its ${what} photo file${alert.files === 1 ? "" : "s"} couldn't be removed: ${LEFT_BECAUSE[alert.reason]}.`,
    "The photos' rows are gone, so nothing in the app shows them, but the files may still answer at their addresses.",
    `The server's log has a line "[${alert.area}] account deletion: … can't be removed …" with the photo ids and the store's host. Remove the files there, or run the sweep of unregistered photo files against that store.`,
  ];
  const subject = `${alert.files} photo file${alert.files === 1 ? "" : "s"} left in a store after an account deletion`;
  const bodyHtml = `${heading("Photo files left behind")}${lines.map((l) => paragraph(escapeHtml(l))).join("")}`;
  await getResend().emails.send({ from: withDisplayName(env.EMAIL_FROM!), to, subject, html: renderEmailLayout({ title: "Photo files left behind", bodyHtml }), text: lines.join("\n\n") });
  return true;
}
