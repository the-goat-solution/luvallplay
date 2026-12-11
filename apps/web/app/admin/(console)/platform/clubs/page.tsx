import { Badge, ConfirmButton, DataTable, FormPanel, Notice, PageHeader, Section, TextAreaField, TextField, kit } from "@/components/admin/kit";
import { AdminLink } from "@/components/admin/AdminLink";
import { SubmitButton } from "@/components/admin/SubmitButton";
import adminStyles from "@/components/admin/admin.module.css";
import { formatNz } from "@/components/admin/ui";
import { adminText } from "@/lib/admin-lang";
import { ot } from "@luvallplay/i18n/onboarding";
import { READINESS_GATES, creationGate, isEvidenceUrl } from "@/lib/onboarding/gate";
import { listOnboardings, listReadinessGates, listSubmitted } from "@/lib/onboarding/store";
import { clubHost, platformDb } from "@/lib/onboarding/service";
import { approveApplicationAction, declineApplicationAction, removeClubAction, startClubAction, tickGateAction, untickGateAction } from "./actions";
import s from "./onboarding.module.css";

// Platform → New clubs: the clubs being set up, the way to start one (lane
// O), the applications from the public page waiting for a decision
// (onboarding plan O-4), and the build plan's §11.3 readiness gates (test
// plan §3.18). Only platform admins see this page (adminPathAllowed).

export const dynamic = "force-dynamic";

export default async function NewClubsPage() {
  const { lang } = await adminText();
  const t = (k: Parameters<typeof ot>[1], v?: Parameters<typeof ot>[2]) => ot(lang, k, v);
  const [rows, waiting, ticked] = await Promise.all([listOnboardings(platformDb), listSubmitted(platformDb), listReadinessGates(platformDb)]);
  const tick = new Map(ticked.filter((g) => isEvidenceUrl(g.evidenceUrl)).map((g) => [g.gate, g]));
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
      <Section title={t("apps_title", { n: waiting.length })} id="applications">
        <p className={kit.sub}>{t("apps_subtitle")}</p>
        <DataTable
          rows={waiting}
          rowKey={(o) => o.id}
          empty={t("apps_empty")}
          columns={[
            { key: "club", label: t("col_club"), render: (o) => <AdminLink href={`/admin/platform/clubs/${o.id}?step=1`}>{o.draft.club.name || t("untitled")}</AdminLink> },
            { key: "address", label: t("col_address"), render: (o) => clubHost(o.draft.club.slug) },
            { key: "country", label: t("col_country"), render: (o) => o.draft.club.country },
            { key: "owner", label: t("col_applicant"), render: (o) => o.draft.owner.email },
            { key: "sent", label: t("col_submitted"), render: (o) => formatNz(o.submittedAt) },
            {
              key: "x",
              label: "",
              render: (o) => (
                <div className={s.actions}>
                  <form action={approveApplicationAction}>
                    <input type="hidden" name="id" value={o.id} />
                    <ConfirmButton tone="primary" confirm={t("approve_confirm", { club: o.draft.club.name, host: clubHost(o.draft.club.slug), email: o.draft.owner.email })}>
                      {t("approve")}
                    </ConfirmButton>
                  </form>
                  <FormPanel summary={t("decline")} title={t("decline")}>
                    <form action={declineApplicationAction}>
                      <input type="hidden" name="id" value={o.id} />
                      <TextAreaField label={t("decline_reason")} name="reason" required maxLength={1000} rows={3} />
                      <SubmitButton className={kit.btnDanger} loadingText={t("saving")}>
                        {t("decline")}
                      </SubmitButton>
                    </form>
                  </FormPanel>
                </div>
              ),
            },
          ]}
        />
      </Section>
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
      <Section title={t("gates_title", { done: READINESS_GATES.filter((g) => tick.has(g.id)).length, n: READINESS_GATES.length })} id="gates">
        <p className={kit.sub}>{t("gates_intro")}</p>
        <DataTable
          rows={[...READINESS_GATES]}
          rowKey={(g) => g.id}
          columns={[
            {
              key: "gate",
              label: t("col_gate"),
              render: (g) => (
                <>
                  <strong>{t(`gate_${g.id}`)}</strong>
                  <br />
                  <span className={kit.sub}>{t(`gate_${g.id}_d`)}</span>
                </>
              ),
            },
            {
              key: "state",
              label: "",
              render: (g) => {
                const done = tick.get(g.id);
                return done ? (
                  <>
                    <Badge tone="good">{t("gate_ticked", { date: formatNz(done.tickedAt) })}</Badge>{" "}
                    <a href={done.evidenceUrl} target="_blank" rel="noopener noreferrer">
                      {t("gate_evidence")}
                    </a>
                  </>
                ) : (
                  <Badge>{t("gate_open")}</Badge>
                );
              },
            },
            {
              key: "x",
              label: "",
              render: (g) =>
                tick.has(g.id) ? (
                  <form action={untickGateAction}>
                    <input type="hidden" name="gate" value={g.id} />
                    <ConfirmButton tone="secondary" confirm={t("gate_untick_confirm", { gate: t(`gate_${g.id}`) })}>
                      {t("gate_untick")}
                    </ConfirmButton>
                  </form>
                ) : (
                  <form action={tickGateAction} className={s.actions}>
                    <input type="hidden" name="gate" value={g.id} />
                    <TextField label={t("gate_evidence")} name="evidence" type="url" required pattern="https://.+" maxLength={500} placeholder="https://" />
                    <SubmitButton className={kit.btnSecondary} loadingText={t("saving")}>
                      {t("gate_tick")}
                    </SubmitButton>
                  </form>
                ),
            },
          ]}
        />
      </Section>
    </div>
  );
}
