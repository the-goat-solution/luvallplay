// A sale between two members, on the listing's own page (Marketplace v2; the four trade notifications all open
// /market/<listing>, so this is where each of them lands). What it shows is the trade's step for the person
// reading it (logic.ts tradeStep, from what the server allows: canConfirm, canDispute, canRate):
//   buyer, just sold:  "Did you get it?"  Yes, I got it / No, this didn't happen (asked again before it is sent)
//   seller, just sold: waiting for the buyer, and when it counts as received by itself
//   disputed:          what was said; nobody rates; the buyer may still say they got it
//   complete:          "Rate <name>" (1 to 5 stars, a comment or none), until the day the server gives
//   rated, one side:   your rating, and that it shows once both have rated or the 30 days end (blind); Edit while allowed
//   both rated:        both ratings; theirs can be reported
// Nobody can rate before the trade is complete: there is no Rate button until the server says canRate.
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Dialog } from "../../components/Dialog.tsx";
import { Icon } from "../../components/Icon.tsx";
import { OverflowMenu } from "../../components/OverflowMenu.tsx";
import { dayLabel } from "../../lib/format.ts";
import { codeOf, useMarketActions } from "./data.ts";
import type { MarketDialogs } from "./Dialogs.tsx";
import { errorKey, localDay, ratingEditable, textLength, tradeStep, type MarketMe, type Trade } from "./logic.ts";
import { Stars, StarsInput } from "./Stars.tsx";
import { useMarketT, type MarketT } from "./words.ts";

type Said = { ok: boolean; text: string } | null;

