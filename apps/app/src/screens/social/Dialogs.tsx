// The sheets every Social screen opens from a "···" menu: report (two taps),
// block (said plainly what it does, then done), delete (asked once). One
// host per screen, with the line that says what just happened.
import { useRef, useState, type ReactNode } from "react";
import { Dialog } from "../../components/Dialog.tsx";
import { ReportSheet } from "../../components/ReportSheet.tsx";
import { codeOf, useSocialActions } from "./data.ts";
import { errorKey } from "./logic.ts";
import { useSocialT } from "./words.ts";

type Who = { publicId: string; displayName: string };
type ReportAsk = { type: "post" | "comment" | "profile"; id: number | string; title: string; author: Who | null };
type DeleteAsk = { kind: "post"; id: number } | { kind: "comment"; id: number; postId: number };

export type SocialDialogs = {
  report: (ask: ReportAsk) => void;
  block: (who: Who) => void;
  confirmDelete: (ask: DeleteAsk) => void;
};

export function useSocialDialogs(opts: { onBlocked?: (who: Who) => void; onDeleted?: (ask: DeleteAsk) => void } = {}): { dialogs: SocialDialogs; element: ReactNode } {
  const { t } = useSocialT();
  const actions = useSocialActions();
  const [report, setReport] = useState<ReportAsk | null>(null);
  const [block, setBlock] = useState<Who | null>(null);
  const [del, setDel] = useState<DeleteAsk | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const timer = useRef(0);
  const say = (ok: boolean, text: string) => {
    setMessage({ ok, text });
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setMessage(null), 5000);
  };

  const dialogs: SocialDialogs = { report: setReport, block: setBlock, confirmDelete: setDel };

  const runBlock = (who: Who) =>
    actions.block.mutate(who.publicId, {
      onSuccess: () => {
        setBlock(null);
        say(true, t("blocked_done", { name: who.displayName }));
        opts.onBlocked?.(who);
      },
      onError: (e) => say(false, t(errorKey(codeOf(e)))),
    });

  const runDelete = (ask: DeleteAsk) => {
    const done = {
      onSuccess: () => {
        setDel(null);
        say(true, t("deleted"));
        opts.onDeleted?.(ask);
      },
      onError: (e: unknown) => {
        setDel(null);
        say(false, t(errorKey(codeOf(e))));
      },
    };
    if (ask.kind === "post") actions.deletePost.mutate(ask.id, done);
    else actions.deleteComment.mutate({ id: ask.id, postId: ask.postId }, done);
  };

  const element = (
    <>
      <div aria-live="polite" className="toast-area">
        {message && <p className={`notice${message.ok ? "" : " notice-error"}`} role={message.ok ? "status" : "alert"}>{message.text}</p>}
      </div>
      {report && (
        <ReportSheet
          title={report.title}
          onClose={() => setReport(null)}
          send={(reason, details) => actions.report.mutateAsync({ targetType: report.type, targetId: report.id, reason, details })}
          block={report.author ? { name: report.author.displayName, run: () => setBlock(report.author) } : undefined}
        />
      )}
      {block && (
        <Dialog label={t("block_title", { name: block.displayName })} onClose={() => setBlock(null)}>
          <h2>{t("block_title", { name: block.displayName })}</h2>
          <p>{t("block_body")}</p>
          <div className="actions">
            <button type="button" className="button button-danger" disabled={actions.block.isPending} onClick={() => runBlock(block)}>{t("block_confirm")}</button>
            <button type="button" className="button" onClick={() => setBlock(null)}>{t("cancel")}</button>
          </div>
        </Dialog>
      )}
      {del && (
        <Dialog label={t(del.kind === "post" ? "delete_post_q" : "delete_comment_q")} onClose={() => setDel(null)}>
          <p>{t(del.kind === "post" ? "delete_post_q" : "delete_comment_q")}</p>
          <div className="actions">
            <button type="button" className="button button-danger" disabled={actions.deletePost.isPending || actions.deleteComment.isPending} onClick={() => runDelete(del)}>{t("delete")}</button>
            <button type="button" className="button" onClick={() => setDel(null)}>{t("cancel")}</button>
          </div>
        </Dialog>
      )}
    </>
  );
  return { dialogs, element };
}
