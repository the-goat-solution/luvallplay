import { Badge, ConfirmButton, DataTable, Notice, PageHeader, Section, kit } from "@/components/admin/kit";
import { AdminLink } from "@/components/admin/AdminLink";
import { SubmitButton } from "@/components/admin/SubmitButton";
import adminStyles from "@/components/admin/admin.module.css";
import { formatNz } from "@/components/admin/ui";
import { adminText } from "@/lib/admin-lang";
import { ot } from "@luvallplay/i18n/onboarding";
import { creationGate } from "@/lib/onboarding/gate";
import { listOnboardings } from "@/lib/onboarding/store";
import { clubHost, platformDb } from "@/lib/onboarding/service";
import { removeClubAction, startClubAction } from "./actions";

// Platform → New clubs: the clubs being set up, and the way to start one
// (lane O). Only platform admins see this page (adminPathAllowed).

export const dynamic = "force-dynamic";

export default async function NewClubsPage() {
  const { lang } = await adminText();
  const t = (k: Parameters<typeof ot>[1], v?: Parameters<typeof ot>[2]) => ot(lang, k, v);
  const rows = await listOnboardings(platformDb);
  return (
    <div className={adminStyles.page}>
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        actions={
          <form action={startClubAction}>
            <SubmitButton className={kit.btn} loadingText={t("saving")}>
              {t("start")}
            </SubmitButton>
          </form>
        }
      />
      {!creationGate().allowed && <Notice>{t("gate_off")}</Notice>}
      <Section title={t("list_title", { n: rows.length })} id="clubs">
        <DataTable
          rows={rows}
          rowKey={(o) => o.id}
          empty={t("list_empty")}
          columns={[
            { key: "club", label: t("col_club"), render: (o) => <AdminLink href={`/admin/platform/clubs/${o.id}?step=${Math.min(o.step, 4)}`}>{o.draft.club.name || t("untitled")}</AdminLink> },
            { key: "address", label: t("col_address"), render: (o) => (o.draft.club.slug ? clubHost(o.draft.club.slug) : "—") },
            { key: "step", label: t("col_step"), render: (o) => t(o.step >= 4 ? "step_launch" : o.step === 3 ? "step_players" : o.step === 2 ? "step_look" : "step_club") },
            { key: "status", label: t("col_status"), render: (o) => <Badge tone={o.status === "created" ? "good" : "default"}>{t(o.status === "created" ? "status_created" : "status_draft")}</Badge> },
            { key: "updated", label: t("col_updated"), render: (o) => formatNz(o.updatedAt) },
            {
              key: "x",
              label: "",
              render: (o) =>
                o.status === "draft" ? (
                  <form action={removeClubAction}>
                    <input type="hidden" name="id" value={o.id} />
                    <ConfirmButton confirm={t("remove_confirm", { name: o.draft.club.name || t("untitled") })}>{t("remove")}</ConfirmButton>
                  </form>
                ) : null,
            },
          ]}
        />
      </Section>
    </div>
  );
}
