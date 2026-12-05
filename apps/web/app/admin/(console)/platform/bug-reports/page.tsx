import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { Badge, DataTable, PageHeader, Section, kit } from "@/components/admin/kit";
import { SubmitButton } from "@/components/admin/SubmitButton";
import adminStyles from "@/components/admin/admin.module.css";
import { formatNz } from "@/components/admin/ui";
import { db, requireAdminActor } from "@/lib/admin-access";
import { adminText } from "@/lib/admin-lang";
import { listBugReports, setBugReportStatus, type BugReport } from "@/lib/bug-reports";

// Platform → Bug reports: what people reported from inside the app (Settings → About → Report a problem), newest
// problems last so the oldest open one is never forgotten. Luvallplay's platform staff only (adminPathAllowed keeps
// /admin/platform to them); they are emailed when a report arrives.

export const dynamic = "force-dynamic";

const PATH = "/admin/platform/bug-reports";

async function setStatus(formData: FormData) {
  "use server";
  const { ctx } = await requireAdminActor(PATH);
  const { t } = await adminText();
  const id = Number(formData.get("id"));
  const status = formData.get("status") === "open" ? "open" : "done";
  const ok = Number.isSafeInteger(id) && id > 0 && ctx.kind === "player" ? await setBugReportStatus(db, id, status, ctx.player.id) : false;
  revalidatePath(PATH);
  redirect(`${PATH}?${ok ? "toast" : "toastError"}=${encodeURIComponent(t(ok ? (status === "done" ? "br_toast_done" : "br_toast_open") : "br_err_missing"))}`);
}

type Text = Awaited<ReturnType<typeof adminText>>["t"];

function Reports({ rows, done, empty, t }: { rows: BugReport[]; done: boolean; empty: string; t: Text }) {
  return (
    <DataTable
      rows={rows}
      rowKey={(r) => r.id}
      empty={empty}
      columns={[
        { key: "n", label: "#", render: (r) => <strong>{r.id}</strong> },
        { key: "kind", label: t("br_col_kind"), render: (r) => <Badge tone={r.kind === "error" ? "bad" : "warn"}>{t(r.kind === "error" ? "br_kind_error" : "br_kind_bug")}</Badge> },
        { key: "what", label: t("br_col_what"), render: (r) => <span className={kit.pre}>{r.message}</span> },
        {
          key: "where",
          label: t("br_col_where"),
          render: (r) => (
            <span className={kit.muted}>
              {t(`br_sys_${r.platform}`)}
              {r.build ? ` · ${t("br_build", { build: r.build })}` : ""}
              {r.screen ? ` · ${r.screen}` : ""}
            </span>
          ),
        },
        { key: "who", label: t("br_col_from"), render: (r) => <>{r.reporter.name || "—"}<br /><a href={`mailto:${r.reporter.email}`}>{r.reporter.email}</a></> },
        { key: "when", label: t(done ? "br_col_closed" : "br_col_sent"), render: (r) => formatNz(done && r.handledAt ? r.handledAt : r.createdAt, true) },
        {
          key: "x",
          label: "",
          render: (r) => (
            <form action={setStatus}>
              <input type="hidden" name="id" value={r.id} />
              <input type="hidden" name="status" value={done ? "open" : "done"} />
              <SubmitButton loadingText={t("br_saving")} className={kit.btn}>{t(done ? "br_open_again" : "br_mark_done")}</SubmitButton>
            </form>
          ),
        },
      ]}
    />
  );
}

export default async function BugReportsPage() {
  const { t } = await adminText();
  const [open, done] = await Promise.all([listBugReports(db, "open"), listBugReports(db, "done")]);
  return (
    <div className={adminStyles.page}>
      <PageHeader title={t("br_title")} subtitle={t("br_subtitle")} />
      <Section title={t("br_open", { n: open.length })} id="open">
        <Reports rows={open} done={false} empty={t("br_none_open")} t={t} />
      </Section>
      <Section title={t("br_closed")} id="closed">
        <Reports rows={done} done empty={t("br_none_closed")} t={t} />
      </Section>
    </div>
  );
}
