// The sheets a listing's "···" menus open: report (two taps, the shared
// ReportSheet, with "Selling something that isn't allowed" first) and block
// (by the person's Marketplace id: said plainly what it does, then done).
// One host per screen, with the line that says what just happened.
import { useRef, useState, type ReactNode } from "react";
import { Dialog } from "../../components/Dialog.tsx";
import { ReportSheet } from "../../components/ReportSheet.tsx";
import { codeOf, useMarketActions } from "./data.ts";
import { errorKey, MARKET_REPORT_REASONS, RATING_REPORT_REASONS } from "./logic.ts";
import { useMarketT } from "./words.ts";

type Who = { publicId: string; displayName: string };
type ReportAsk = { type: "listing" | "question" | "answer" | "trade_rating"; id: number; title: string; author: Who | null };

export type MarketDialogs = {
  report: (ask: ReportAsk) => void;
  /** `seller`: the listing's own seller (the page then says what happened, as the listing is gone for them). */
  block: (who: Who, seller: boolean) => void;
};

export function useMarketDialogs(opts: { onBlocked?: (who: Who, seller: boolean) => void } = {}): { dialogs: MarketDialogs; element: ReactNode } {
  const { t } = useMarketT();
  const actions = useMarketActions();
  const [report, setReport] = useState<ReportAsk | null>(null);
  const [block, setBlock] = useState<{ who: Who; seller: boolean } | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const timer = useRef(0);
  const say = (ok: boolean, text: string) => {
    setMessage({ ok, text });
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setMessage(null), 5000);
  };

  const runBlock = ({ who, seller }: { who: Who; seller: boolean }) =>
    actions.block.mutate(who.publicId, {
      onSuccess: () => {
        setBlock(null);
        say(true, t("blocked_done", { name: who.displayName }));
        opts.onBlocked?.(who, seller);
      },
      onError: (e) => {
        setBlock(null);
        say(false, t(errorKey(codeOf(e))));
      },
    });

  const element = (
    <>
      <div aria-live="polite" className="toast-area">
        {message && <p className={`notice${message.ok ? "" : " notice-error"}`} role={message.ok ? "status" : "alert"}>{message.text}</p>}
      </div>
      {report && (
        <ReportSheet
          title={report.title}
          reasons={report.type === "trade_rating" ? RATING_REPORT_REASONS : MARKET_REPORT_REASONS}
          onClose={() => setReport(null)}
          send={(reason, details) => actions.report.mutateAsync({ targetType: report.type, targetId: report.id, reason, details })}
          block={report.author ? { name: report.author.displayName, run: () => setBlock({ who: report.author as Who, seller: report.type !== "question" }) } : undefined}
        />
      )}
      {block && (
        <Dialog label={t("block_title", { name: block.who.displayName })} onClose={() => setBlock(null)}>
          <h2>{t("block_title", { name: block.who.displayName })}</h2>
          <p>{t("block_body")}</p>
          <div className="actions">
            <button type="button" className="button button-danger" disabled={actions.block.isPending} onClick={() => runBlock(block)}>{t("block_confirm")}</button>
            <button type="button" className="button" onClick={() => setBlock(null)}>{t("cancel")}</button>
          </div>
        </Dialog>
      )}
    </>
  );
  return { dialogs: { report: setReport, block: (who, seller) => setBlock({ who, seller }) }, element };
}
