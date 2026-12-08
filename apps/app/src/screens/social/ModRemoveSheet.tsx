// "Take down as moderator" (build sheet item C7): the reason, an optional note, then Take down. The server files it as
// the moderator's own report and hides it through the review queue, so it is logged, can be undone from Admin,
// Moderation, and its author is told. Its own chunk: Dialogs.tsx loads it on the first "Take down".
import { useState } from "react";
import { Dialog } from "../../components/Dialog.tsx";
import { SOCIAL_REPORT_REASONS, type ReportReason } from "./logic.ts";
import { useSafetyT, useSocialT } from "./words.ts";
import { removeErrorKey } from "./safety.ts";
import type { SocialKey } from "@luvallplay/i18n/social";

export type RemoveAsk = { kind: "post" | "comment"; id: number; postId: number };

export default function ModRemoveSheet({ ask, send, onClose, onDone }: {
  ask: RemoveAsk;
  /** Sends it; throws the API's error when it isn't taken. */
  send: (reason: ReportReason, details: string | null) => Promise<unknown>;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useSocialT();
  const s = useSafetyT();
  const [reason, setReason] = useState<ReportReason | "">("");
  const [details, setDetails] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const title = s(ask.kind === "post" ? "mod_remove_post_title" : "mod_remove_comment_title");

  const submit = async () => {
    if (!reason) return;
    setSending(true);
    setError(null);
    try {
      await send(reason, details.trim() || null);
      onDone();
    } catch (e) {
      setError(s(removeErrorKey((e as { code?: string } | null)?.code)));
      setSending(false);
    }
  };

  return (
    <Dialog label={title} onClose={onClose} className="report-sheet">
      <h2>{title}</h2>
      <p className="muted">{s("mod_remove_body")}</p>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <label className="field">
          <span>{s("mod_remove_why")}</span>
          <select value={reason} required onChange={(e) => setReason(e.target.value as ReportReason)}>
            <option value="" disabled />
            {SOCIAL_REPORT_REASONS.map((r) => <option key={r} value={r}>{t(`reason_${r}` as SocialKey)}</option>)}
          </select>
        </label>
        <label className="field">
          <span>{t("report_details")}</span>
          <textarea value={details} onChange={(e) => setDetails(e.target.value)} maxLength={1000} rows={3} />
        </label>
        {error && <p className="notice notice-error" role="alert">{error}</p>}
        <div className="actions">
          <button type="submit" className="button button-danger" disabled={sending || !reason}>{s(sending ? "mod_remove_sending" : "mod_remove_send")}</button>
          <button type="button" className="button" disabled={sending} onClick={onClose}>{s("cancel")}</button>
        </div>
      </form>
    </Dialog>
  );
}
