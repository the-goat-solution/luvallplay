import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { DataTable, Notice, PageHeader, Section, kit } from "@/components/admin/kit";
import { SubmitButton } from "@/components/admin/SubmitButton";
import adminStyles from "@/components/admin/admin.module.css";
import { audit, currentAdmin, db } from "@/lib/admin-access";
import { requireFreshAdminActor } from "@/lib/admin-step-up";
import { FORM_BODY_MAX, FORM_KINDS, FORM_TITLE_MAX, listCurrentForms, mayManageForms, publishForm, retireForm, type ClubForm } from "@/lib/juniors/forms";
import { juniorsClubId } from "@/lib/juniors/module";
import { adminText } from "@/lib/admin-lang";
import type { AdminKey } from "@luvallplay/i18n/admin";


// Admin → Juniors → Forms and waivers (build plan §6.8; Phase 3b step 4).
//
// Where a club's owners and admins publish the forms a guardian signs for a
// child. A form's words are never edited: publishing under the same short
// name makes a new version, and every guardian is asked again. Retiring a
// form stops asking for it; the signatures already given are kept.
//
// The page stops while Juniors is off and asks again itself (fail closed).

export const dynamic = "force-dynamic";

const PATH = "/admin/juniors/forms";
const KIND_LABEL: Record<(typeof FORM_KINDS)[number], AdminKey> = { waiver: "jr_kind_waiver", consent: "jr_kind_consent" };
const REFUSED: Record<string, AdminKey> = {
  forbidden: "jr_form_err_forbidden",
  slug_invalid: "jr_form_err_slug",
  kind_invalid: "jr_form_err_kind",
  title_required: "jr_form_err_title",
  title_too_long: "jr_form_err_title_long",
  body_required: "jr_form_err_body",
  body_too_long: "jr_form_err_body_long",
  unchanged: "jr_form_err_unchanged",
  not_found: "jr_form_err_not_found",
};

function back(kind: "toast" | "toastError", message: string): never {
  revalidatePath(PATH);
  redirect(`${PATH}?${kind}=${encodeURIComponent(message)}`);
}

async function publish(formData: FormData) {
  "use server";
  const tenantId = await juniorsClubId(db);
  if (tenantId === null) notFound();
  const { ctx } = await requireFreshAdminActor(PATH, "juniors.form.publish");
  const { t } = await adminText();
  const slug = String(formData.get("slug") ?? "").trim();
  const result = await publishForm(db, tenantId, { playerId: ctx.player.id, access: ctx.access }, { slug, kind: String(formData.get("kind") ?? ""), title: String(formData.get("title") ?? ""), body: String(formData.get("body") ?? "") });
  if (!result.ok) {
    await audit(ctx, { action: "juniors.form.publish.refused", target: slug.slice(0, 60), meta: { reason: result.code } });
    back("toastError", t(REFUSED[result.code] ?? "jr_nothing_changed"));
  }
  // Which form, which kind: the words themselves are in the form's own row, not the log.
  await audit(ctx, { action: "juniors.form.publish", target: result.value.slug, meta: { id: result.value.id, kind: result.value.kind } });
  back("toast", result.value.version === 1 ? t("jr_form_published") : t("jr_form_version", { n: result.value.version }));
}

async function retire(formData: FormData) {
  "use server";
  const tenantId = await juniorsClubId(db);
  if (tenantId === null) notFound();
  const { ctx } = await requireFreshAdminActor(PATH, "juniors.form.retire");
  const { t } = await adminText();
  const slug = String(formData.get("slug") ?? "");
  const result = await retireForm(db, tenantId, { access: ctx.access }, slug);
  if (!result.ok) {
    await audit(ctx, { action: "juniors.form.retire.refused", target: slug.slice(0, 60), meta: { reason: result.code } });
    back("toastError", t(REFUSED[result.code] ?? "jr_nothing_changed"));
  }
  if (result.value.retired) await audit(ctx, { action: "juniors.form.retire", target: slug });
  back("toast", result.value.retired ? t("jr_form_retired") : t("mod_no_change"));
}

type Row = ClubForm & { signatures: number };

export default async function JuniorsFormsPage() {
  const tenantId = await juniorsClubId(db);
  if (tenantId === null) notFound();
  const { t } = await adminText();
  const ctx = await currentAdmin();
  const canManage = ctx?.kind === "player" && mayManageForms(ctx.access);
  const forms = await listCurrentForms(db, tenantId);
  const counts = new Map(
    forms.length
      ? (await db.query(`SELECT form_id, count(*)::int AS n FROM form_signatures WHERE tenant_id = $1 AND form_id = ANY($2::int[]) GROUP BY 1`, [tenantId, forms.map((f) => f.id)])).rows.map((r) => [Number(r.form_id), Number(r.n)])
      : [],
  );
  const rows: Row[] = forms.map((f) => ({ ...f, signatures: counts.get(f.id) ?? 0 }));

  return (
    <div className={adminStyles.page}>
      <PageHeader title={t("jr_forms_title")} subtitle={t("jr_forms_sub")} />
      <p>
        <Link href="/admin/juniors">{t("jr_back_juniors")}</Link>
      </p>

      <Section title={t("jr_forms_current")} id="current">
        <DataTable<Row>
          caption={t("jr_forms_current")}
          rows={rows}
          rowKey={(r) => r.id}
          empty={t("jr_forms_empty")}
          columns={[
            { key: "title", label: t("jr_col_form"), render: (r) => `${r.title} (${r.slug})` },
            { key: "kind", label: t("jr_col_kind"), render: (r) => t(KIND_LABEL[r.kind]) },
            { key: "version", label: t("jr_col_version"), render: (r) => r.version },
            { key: "signatures", label: t("jr_col_signed"), render: (r) => t(r.signatures === 1 ? "jr_signature_one" : "jr_signature_many", { n: r.signatures }) },
            {
              key: "action",
              label: t("jr_col_action"),
              render: (r) =>
                canManage ? (
                  <form action={retire}>
                    <input type="hidden" name="slug" value={r.slug} />
                    <SubmitButton loadingText={t("common_saving")} className={kit.btn} confirmMessage={t("jr_confirm_retire", { title: r.title })}>
                      {t("jr_retire")}
                    </SubmitButton>
                  </form>
                ) : null,
            },
          ]}
        />
      </Section>

      {canManage ? (
        <Section title={t("jr_publish_title")} id="publish">
          <form action={publish} style={{ display: "grid", gap: 12, maxWidth: 640 }}>
            <label>
              {t("jr_f_slug")}
              <input name="slug" required maxLength={60} pattern="[a-z0-9]+(-[a-z0-9]+)*" placeholder="junior-waiver" autoComplete="off" />
            </label>
            <label>
              {t("jr_col_kind")}
              <select name="kind" required defaultValue="waiver">
                {FORM_KINDS.map((k) => (
                  <option key={k} value={k}>{t(KIND_LABEL[k])}</option>
                ))}
              </select>
            </label>
            <label>
              {t("jr_f_title")}
              <input name="title" required maxLength={FORM_TITLE_MAX} autoComplete="off" />
            </label>
            <label>
              {t("jr_f_words")}
              <textarea name="body" required rows={10} maxLength={FORM_BODY_MAX} />
            </label>
            <p>
              <small>{t("jr_not_legal_forms")}</small>
            </p>
            <div>
              <SubmitButton loadingText={t("jr_publishing")} className={kit.btn}>{t("jr_publish")}</SubmitButton>
            </div>
          </form>
        </Section>
      ) : (
        <Notice>{t("jr_form_err_forbidden")}</Notice>
      )}
    </div>
  );
}
