// Reporting a post, a comment or a person (and, later, a Marketplace
// listing) in two taps: the reason, then "Send report" (the details are
// optional). Sent, it says who will look and how soon, and offers to block
// the person too: report first, then block, is the natural order.
import { useState } from "react";
import { Dialog } from "./Dialog.tsx";
import { Icon } from "./Icon.tsx";
import "../styles/social.css";
import { useSocialT } from "../screens/social/words.ts";
import { errorKey, isSerious, SOCIAL_REPORT_REASONS, type ReportReason } from "../screens/social/logic.ts";
import type { SocialKey } from "@luvallplay/i18n/social";

/** Reasons that may mean someone is in danger now: the sheet also says to call for help. */
const DANGER = new Set(["self_harm", "child_safety", "violence"]);

export function ReportSheet({
  title,
  send,
  onClose,
  block,
  reasons = SOCIAL_REPORT_REASONS,
  maxDetails = 1000,
}: {
  title: string;
  /** Sends the report; throws the API's error when it isn't taken. */
  send: (reason: ReportReason, details: string | null) => Promise<unknown>;
  onClose: () => void;
  /** Offered once the report is sent: the person's name and how to block them. */
  block?: { name: string; run: () => void };
  reasons?: readonly ReportReason[];
  maxDetails?: number;
}) {
  const { t } = useSocialT();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState("");
  const [state, setState] = useState<"choose" | "sending" | "sent">("choose");
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (!reason) return;
    setState("sending");
    setError(null);
    try {
      await send(reason, details.trim() || null);
      setState("sent");
    } catch (e) {
      const code = (e as { code?: string }).code;
      setError(code === "rate_limited" ? t("err_rate_limited") : code === "not_found" ? t(errorKey(code)) : t("report_failed"));
      setState("choose");
    }
  };

  return (
    <Dialog label={title} onClose={onClose} className="report-sheet">
      <h2>{title}</h2>
      {state === "sent" && reason ? (
        <>
          <p role="status" className="icon-line">
            <Icon name="check" size={20} />
            {t(isSerious(reason) ? "report_sent_serious" : "report_sent")}
          </p>
          {DANGER.has(reason) && <p className="notice">{t("report_sent_danger")}</p>}
          <div className="actions">
            {block && (
              <button type="button" className="button button-danger" onClick={() => { onClose(); block.run(); }}>
                {t("report_block_too", { name: block.name })}
              </button>
            )}
            <button type="button" className="button" onClick={onClose}>{t("close")}</button>
          </div>
        </>
      ) : reason === null ? (
        <>
          <p className="muted">{t("report_why")}</p>
          <ul className="rows report-reasons">
            {reasons.map((r) => (
              <li key={r}>
                <button type="button" className="report-reason" onClick={() => setReason(r)}>
                  <span>{t(`reason_${r}` as SocialKey)}</span>
                  <Icon name="chevronRight" size={20} />
                </button>
              </li>
            ))}
          </ul>
          <div className="actions">
            <button type="button" className="button" onClick={onClose}>{t("cancel")}</button>
          </div>
        </>
      ) : (
        <form className="stack" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          <p><strong>{t(`reason_${reason}` as SocialKey)}</strong></p>
          <label className="field">
            <span>{t("report_details")}</span>
            <textarea value={details} onChange={(e) => setDetails(e.target.value)} maxLength={maxDetails} rows={3} aria-describedby="report-details-hint" />
            <span className="field-hint muted small" id="report-details-hint">{t("report_details_hint")}</span>
          </label>
          {error && <p className="notice notice-error" role="alert">{error}</p>}
          <div className="actions">
            <button type="submit" className="button button-primary" disabled={state === "sending"}>
              {state === "sending" ? t("report_sending") : t("report_send")}
            </button>
            <button type="button" className="button button-quiet" disabled={state === "sending"} onClick={() => { setReason(null); setError(null); }}>
              {t("report_back")}
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
