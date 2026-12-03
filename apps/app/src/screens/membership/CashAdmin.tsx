// A club owner's or admin's cash card: the members who chose to pay in cash, each with "Cash received" (their
// membership is made then, and they're told) and "Reject", both asked again in a dialog. The server checks the role for
// every read and write (apps/web/lib/app-membership.ts); for anyone else the list answers 403 and nothing is shown.
// Its own chunk, loaded only for people who can open the club's admin. The admin console's Members page has the same.
import { useState } from "react";
import { Dialog } from "../../components/Dialog.tsx";
import { instantDay, money } from "../../lib/format.ts";
import { daysName, planName } from "../me/parts.tsx";
import { useMembershipPlace, type MembershipKey } from "./words.ts";
import { useCashAdmin, useCashDecide, type CashAdmin as CashAdminView } from "./data.ts";

type Row = CashAdminView["requests"][number];
const ERR: Record<string, MembershipKey> = { sessions_full: "mem_cash_err_room", decided: "mem_cash_err_decided", not_found: "mem_cash_err_decided", payment_failed: "mem_cash_err_payment", already_member: "mem_cash_err_member", already_renewed: "mem_cash_err_member" };

export default function CashAdmin({ clubName }: { clubName: string }) {
  const { t, locale, currency, timezone } = useMembershipPlace();
  const view = useCashAdmin(true);
  const decide = useCashDecide();
  const [asking, setAsking] = useState<{ row: Row; decision: "confirm" | "reject" } | null>(null);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const requests = view.data?.requests ?? [];
  // Not an owner or admin (403), or nobody waiting: no card at all.
  if (requests.length === 0 && !said) return null;

  const answer = () => {
    if (!asking) return;
    const { row, decision } = asking;
    setSaid(null);
    decide.mutate(
      { id: row.id, decision },
      {
        onSuccess: () => setSaid({ ok: true, text: t(decision === "confirm" ? "mem_cash_confirmed" : "mem_cash_rejected", { name: row.name }) }),
        onError: (e) => setSaid({ ok: false, text: t(ERR[(e as { code?: string }).code ?? ""] ?? "mem_err_generic") }),
        onSettled: () => setAsking(null),
      },
    );
  };

  return (
    <section className="card stack" aria-labelledby="cash-admin-title" data-section="cash-admin">
      <div className="stack-tight">
        <h2 className="title" id="cash-admin-title">{t("mem_cash_admin_title", { club: clubName })}</h2>
        <p className="muted small">{t("mem_cash_admin_sub")}</p>
      </div>
      {said && <p className={`notice${said.ok ? "" : " notice-error"}`} role={said.ok ? "status" : "alert"}>{said.text}</p>}
      {requests.length > 0 && (
        <ul className="rows">
          {requests.map((r) => (
            <li className="row" key={r.id}>
              <span className="row-text">
                <strong>{r.name}</strong>
                <span className="muted small">
                  {t(r.kind === "renew" ? "mem_cash_admin_renew" : "mem_cash_admin_join")} · {planName(t, r.plan)} · {daysName(t, r.day)}
                </span>
                <span className="small">
                  <strong>{money(r.amountCents, currency)}</strong> · {t("mem_cash_asked_on", { date: instantDay(r.createdAt, locale, timezone) })}
                </span>
              </span>
              <span className="actions">
                <button type="button" className="button button-small button-primary" disabled={decide.isPending} aria-label={t("mem_cash_confirm_label", { amount: money(r.amountCents, currency), name: r.name })} onClick={() => setAsking({ row: r, decision: "confirm" })}>
                  {t("mem_cash_confirm")}
                </button>
                <button type="button" className="button button-small button-quiet" disabled={decide.isPending} aria-label={t("mem_cash_reject_label", { name: r.name })} onClick={() => setAsking({ row: r, decision: "reject" })}>
                  {t("mem_cash_reject")}
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {asking && (
        <Dialog label={asking.decision === "confirm" ? t("mem_cash_confirm_title", { amount: money(asking.row.amountCents, currency), name: asking.row.name }) : t("mem_cash_reject_title", { name: asking.row.name })} onClose={() => !decide.isPending && setAsking(null)}>
          <h2>{asking.decision === "confirm" ? t("mem_cash_confirm_title", { amount: money(asking.row.amountCents, currency), name: asking.row.name }) : t("mem_cash_reject_title", { name: asking.row.name })}</h2>
          <p className="muted">{t(asking.decision === "confirm" ? "mem_cash_confirm_body" : "mem_cash_reject_body")}</p>
          <div className="actions">
            <button type="button" className={`button ${asking.decision === "confirm" ? "button-primary" : "button-danger"}`} disabled={decide.isPending} onClick={answer}>
              {decide.isPending ? t("processing") : t(asking.decision === "confirm" ? "mem_cash_confirm" : "mem_cash_reject")}
            </button>
            <button type="button" className="button button-quiet" disabled={decide.isPending} onClick={() => setAsking(null)}>{t("cancel")}</button>
          </div>
        </Dialog>
      )}
    </section>
  );
}