export function TradePanel({ trade, me, dialogs }: { trade: Trade; me: MarketMe; dialogs: MarketDialogs }) {
  const { t, locale } = useMarketT();
  const titleId = useId();
  const actions = useMarketActions();
  const [said, setSaid] = useState<Said>(null);
  const [disputing, setDisputing] = useState(false);
  // The question opens with the focus on its safe answer: Enter never sends "it didn't happen" by itself.
  const keep = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!disputing) return;
    const frame = requestAnimationFrame(() => keep.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [disputing]);
  const [rating, setRating] = useState(false);
  // What was chosen in the rating form is kept while this page is open: closing the sheet by mistake loses nothing.
  const [draft, setDraft] = useState<{ stars: number; comment: string } | null>(null);
  const step = tradeStep(trade);
  const name = trade.other?.displayName ?? t("former_member");
  const day = (iso: string | null | undefined) => (iso ? dayLabel(localDay(iso), locale) : "");
  const days = me.limits.tradeRatingDays ?? 30;
  const busy = actions.tradeConfirm.isPending || actions.tradeDispute.isPending;
  const refused = (e: unknown) => setSaid({ ok: false, text: t(errorKey(codeOf(e))) });
  const confirm = () => actions.tradeConfirm.mutate(trade.id, { onSuccess: () => setSaid({ ok: true, text: t("trade_confirm_done") }), onError: refused });
  const dispute = () =>
    actions.tradeDispute.mutate(trade.id, {
      onSuccess: () => { setDisputing(false); setSaid({ ok: true, text: t("trade_dispute_done") }); },
      onError: (e) => { setDisputing(false); refused(e); },
    });
  const openRating = () => {
    setSaid(null);
    setDraft((d) => d ?? { stars: trade.myRating?.stars ?? 0, comment: trade.myRating?.comment ?? "" });
    setRating(true);
  };
  const blind = t("ratings_blind_days", { n: days });
  const mine = trade.myRating;
  const theirs = trade.theirRating;

  let title: string;
  let body;
  switch (step) {
    case "confirm":
      title = t("trade_confirm_title");
      body = (
        <>
          <p>{t("trade_confirm_body", { name })}</p>
          <div className="actions">
            <button type="button" className="button button-primary" disabled={busy} onClick={confirm} data-testid="trade-confirm">
              {actions.tradeConfirm.isPending ? t("sending") : t("trade_confirm_yes")}
            </button>
            {trade.canDispute && (
              <button type="button" className="button" disabled={busy} onClick={() => setDisputing(true)} data-testid="trade-dispute">{t("trade_confirm_no")}</button>
            )}
          </div>
          <p className="muted small">{t("trade_confirm_by", { date: day(trade.confirmBy) })} {t("trade_then_rate")}</p>
        </>
      );
      break;
    case "awaiting":
      title = trade.role === "seller" ? t("trade_awaiting_title", { name }) : t("trade_awaiting_buyer_title");
      body = (
        <>
          <p>{trade.role === "seller" ? t("trade_awaiting_body", { name, date: day(trade.confirmBy) }) : t("trade_awaiting_buyer_body")}</p>
          <p className="muted small">{t("trade_rate_later")} {blind}</p>
        </>
      );
      break;
    case "disputed":
      title = trade.role === "buyer" ? t("trade_disputed_buyer_title") : t("trade_disputed_seller_title", { name });
      body = (
        <>
          <p>{t(trade.role === "buyer" ? "trade_disputed_buyer_body" : "trade_disputed_seller_body")}</p>
          {trade.role === "buyer" && trade.canConfirm && (
            <div className="actions">
              <button type="button" className="button" disabled={busy} onClick={confirm} data-testid="trade-confirm-after">{actions.tradeConfirm.isPending ? t("sending") : t("trade_disputed_confirm")}</button>
            </div>
          )}
        </>
      );
      break;
    case "rate":
      title = t("trade_rate_title", { name });
      body = (
        <>
          {trade.theirRated && <p className="market-state" data-testid="trade-their-rated"><Icon name="star" size={18} /><strong>{t("trade_their_rated", { name })}</strong></p>}
          <p>{t("trade_rate_body", { date: day(trade.ratingClosesAt) })}</p>
          <div className="actions">
            <button type="button" className="button button-primary" onClick={openRating} data-testid="trade-rate">{t("trade_rate_button", { name })}</button>
          </div>
          <p className="muted small">{blind}</p>
        </>
      );
      break;
    case "rated":
    case "done":
      title = step === "done" ? t("trade_done_title") : t("trade_rated_title", { name });
      body = (
        <>
          {mine && (
            <div className="trade-rating" data-testid="trade-my-rating">
              <p className="muted small">{t("trade_your_rating")}</p>
              <Stars value={mine.stars} size={18} label={t("stars_of_5", { n: mine.stars })} />
              {mine.comment && <p className="rating-comment">{mine.comment}</p>}
              {mine.state === "hidden" && <p className="notice notice-error">{t("trade_rating_hidden")}</p>}
            </div>
          )}
          {theirs ? (
            <div className="trade-rating" data-testid="trade-their-rating">
              <div className="rating-item-head">
                <div className="stack-tight">
                  <p className="muted small">{t("trade_their_rating", { name })}</p>
                  <Stars value={theirs.stars} size={18} label={t("stars_of_5", { n: theirs.stars })} />
                </div>
                <OverflowMenu label={t("menu_label")} items={[{ label: t("menu_report_rating"), onSelect: () => dialogs.report({ type: "trade_rating", id: theirs.id, title: t("report_rating"), author: null }) }]} />
              </div>
              {theirs.comment && <p className="rating-comment">{theirs.comment}</p>}
            </div>
          ) : step === "rated" ? (
            <p data-testid="trade-blind">{t("trade_rated_body", { name, date: day(trade.ratingClosesAt) })}</p>
          ) : mine ? (
            <p className="muted small">{t("trade_done_one_sided", { name })}</p>
          ) : null}
          {step === "done" && theirs && mine && <p className="muted small">{t("trade_done_body")}</p>}
          {step === "done" && theirs && !mine && trade.canRate && (
            <div className="actions"><button type="button" className="button button-primary" onClick={openRating}>{t("trade_rate_button", { name })}</button></div>
          )}
          {ratingEditable(mine) && (
            <div className="actions">
              <button type="button" className="button button-small" onClick={openRating} data-testid="trade-rate-edit">{t("trade_rating_edit")}</button>
              <span className="muted small">{t("trade_rating_edit_hint", { n: me.limits.ratingEditHours ?? 24 })}</span>
            </div>
          )}
        </>
      );
      break;
    case "closed":
      title = t("trade_closed_title");
      body = <p className="muted">{t("trade_closed_body", { n: days })}</p>;
      break;
    default:
      title = t("trade_cancelled_title");
      body = <p className="muted">{t("trade_cancelled_body")}</p>;
  }

  return (
    <section className="card card-pop stack trade-panel" aria-labelledby={titleId} data-testid="trade-panel" data-step={step} data-role={trade.role}>
      <h2 id={titleId}>{title}</h2>
      {body}
      {said && <p className={said.ok ? "notice" : "notice notice-error"} role={said.ok ? "status" : "alert"}>{said.text}</p>}
      {disputing && (
        <Dialog label={t("trade_dispute_title")} onClose={() => setDisputing(false)}>
          <h2>{t("trade_dispute_title")}</h2>
          <p>{t("trade_dispute_body", { name })}</p>
          <div className="actions">
            <button type="button" className="button button-danger" disabled={busy} onClick={dispute} data-testid="trade-dispute-send">{actions.tradeDispute.isPending ? t("sending") : t("trade_dispute_send")}</button>
            <button type="button" className="button" ref={keep} disabled={actions.tradeDispute.isPending} onClick={() => setDisputing(false)}>{t("cancel")}</button>
          </div>
        </Dialog>
      )}
      {rating && draft && (
        <RateDialog
          trade={trade}
          name={name}
          draft={draft}
          setDraft={setDraft}
          limit={me.limits.ratingComment ?? 300}
          blind={blind}
          t={t}
          onClose={() => setRating(false)}
          onDone={(edited) => {
            setRating(false);
            setDraft(null);
            setSaid({ ok: true, text: t(edited ? "trade_rating_saved" : "trade_rating_sent") });
          }}
        />
      )}
    </section>
  );
}

