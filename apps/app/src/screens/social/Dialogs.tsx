// The sheets every Social screen opens from a "···" menu: report (two taps),
// block (said plainly what it does, then done), delete (asked once). One
// host per screen, with the line that says what just happened. A moderator's
// "Take down" (build sheet C7) opens its own sheet, fetched on first use.
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useRouter } from "@tanstack/react-router";
import { Dialog } from "../../components/Dialog.tsx";
import { ReportSheet } from "../../components/ReportSheet.tsx";
import { codeOf, useSocialActions } from "./data.ts";
import { errorKey } from "./logic.ts";
import { useSafetyT, useSocialT, useThreadsT } from "./words.ts";
import type { RemoveAsk } from "./ModRemoveSheet.tsx";
import { goesBack } from "../../lib/back.ts";

type Who = { publicId: string; displayName: string };
type ReportAsk = { type: "post" | "comment" | "profile" | "tag" | "club_cover"; id: number | string; title: string; author: Who | null };
const ModRemoveSheet = lazy(() => import("./ModRemoveSheet.tsx"));
type DeleteAsk = { kind: "post"; id: number } | { kind: "comment"; id: number; postId: number };

export type SocialDialogs = {
  report: (ask: ReportAsk) => void;
  block: (who: Who) => void;
  confirmDelete: (ask: DeleteAsk) => void;
  modRemove: (ask: RemoveAsk) => void;
};

/**
 * After a block or a delete took the item that opened the menu off the page,
 * focus would fall to <body>: it goes to the page's heading instead, so a
 * screen reader carries on from the top of what is left (and hears the
 * line that says what happened, in the status area).
 */
function focusHeadingIfLost() {
  // The item and the sheet leave the page over the next renders: watch for a short while, and only ever take focus from <body>.
  let tries = 0;
  const check = () => {
    const lost = !document.activeElement || document.activeElement === document.body;
    if (lost) document.querySelector<HTMLElement>('[data-screen="nav_community"] h1')?.focus();
    else if (++tries < 12) window.setTimeout(check, 50);
  };
  window.setTimeout(check, 0);
}

/** A person's page or a post's page after its author was blocked from there: what happened, said as the heading, and the way back. */
export function BlockedNotice({ name }: { name: string }) {
  const router = useRouter();
  const { t } = useSocialT();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <section className="screen stack social" data-screen="nav_community" data-state="blocked">
      <div className="card stack empty-state" role="status">
        <h1 className="title" ref={heading} tabIndex={-1}>{t("blocked_page", { name })}</h1>
        <p>{t("block_body")}</p>
        <Link to="/community" onClick={goesBack(router, "/community")} className="button button-primary">{t("back_to_feed")}</Link>
      </div>
    </section>
  );
}

export function useSocialDialogs(opts: { onBlocked?: (who: Who) => void; onDeleted?: (ask: DeleteAsk) => void } = {}): { dialogs: SocialDialogs; element: ReactNode } {
  const { t } = useSocialT();
  const th = useThreadsT();
  const s = useSafetyT();
  const actions = useSocialActions();
  const [remove, setRemove] = useState<RemoveAsk | null>(null);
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

  const dialogs: SocialDialogs = { report: setReport, block: setBlock, confirmDelete: setDel, modRemove: setRemove };

  const runBlock = (who: Who) =>
    actions.block.mutate(who.publicId, {
      onSuccess: () => {
        setBlock(null);
        say(true, t("blocked_done", { name: who.displayName }));
        if (opts.onBlocked) opts.onBlocked(who);
        else focusHeadingIfLost();
      },
      onError: (e) => say(false, t(errorKey(codeOf(e)))),
    });

  const runDelete = (ask: DeleteAsk) => {
    const done = {
      onSuccess: () => {
        setDel(null);
        say(true, t("deleted"));
        if (opts.onDeleted) opts.onDeleted(ask);
        else focusHeadingIfLost();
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
      {remove && (
        <Suspense fallback={null}>
          <ModRemoveSheet
            ask={remove}
            onClose={() => setRemove(null)}
            send={(reason, details) => actions.modRemove.mutateAsync({ targetType: remove.kind, targetId: remove.id, reason, details })}
            onDone={() => {
              setRemove(null);
              say(true, s("mod_removed"));
              focusHeadingIfLost();
            }}
          />
        </Suspense>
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
          {del.kind === "comment" && <p className="muted small">{th("delete_comment_replies")}</p>}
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
