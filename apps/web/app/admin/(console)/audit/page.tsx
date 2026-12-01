import { auditDetailsIn, auditLabelIn, auditOutcomeNoteIn } from "@/lib/admin-audit-text";
import { AUDIT_OUTCOMES, auditQueryString, parseAuditQuery, type AuditFilter } from "@/lib/admin-audit-filter";
import { adminText } from "@/lib/admin-lang";
import { currentAdmin, db } from "@/lib/admin-access";
import { auditActions, canManageAdmins, queryAudit, type AuditRow } from "@/lib/admin-roles";
import { Badge, DataTable, EmptyState, Notice, PageHeader, Section, kit } from "@/components/admin/kit";
import { AdminLink } from "@/components/admin/AdminLink";
import adminStyles from "@/components/admin/admin.module.css";
import { formatNz } from "@/components/admin/ui";
import type { Lang } from "@luvallplay/i18n";
import type { AdminKey } from "@luvallplay/i18n/admin";

// Admin → Club → Audit log (W7 7.3). Owners (and platform admins) read every
// change made in this club's admin: filter by who, what, result and date,
// 50 to a page, newest first. The page is owner-only in packages/auth
// (OWNER_PAGES); the check below is the second lock.

export const dynamic = "force-dynamic";

const PATH = "/admin/audit";

type T = Awaited<ReturnType<typeof adminText>>["t"];

function resultBadge(row: AuditRow, t: T) {
  const outcome = String(row.meta?.outcome ?? "");
  if (outcome === "refused") return <Badge tone="warn">{t("audit_outcome_refused")}</Badge>;
  if (outcome === "failed") return <Badge tone="bad">{t("audit_outcome_failed")}</Badge>;
  return <Badge tone="good">{t("audit_outcome_ok")}</Badge>;
}

function detail(lang: Lang, row: AuditRow): string {
  return [auditOutcomeNoteIn(lang, row.meta), auditDetailsIn(lang, row)].filter(Boolean).join(" · ");
}

export default async function AuditPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { t, lang } = await adminText();
  const ctx = await currentAdmin();
  if (!ctx || !canManageAdmins(ctx.access)) {
    return (
      <div className={adminStyles.page}>
        <PageHeader title={t("audit_title")} />
        <Notice>{t("adm_notice_readonly")}</Notice>
      </div>
    );
  }

  const { filter, page: wanted } = parseAuditQuery(await searchParams);
  const [result, actions] = await Promise.all([
    queryAudit(db, filter, wanted).catch((err) => {
      console.error("[admin] audit log failed:", err);
      return null;
    }),
    auditActions(db).catch(() => [] as string[]),
  ]);
  if (!result) {
    return (
      <div className={adminStyles.page}>
        <PageHeader title={t("audit_title")} subtitle={t("audit_subtitle")} />
        <Notice tone="error">{t("adm_err_generic")}</Notice>
      </div>
    );
  }
  const filtered = Object.keys(filter).length > 0;
  // A filtered action with no rows now still stays in the list, so the field shows what was asked.
  const actionList = filter.action && !actions.includes(filter.action) ? [filter.action, ...actions] : actions;
  const first = result.total === 0 ? 0 : (result.page - 1) * result.pageSize + 1;
  const last = Math.min(result.page * result.pageSize, result.total);
  const link = (f: AuditFilter, p: number) => `${PATH}${auditQueryString(f, p)}`;

  return (
    <div className={adminStyles.page}>
      <PageHeader title={t("audit_title")} subtitle={t("audit_subtitle")} />

      <Section title={t("audit_filters")} id="filters">
        <form method="get" action={PATH} className={kit.toolbar}>
          <label className={kit.field}>
            {t("audit_filter_actor")}
            <input className={kit.input} type="search" name="actor" defaultValue={filter.actor ?? ""} placeholder={t("audit_filter_actor_hint")} autoComplete="off" maxLength={80} />
          </label>
          <label className={kit.field}>
            {t("audit_filter_action")}
            <select className={kit.select} name="action" defaultValue={filter.action ?? ""}>
              <option value="">{t("audit_filter_any")}</option>
              {actionList.map((a) => (
                <option key={a} value={a}>
                  {auditLabelIn(lang, a)}
                </option>
              ))}
            </select>
          </label>
          <label className={kit.field}>
            {t("audit_filter_outcome")}
            <select className={kit.select} name="outcome" defaultValue={filter.outcome ?? ""}>
              <option value="">{t("audit_filter_any_result")}</option>
              {AUDIT_OUTCOMES.map((o) => (
                <option key={o} value={o}>
                  {t(`audit_outcome_${o}` as AdminKey)}
                </option>
              ))}
            </select>
          </label>
          <label className={kit.field}>
            {t("audit_filter_from")}
            <input className={kit.input} type="date" name="from" defaultValue={filter.from ?? ""} />
          </label>
          <label className={kit.field}>
            {t("audit_filter_to")}
            <input className={kit.input} type="date" name="to" defaultValue={filter.to ?? ""} />
          </label>
          <button type="submit" className={kit.btn}>
            {t("audit_apply")}
          </button>
          {filtered && (
            <AdminLink href={PATH} className={kit.btnSecondary}>
              {t("audit_clear")}
            </AdminLink>
          )}
        </form>
      </Section>

      <Section title={t("audit_title")} id="log">
        <p className={kit.muted} role="status">
          {t("audit_showing", { from: first, total: result.total, to: last })} · {t("audit_tz_note")}
        </p>
        {result.rows.length === 0 ? (
          <EmptyState>{filtered ? t("audit_empty_filtered") : t("audit_empty")}</EmptyState>
        ) : (
          <DataTable
            caption={t("audit_title")}
            rows={result.rows}
            rowKey={(r) => r.id}
            columns={[
              { key: "at", label: t("adm_col_when"), render: (r) => formatNz(r.at, true) },
              { key: "who", label: t("adm_col_who"), render: (r) => r.actorName ?? (r.actorKind === "player" ? t("adm_who_player", { id: String(r.actorPlayerId) }) : r.actorKind) },
              { key: "what", label: t("adm_col_what"), render: (r) => <span title={r.action}>{auditLabelIn(lang, r.action)}</span> },
              { key: "result", label: t("audit_col_result"), render: (r) => resultBadge(r, t) },
              { key: "target", label: t("adm_col_target"), render: (r) => r.target ?? "" },
              { key: "detail", label: t("adm_col_detail"), render: (r) => <span className={kit.muted}>{detail(lang, r)}</span> },
            ]}
          />
        )}

        {result.pages > 1 && (
          <nav aria-label={t("audit_pager")} className={kit.toolbar}>
            {result.page > 1 ? (
              <AdminLink href={link(filter, result.page - 1)} className={kit.btnSecondary}>
                {t("audit_prev")}
              </AdminLink>
            ) : (
              <span className={`${kit.btnSecondary} ${kit.muted}`} aria-disabled="true">
                {t("audit_prev")}
              </span>
            )}
            <span className={kit.muted}>{t("audit_page_of", { page: result.page, pages: result.pages })}</span>
            {result.page < result.pages ? (
              <AdminLink href={link(filter, result.page + 1)} className={kit.btnSecondary}>
                {t("audit_next")}
              </AdminLink>
            ) : (
              <span className={`${kit.btnSecondary} ${kit.muted}`} aria-disabled="true">
                {t("audit_next")}
              </span>
            )}
          </nav>
        )}
      </Section>
    </div>
  );
}