/** The rating form, as a sheet: stars (needed), a comment (optional, counted), what happens to it, Send. */
function RateDialog({ trade, name, draft, setDraft, limit, blind, t, onClose, onDone }: {
  trade: Trade; name: string; draft: { stars: number; comment: string }; setDraft: (d: { stars: number; comment: string }) => void;
  limit: number; blind: string; t: MarketT; onClose: () => void; onDone: (edited: boolean) => void;
}) {
  const id = useId();
  const { rate, rateEdit } = useMarketActions();
  const editing = !!trade.myRating;
  const action = editing ? rateEdit : rate;
  const [problem, setProblem] = useState<{ field: "stars" | "comment" | null; text: string } | null>(null);
  const alert = useRef<HTMLParagraphElement>(null);
  const length = textLength(draft.comment);
  const over = length - limit;
  useEffect(() => {
    if (problem && !problem.field) alert.current?.focus();
  }, [problem]);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (draft.stars < 1) return setProblem({ field: "stars", text: t("err_stars_invalid") });
    if (over > 0) return setProblem({ field: "comment", text: t("err_too_long") });
    setProblem(null);
    action.mutate(
      { tradeId: trade.id, stars: draft.stars, comment: draft.comment.trim() || null },
      {
        onSuccess: () => onDone(editing),
        onError: (err) => {
          const code = codeOf(err);
          setProblem({ field: code === "stars_invalid" ? "stars" : code === "too_long" || code === "not_allowed" ? "comment" : null, text: t(code === "not_allowed" ? "err_rating_not_allowed" : errorKey(code)) });
        },
      },
    );
  };
  const title = t(editing ? "rate_edit_title" : "rate_title", { name });
  return (
    <Dialog label={title} onClose={onClose} className="rate-dialog">
      <form className="stack" onSubmit={submit} noValidate data-testid="rate-form">
        <h2>{title}</h2>
        {trade.listing && <p className="muted small">{trade.listing.title}</p>}
        <div className="stack-tight">
          <span className="field-label" id={`${id}-stars-label`}>{t("rate_stars_label")}</span>
          <StarsInput value={draft.stars} onChange={(stars) => { setDraft({ ...draft, stars }); if (problem?.field === "stars") setProblem(null); }} t={t} invalid={problem?.field === "stars"} describedBy={`${id}-stars`} />
          <span className="field-hint small" id={`${id}-stars`}>
            {problem?.field === "stars" ? <span className="market-over" role="alert">{problem.text}</span> : <span className="muted" aria-live="polite">{draft.stars > 0 ? t(`rate_star_${draft.stars}` as "rate_star_1") : t("rate_stars_hint")}</span>}
          </span>
        </div>
        <label className="field">
          <span>{t("rate_comment_label")}</span>
          <textarea rows={3} value={draft.comment} onChange={(e) => setDraft({ ...draft, comment: e.target.value })} aria-describedby={`${id}-comment`} aria-invalid={over > 0 || problem?.field === "comment" || undefined} />
          <span className="field-hint small" id={`${id}-comment`}>
            {problem?.field === "comment" ? <span className="market-over" role="alert">{problem.text} </span> : <span className="muted">{t("rate_comment_hint")} </span>}
            {over > 0 ? <span className="market-over">{t("over", { n: over })}</span> : length > limit - 50 ? <span className="muted">{t("left", { n: limit - length })}</span> : null}
          </span>
        </label>
        <p className="notice rate-blind" data-testid="rate-blind">{editing ? t("rate_edit_note") : blind}</p>
        {problem && !problem.field && <p className="notice notice-error" role="alert" tabIndex={-1} ref={alert}>{problem.text}</p>}
        <div className="actions">
          <button type="submit" className="button button-primary" disabled={action.isPending} data-testid="rate-send">
            {action.isPending ? t("sending") : t(editing ? "act_save" : "rate_send")}
          </button>
          <button type="button" className="button" onClick={onClose}>{t("cancel")}</button>
        </div>
      </form>
    </Dialog>
  );
}
