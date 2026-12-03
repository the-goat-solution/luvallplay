// An ask to pay in cash, waiting for the club to confirm it has the cash: what was asked for, what to hand over, that
// nothing is booked (no member access) until then, and withdrawing it (with a confirmation). `inline`: inside the
// membership card (a renewal), not a card of its own (joining).
import { useState } from "react";
import { Dialog } from "../../components/Dialog.tsx";
import { instantDay, money } from "../../lib/format.ts";
import { daysName, planName } from "../me/parts.tsx";
import { useMembershipPlace } from "./words.ts";
import { useCashWithdraw, type CashRequest } from "./data.ts";

export function CashPending({ request, inline = false, onDone }: { request: CashRequest; inline?: boolean; onDone?: (text: string) => void }) {
  const { t, locale, currency, timezone } = useMembershipPlace();
  const withdraw = useCashWithdraw();
  const [asking, setAsking] = useState(false);
  const vars = { plan: planName(t, request.plan), day: daysName(t, request.day), amount: money(request.amountCents, currency) };
  // Inside the membership card it sits under that card's own heading.
  const Heading = inline ? "h3" : "h2";
  const body = (
    <>
      <div className="card-head">
        <div className="stack-tight">
          <Heading className={inline ? "heading" : "title"} id={`cash-${request.id}`}>{t("mem_cash_pending_title")}</Heading>
          <p className="muted small">{t("mem_cash_asked_on", { date: instantDay(request.createdAt, locale, timezone) })}</p>
        </div>
        <span className="status status-pending">{t("mem_cash_status")}</span>
      </div>
      <p>{t(request.kind === "renew" ? "mem_cash_pending_renew" : "mem_cash_pending_join", vars)}</p>
      {withdraw.isError && <p className="notice notice-error" role="alert">{t("mem_err_generic")}</p>}
      <div>
        <button type="button" className="button button-quiet button-small" disabled={withdraw.isPending} onClick={() => setAsking(true)}>{t("mem_cash_withdraw")}</button>
      </div>
      {asking && (
        <Dialog label={t("mem_cash_withdraw_title")} onClose={() => setAsking(false)}>
          <h2>{t("mem_cash_withdraw_title")}</h2>
          <p className="muted">{t("mem_cash_withdraw_body")}</p>
          <div className="actions">
            <button type="button" className="button button-primary" onClick={() => setAsking(false)}>{t("mem_cash_keep")}</button>
            <button
              type="button"
              className="button button-danger"
              disabled={withdraw.isPending}
              onClick={() =>
                withdraw.mutate(undefined, {
                  onSuccess: () => {
                    setAsking(false);
                    onDone?.(t("mem_cash_withdrawn"));
                  },
                  onError: () => setAsking(false),
                })
              }
            >
              {withdraw.isPending ? t("processing") : t("mem_cash_withdraw_yes")}
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
  return inline ? (
    <div className="notice stack-tight" role="group" aria-labelledby={`cash-${request.id}`}>{body}</div>
  ) : (
    <section className="card stack membership" aria-labelledby={`cash-${request.id}`} data-state="cash-pending">{body}</section>
  );
}
