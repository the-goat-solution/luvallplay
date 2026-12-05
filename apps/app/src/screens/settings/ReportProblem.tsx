// Report a problem: Settings → About. A sheet where the person says what went wrong (something doesn't work, or an error
// message they saw) in their own words; the app adds its build, the phone's system and the screen they came from, and
// Luvallplay's platform staff are emailed. Its own chunk, fetched when the sheet opens, so the first screen carries none of it.
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { api } from "../../app.ts";
import { Dialog } from "../../components/Dialog.tsx";
import { BUILD_ID } from "../../lib/build.ts";
import { platform } from "../../lib/native/platform.ts";
import type { T } from "../../lib/messages.ts";

type Kind = "bug" | "error";
const MIN_WORDS = 5;

export default function ReportProblem({ t, from, onClose }: { t: T; from: string; onClose: () => void }) {
  const [kind, setKind] = useState<Kind>("bug");
  const [message, setMessage] = useState("");
  const send = useMutation({
    mutationFn: () => api.account.bugReport({ kind, message: message.trim(), screen: from.split(/[?#]/)[0], build: BUILD_ID, platform: platform() }),
  });
  const tooShort = message.trim().length < MIN_WORDS;
  return (
    <Dialog label={t("report_title")} onClose={onClose} className="sheet">
      <h2>{t("report_title")}</h2>
      {send.isSuccess ? (
        <>
          <p role="status">{t("report_sent")}</p>
          <div><button type="button" className="button button-primary" onClick={onClose}>{t("close")}</button></div>
        </>
      ) : (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (!tooShort && !send.isPending) send.mutate();
          }}
        >
          <p className="muted">{t("report_hint")}</p>
          <div className="choice-row" role="radiogroup" aria-label={t("report_kind")}>
            {(["bug", "error"] as const).map((k) => (
              <label className="choice" key={k}>
                <input type="radio" name="report-kind" value={k} checked={kind === k} onChange={() => setKind(k)} />
                <span>{t(k === "bug" ? "report_kind_bug" : "report_kind_error")}</span>
              </label>
            ))}
          </div>
          <label className="field">
            <span>{t("report_message")}</span>
            <textarea value={message} onChange={(e) => setMessage(e.target.value)} maxLength={2000} rows={5} required aria-describedby="report-privacy" />
          </label>
          <p className="muted small" id="report-privacy">{t("report_privacy")}</p>
          {send.isError && <p className="error" role="alert">{t("report_error")}</p>}
          <div className="actions">
            <button type="submit" className="button button-primary" disabled={tooShort || send.isPending}>{send.isPending ? t("report_sending") : t("report_send")}</button>
            <button type="button" className="button button-quiet" onClick={onClose}>{t("close")}</button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
