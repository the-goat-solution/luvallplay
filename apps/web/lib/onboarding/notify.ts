// Who is told about a club's application (docs/NOTIFICATIONS.md, "Platform
// staff: club applications"):
//
//   submitted  every platform admin, by email (as bug reports do): the club's
//              name, country and address, never the applicant's details.
//              The public flow calls tellStaffAboutApplication after the
//              response (after()), so a failing email never fails a submit.
//   approved   the applicant, by email: their club's sign-in link
//              (service.ts sendOwnerLink; app/admin/.../clubs/actions.ts).
//   declined   the applicant, by email, with the platform admin's reason
//              (service.ts sendApplicantEmail).
//
// Staff emails are English, like the rest of the platform console's alerts.
import { getOnboarding, type Db, type Onboarding } from "./store.ts";

/** The staff email's words for one application (pure; tested). */
export function applicationAlertText(o: Onboarding, host: string): { subject: string; heading: string; lines: string[] } {
  const name = o.draft.club.name || "A new club";
  const country = o.draft.club.country;
  return {
    subject: `Club application #${o.id}: ${name}`,
    heading: `A club applied to join: ${name}`,
    lines: [
      `${name} (${o.draft.club.sport}, ${country}) applied to start on Luvallplay at ${host}.`,
      "Nothing of the club exists until a platform admin approves it. Open New clubs to approve or decline it.",
    ],
  };
}

export type StaffDeps = {
  staffEmails: (db: Db) => Promise<string[]>;
  send: (input: { to: string; subject: string; heading: string; lines: string[]; cta: { label: string; path: string } }) => Promise<void>;
  host: (slug: string) => string;
};

async function defaultDeps(): Promise<StaffDeps> {
  const [{ platformStaffEmails }, { sendPlayerNoticeEmail }, { clubHost }] = await Promise.all([import("../bug-reports"), import("../player-email"), import("./launch.ts")]);
  return { staffEmails: platformStaffEmails, send: sendPlayerNoticeEmail, host: (slug) => clubHost(slug) };
}

/**
 * Emails every platform admin about a submitted application. One failing
 * address never stops the rest; nothing is sent for a row that isn't waiting.
 * Returns how many were emailed.
 */
export async function tellStaffAboutApplication(db: Db, id: number, deps?: StaffDeps): Promise<number> {
  const o = await getOnboarding(db, id);
  if (!o || o.status !== "submitted") return 0;
  const d = deps ?? (await defaultDeps());
  const emails = await d.staffEmails(db);
  if (!emails.length) return 0;
  const text = applicationAlertText(o, d.host(o.draft.club.slug));
  const results = await Promise.allSettled(emails.map((to) => d.send({ to, ...text, cta: { label: "Open New clubs", path: "/admin/platform/clubs#applications" } })));
  for (const r of results) if (r.status === "rejected") console.error("[onboarding] an application alert email failed:", (r.reason as { name?: string })?.name ?? "error");
  return results.filter((r) => r.status === "fulfilled").length;
}
