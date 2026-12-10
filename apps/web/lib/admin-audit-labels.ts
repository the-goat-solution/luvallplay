import { activeHref } from "@/components/admin/nav-config";
import { NAV_GROUPS } from "@/components/admin/nav-registry";

// Readable wording for the audit log's "What" column. Unknown codes fall
// back to the raw code, so nothing is ever hidden.
export const LABELS: Record<string, string> = {
  "admin.granted": "Gave admin access",
  "admin.role_changed": "Changed an admin's role",
  "admin.removed": "Removed admin access",
  "admin.invited": "Invited an admin",
  "admin.invite_accepted": "Admin invite accepted",
  "admin.invite_revoked": "Cancelled an admin invite",
  "admin.break_glass_login": "Signed in with the admin password",
  "admin.handoff_created": "Opened admin from the app",
  "admin.handoff_used": "Opened admin from the app",
  "platform.granted": "Added platform staff",
  "platform.removed": "Removed platform staff",
  "platform.club_created": "Created a club",
  "platform.club_import": "Imported a club's players",
  "platform.club_owner_link": "Emailed a new club's owner their sign-in link",
  "platform.club_removed": "Removed a club draft",
  "platform.club_application_approved": "Approved a club's application",
  "platform.club_application_declined": "Declined a club's application",
  "platform.readiness_gate_ticked": "Ticked a readiness gate",
  "platform.readiness_gate_unticked": "Unticked a readiness gate",
  // Per-action rows with an outcome (lib/admin-audit.ts).
  "module.switch": "Switched a module",
  "module.lock": "Locked or unlocked a module",
  "club.cover_set": "Set the club's cover picture",
  "club.cover_removed": "Removed the club's cover picture",
  "membership.cancel": "Cancelled a membership",
  "membership.free_month": "Gave a free month",
  "membership.play_day_closure": "Closed a play day and gave members an extra day",
  "payment.retry": "Retried a member's payment",
  "stripe.sync": "Synced memberships with Stripe",
  "export.finance": "Downloaded the finance export",
  "export.shop": "Downloaded the shop export",
  "export.jersey": "Downloaded the jersey export",
  "finance.receipt_view": "Opened a receipt",
  "shop.refund": "Refunded a shop order",
  "settings.pricing_plan_saved": "Saved a pricing plan",
  "settings.club_saved": "Saved the session settings",
  "membership.cash_confirmed": "Confirmed a member's cash payment",
  "membership.cash_rejected": "Rejected a member's cash payment",
  "players.email_changed": "Changed a member's email",
  "players.merged": "Merged two accounts",
  "players.sms_switch": "Switched text messages on or off",
  "players.welcome_sent": "Sent the welcome emails",
  "players.imported": "Imported members",
  "finance.entry_deleted": "Deleted a finance entry",
  "finance.sync": "Synced finance with Stripe",
  "bank.opening_saved": "Saved the bank opening balance",
  "bank.csv_imported": "Imported a bank statement",
  "bank.rule_updated": "Changed a bank rule",
  "shop.stock_saved": "Saved shop stock",
  "shop.product_saved": "Saved a shop product or price",
  "juniors.switch_on": "Switched Juniors on",
  "juniors.switch_off": "Switched Juniors off",
  "juniors.form.publish": "Published a Juniors form",
  "juniors.form.retire": "Retired a Juniors form",
};

const OUTCOME: Record<string, string> = { refused: "not done", failed: "failed" };

/** "not done: <reason>" or "failed" for a row whose action didn't go through; "" when it did (or for older rows). */
export function auditOutcomeNote(meta: Record<string, unknown> | null | undefined): string {
  const word = OUTCOME[String(meta?.outcome ?? "")];
  if (!word) return "";
  return typeof meta?.reason === "string" && meta.reason ? `${word}: ${meta.reason}` : word;
}

const PAGE_LABEL = new Map(NAV_GROUPS.flatMap((g) => g.items.map((i) => [i.href, i.label] as const)));

export function auditLabel(action: string): string {
  if (LABELS[action]) return LABELS[action];
  // Requests are logged as "POST /admin/shop": name the page instead.
  const m = /^(POST|PUT|PATCH|DELETE) (\/admin[^\s?]*)/.exec(action);
  if (m) {
    const href = activeHref(m[2], NAV_GROUPS);
    const page = href ? PAGE_LABEL.get(href) : null;
    if (page) return `Made a change on ${page}`;
    if (m[2].startsWith("/api/admin/")) return `Admin action (${m[2].replace("/api/admin/", "").replace(/-/g, " ")})`;
  }
  return action;
}
