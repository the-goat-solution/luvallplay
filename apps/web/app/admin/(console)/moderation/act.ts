// What a moderation page's form does (Social plan, Task 7), shared by the
// club's queue and the platform's. Called from each page's server action.
//
// Every action needs a sign-in code entered in the last five minutes (audit
// H8, lib/admin-step-up.ts), and writes two records: the moderation log row
// (`act`, lib/moderation/queue.ts) and an admin audit row that names the
// report and the action only (moderationAuditRecord): never the content,
// the reporter's words, or the moderator's note. An action that fails with
// an error still writes the audit row (refused, reason "error").
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import type { Lang } from "@luvallplay/i18n";
import { mt, type ModerationKey } from "@luvallplay/i18n/moderation";
import { MODERATION_ACTIONS, type ModerationAction } from "@/lib/moderation/actions";
import { moderationAuditRecord, tryAct } from "@/lib/moderation/queue";
import { tellMentionsAfter } from "@/lib/social/mentions-after";
import { afterTakedown } from "@/lib/moderation/after-takedown";
import { recordAdminAction } from "@/lib/admin-audit";
import { requireFreshAdminActor } from "@/lib/admin-step-up";
import { sql } from "@/lib/database";

const ID = /^[1-9][0-9]{0,15}$/;

/** The deployment's own club (under TENANT_SCOPE=enforce, the connection's). Null when it can't be found. */
export async function deploymentClubId(slug: string): Promise<number | null> {
  const row = (await sql.query(`SELECT id FROM tenants WHERE slug = $1`, [slug])).rows[0];
  return row ? Number(row.id) : null;
}

export async function moderate(formData: FormData, where: { path: string; platform: boolean; tenantId: number | null; lang: Lang }): Promise<never> {
  const back = (kind: "toast" | "toastError", key: ModerationKey): never => {
    revalidatePath(where.path);
    redirect(`${where.path}?${kind}=${encodeURIComponent(mt(where.lang, key))}`);
  };
  const rawId = String(formData.get("id") ?? "");
  const op = String(formData.get("op") ?? "");
  if (!ID.test(rawId) || !(MODERATION_ACTIONS as readonly string[]).includes(op)) back("toastError", "err_invalid");
  const reportId = Number(rawId);
  const action = op as ModerationAction;
  const { ctx } = await requireFreshAdminActor(where.path, `moderation.${action}`, `report:${reportId}`);
  const rawDays = String(formData.get("days") ?? "");
  const days = rawDays === "7" ? 7 : rawDays === "30" ? 30 : rawDays === "forever" ? null : undefined;
  const actor = where.platform
    ? { playerId: ctx.player.id, tenantId: null, platform: ctx.access.platformAdmin }
    : { playerId: ctx.player.id, tenantId: where.tenantId, platform: false };
  // tryAct never throws: an error is answered `error` (logged without its words, nothing written),
  // audited as refused, and shown as the invalid-error message, never a 500.
  const result = await tryAct(sql, actor, reportId, action, {
    reason: String(formData.get("note") ?? ""),
    days,
    onRestored: ({ postId, commentId }) => tellMentionsAfter(postId, commentId),
    // The person whose post, comment, tag or cover it was is told (C7); a cover's file leaves the public store.
    onTakenDown: (what) => afterTakedown(what, ctx.player.id),
  });
  await recordAdminAction(ctx, moderationAuditRecord(reportId, action, result));
  if (!result.ok) return back("toastError", result.code === "error" ? "err_invalid" : `err_${result.code}`);
  return back("toast", `done_${action}` as ModerationKey);
}
