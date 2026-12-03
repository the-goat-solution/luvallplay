"use client";

// Step 3 of the new-club wizard: the club's spreadsheet → which column is
// which (suggested by AI or by the headings, changeable) → a preview with
// each row's problem → import. The file stays in the browser between steps
// and is sent again with each change; the server keeps only the mapping.
import { useState, useTransition } from "react";
import { IMPORT_FIELDS, type DateOrder, type ImportField } from "@luvallplay/core/onboarding";
import { ot, type OnboardingKey } from "@luvallplay/i18n/onboarding";
import type { Lang, Vars } from "@luvallplay/i18n";
import { DataTable, Notice, StatGrid, StatTile } from "@/components/admin/kit";
import k from "@/components/admin/kit/kit.module.css";
import s from "../onboarding.module.css";
import type { Analysis, ImportOutcome } from "@/lib/onboarding/types";
import { analyseSpreadsheetAction, importSpreadsheetAction } from "../actions";

type Props = { id: number; lang: Lang; clubName: string; created: boolean; gateAllowed: boolean; blockers: OnboardingKey[]; launchHref: string };

export function PlayerImport({ id, lang, clubName, created, gateAllowed, blockers, launchHref }: Props) {
  const t = (key: OnboardingKey, vars?: Vars) => ot(lang, key, vars);
  const [file, setFile] = useState<File | null>(null);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [outcome, setOutcome] = useState<ImportOutcome | null>(null);
  const [pending, start] = useTransition();

  const send = (mapping?: (ImportField | null)[], dateOrder?: DateOrder) => {
    if (!file) return setAnalysis({ ok: false, error: "file_missing" });
    const fd = new FormData();
    fd.set("file", file);
    if (mapping) fd.set("mapping", JSON.stringify(mapping.map((f) => f ?? "")));
    if (dateOrder) fd.set("dateOrder", dateOrder);
    start(async () => {
      setOutcome(null);
      setAnalysis(await analyseSpreadsheetAction(id, fd));
    });
  };

  const ok = analysis?.ok ? analysis : null;
  const setField = (col: number, value: string) => {
    if (!ok) return;
    // A field goes to one column: choosing it here takes it from any other.
    const next = ok.mapping.map((f, c) => (c === col ? ((value || null) as ImportField | null) : f === value ? null : f));
    send(next, ok.dateOrder);
  };

  const doImport = () => {
    if (!ok || !file) return;
    if (!window.confirm(t("import_confirm", { n: ok.counts.ready, club: clubName }))) return;
    const fd = new FormData();
    fd.set("file", file);
    fd.set("mapping", JSON.stringify(ok.mapping.map((f) => f ?? "")));
    fd.set("dateOrder", ok.dateOrder);
    start(async () => setOutcome(await importSpreadsheetAction(id, fd)));
  };

  const plan = (p: "monthly" | "quarterly") => t(p === "monthly" ? "plan_monthly" : "plan_quarterly");
  const canImport = Boolean(ok && ok.counts.ready > 0 && ok.mapping.includes("email") && gateAllowed && (created || blockers.length === 0));

  return (
    <>
      <div className={s.actions}>
        <label className={k.field}>
          {t("f_file")}
          <input
            className={k.input}
            type="file"
            name="file"
            accept=".csv,.tsv,.txt,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              setAnalysis(null);
              setOutcome(null);
            }}
          />
        </label>
        <button type="button" className={k.btn} disabled={!file || pending} aria-busy={pending || undefined} onClick={() => send()}>
          {pending && !ok ? t("reading") : t("read_file")}
        </button>
      </div>

      {analysis && !analysis.ok && <Notice tone="error">{t(analysis.error)}</Notice>}

      {ok && (
        <>
          <p className={k.sub}>{t(ok.source === "ai" ? "mapped_ai" : "mapped_names")}</p>
          <h3 className={k.panelTitle}>{t("map_title")}</h3>
          <DataTable
            rows={ok.headers.map((h, c) => ({ h, c }))}
            rowKey={(r) => r.c}
            columns={[
              { key: "theirs", label: t("col_theirs"), render: (r) => <strong>{r.h}</strong> },
              { key: "example", label: t("col_example"), render: (r) => <span className={s.example}>{ok.examples[r.c]?.join(" · ") || "—"}</span> },
              {
                key: "ours",
                label: t("col_ours"),
                render: (r) => (
                  <select className={`${k.select} ${s.mapSelect}`} aria-label={`${t("col_ours")}: ${r.h}`} value={ok.mapping[r.c] ?? ""} disabled={pending} onChange={(e) => setField(r.c, e.target.value)}>
                    <option value="">{t("field_none")}</option>
                    {IMPORT_FIELDS.map((f) => (
                      <option key={f} value={f}>
                        {t(`field_${f}` as OnboardingKey)}
                      </option>
                    ))}
                  </select>
                ),
              },
            ]}
          />
          {ok.mapping.some((f) => f === "membership_start" || f === "membership_end") && (
            <label className={`${k.field} ${s.dateOrder}`}>
              {t("f_date_order")}
              <select className={k.select} value={ok.dateOrder} disabled={pending} onChange={(e) => send(ok.mapping, e.target.value as DateOrder)}>
                {(["dmy", "mdy", "ymd"] as const).map((o) => (
                  <option key={o} value={o}>
                    {t(`order_${o}`)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {!ok.mapping.includes("email") ? (
            <Notice>{t("no_email_column")}</Notice>
          ) : (
            <>
              <h3 className={k.panelTitle}>{t("preview_title")}</h3>
              <StatGrid>
                <StatTile label={t("count_ready")} value={ok.counts.ready} tone="good" />
                <StatTile label={t("count_problems")} value={ok.counts.problems} tone={ok.counts.problems ? "bad" : undefined} />
                <StatTile label={t("count_notes")} value={ok.counts.notes} tone={ok.counts.notes ? "warn" : undefined} />
              </StatGrid>
              <DataTable
                rows={ok.preview}
                rowKey={(r) => r.line}
                columns={[
                  { key: "row", label: t("col_row"), render: (r) => r.line },
                  { key: "name", label: t("col_name"), render: (r) => r.name || "—" },
                  { key: "email", label: t("col_email"), render: (r) => r.email },
                  { key: "phone", label: t("col_phone"), render: (r) => r.phone || "—" },
                  {
                    key: "m",
                    label: t("col_membership"),
                    render: (r) => (r.membership ? t("membership_line", { plan: plan(r.membership.plan), day: t(`day_${r.membership.day}` as OnboardingKey), start: r.membership.start, end: r.membership.end }) : "—"),
                  },
                ]}
              />
              {ok.counts.ready > ok.preview.length && <p className={k.sub}>{t("more_rows", { n: ok.counts.ready - ok.preview.length })}</p>}
              {ok.issues.length > 0 && (
                <DataTable
                  rows={ok.issues}
                  rowKey={(r) => `${r.line}-${r.blocking}`}
                  columns={[
                    { key: "row", label: t("col_row"), render: (r) => r.line },
                    {
                      key: "issue",
                      label: t("col_issue"),
                      render: (r) => <span className={r.blocking ? k.errorNote : k.sub}>{r.keys.map((key) => t(key)).join(" · ")}</span>,
                    },
                  ]}
                />
              )}
            </>
          )}
          {!gateAllowed && <Notice>{t("gate_off")}</Notice>}
          {gateAllowed && !created && blockers.length > 0 && <Notice>{`${t("fix_first")} ${blockers.map((b) => t(b)).join(" ")}`}</Notice>}
          <div className={s.actions}>
            <button type="button" className={k.btn} disabled={!canImport || pending} aria-busy={pending || undefined} onClick={doImport}>
              {pending && ok ? t("importing") : t(created ? "import_button" : "create_import_button", { n: ok.counts.ready })}
            </button>
          </div>
        </>
      )}

      {outcome && !outcome.ok && <Notice tone="error">{t(outcome.error)}</Notice>}
      {outcome?.ok && (
        <>
          <p className={k.notice} role="status">
            {t("imported", { club: outcome.club, accounts: outcome.accounts, joined: outcome.joined, memberships: outcome.memberships, skipped: outcome.skipped })}
          </p>
          <div className={s.actions}>
            <a className={k.btn} href={launchHref}>
              {t("continue_launch")}
            </a>
          </div>
        </>
      )}
    </>
  );
}
