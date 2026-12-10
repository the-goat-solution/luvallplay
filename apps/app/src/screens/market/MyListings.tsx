// My listings (/market/mine): what's new (someone wants to buy, a seller
// accepted, an answer, a change that took a request back), then the person's
// own listings, newest first, each with where it stands and what to do:
// accept or turn down a buyer, contact the accepted one or let them go,
// renew, mark sold, remove; a sold one says where its sale stands (the buyer to confirm, a rating to give).
// Above them the person's own ratings as a seller and as a buyer; below, what they bought from members.
// Reached from Browse and My profile.
import { useId, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Dialog } from "../../components/Dialog.tsx";
import { Icon } from "../../components/Icon.tsx";
import { LoadError } from "../../components/LoadError.tsx";
import { Bones } from "../../components/Skeleton.tsx";
import { dayLabel } from "../../lib/format.ts";
import { MARKET_LIMITS } from "@luvallplay/core/marketplace";
import { codeOf, useMarketActions, useMine, useNotices } from "./data.ts";
import { useMarketDialogs } from "./Dialogs.tsx";
import { Bought, MyRatings, TradeNote } from "./Trades.tsx";
import { PageSkeleton } from "../../components/Skeleton.tsx";
import { MarketGate } from "./Gate.tsx";
import { safePhoto } from "./ListingCard.tsx";
import { errorKey, localDay, noticeText, priceText, statusClass, type MineListing, type Notice } from "./logic.ts";
import { useMarketT, type MarketT } from "./words.ts";
import type { MarketKey } from "@luvallplay/i18n/market";
import { navV2 } from "../../lib/nav-v2-load.ts";

export default function MyListingsScreen() {
  return (
    <MarketGate need="joined" skeleton={<PageSkeleton />}>
      {() => <Mine />}
    </MarketGate>
  );
}

type Ask = { text: string; confirm: string; run: () => void; danger?: boolean };

function Mine() {
  const { t, locale } = useMarketT();
  const mine = useMine();
  const notices = useNotices();
  const [ask, setAsk] = useState<Ask | null>(null);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const say = (ok: boolean, text: string) => setSaid({ ok, text });
  const { dialogs, element } = useMarketDialogs();

  return (
    <section className="screen stack market" data-screen="nav_market" data-state={mine.data ? "ready" : mine.isError ? "error" : "loading"}>
      {/* The new navigation's top bar has Back. */}
      {!navV2 && (
        <Link to="/market" search={{}} className="back">
          <Icon name="chevronLeft" size={20} />
          {t("back_to_market")}
        </Link>
      )}
      <div className="market-head">
        <h1>{t("mine_title")}</h1>
        <Link to="/market/$id" params={{ id: "new" }} className="button button-primary button-small">{t("preview_sell")}</Link>
      </div>
      <div aria-live="polite" className="toast-area">
        {said && <p className={said.ok ? "notice" : "notice notice-error"} role={said.ok ? "status" : "alert"}>{said.text}</p>}
      </div>
      {element}
      <Notices notices={notices.data ?? []} t={t} />
      <MyRatings dialogs={dialogs} />
      {mine.isError && !mine.data ? (
        <LoadError onRetry={() => void mine.refetch()} />
      ) : !mine.data ? (
        <Bones spec="C260 C260" />
      ) : mine.data.length === 0 ? (
        <div className="card stack empty-state">
          <h2 className="title">{t("mine_empty")}</h2>
          <p className="muted">{t("mine_empty_body")}</p>
          <div>
            <Link to="/market/$id" params={{ id: "new" }} className="button button-primary">{t("preview_sell")}</Link>
          </div>
        </div>
      ) : (
        <ul className="stack market-mine">
          {mine.data.map((l) => (
            <li key={l.id}>
              <MineCard listing={l} t={t} locale={locale} ask={setAsk} say={say} />
            </li>
          ))}
        </ul>
      )}
      <Bought />
      <p className="small">
        <Link to="/market/$id" params={{ id: "rules" }} data-testid="market-rules-link">{t("rules_link")}</Link>
      </p>
      {ask && (
        <Dialog label={ask.text} onClose={() => setAsk(null)}>
          <p>{ask.text}</p>
          <div className="actions">
            <button type="button" className={ask.danger ? "button button-danger" : "button button-primary"} onClick={() => { setAsk(null); ask.run(); }}>{ask.confirm}</button>
            <button type="button" className="button" onClick={() => setAsk(null)}>{t("cancel")}</button>
          </div>
        </Dialog>
      )}
    </section>
  );
}

function Notices({ notices, t }: { notices: Notice[]; t: MarketT }) {
  const id = useId();
  const { noticeRead } = useMarketActions();
  const unread = notices.filter((n) => !n.read).slice(0, 5);
  if (unread.length === 0) return null;
  return (
    <section className="card stack" aria-labelledby={id}>
      <h2 id={id}>{t("notices_title")}</h2>
      <ul className="rows">
        {unread.map((n) => (
          <li key={n.id}>
            <Link to="/market/$id" params={{ id: String(n.listingId) }} className="row" onClick={() => noticeRead.mutate(n.id)}>
              <span className="row-text"><strong>{noticeText(n, t)}</strong></span>
              <Icon name="chevronRight" size={20} />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function MineCard({ listing: l, t, locale, ask, say }: { listing: MineListing; t: MarketT; locale: string; ask: (a: Ask) => void; say: (ok: boolean, text: string) => void }) {
  const actions = useMarketActions();
  const id = useId();
  const own = l.own;
  const status = own?.status ?? "active";
  const cover = safePhoto(l.photos[0]?.url);
  const done = (text: string) => ({ onSuccess: () => say(true, text), onError: (e: unknown) => say(false, t(errorKey(codeOf(e)))) });
  const open = l.commitments.filter((c) => c.state === "requested" || c.state === "confirmed");
  const live = status === "active" || status === "committed";
  // One buyer at a time: while an accept or a turn-down is on its way, neither can be pressed again.
  const deciding = actions.confirm.isPending || actions.decline.isPending;
  return (
    <article className="card stack market-mine-card" aria-labelledby={id} data-listing={l.id}>
      <div className="market-mine-head">
        <span className="market-photo market-photo-small">{cover ? <img src={cover} alt="" loading="lazy" /> : <Icon name="image" size={20} />}</span>
        <div className="row-text">
          <Link to="/market/$id" params={{ id: String(l.id) }} className="market-mine-title" id={id}>{l.title}</Link>
          <span className="market-price">{priceText(l.priceMinor, l.currency, t)}</span>
          <span className="muted small">{t("expires", { date: dayLabel(localDay(l.expiresAt), locale) })}</span>
        </div>
        <span className={statusClass(status)}>{t(`status_${status}` as MarketKey)}</span>
      </div>
      {own?.hidden && <p className="notice notice-error">{t("hidden")}</p>}
      {own?.photoCheck === "waiting" && <p className="notice">{t("photo_waiting")}</p>}
      {own?.photoCheck === "refused" && <p className="notice notice-error">{t("photo_refused")}</p>}
      {l.trade && <TradeNote trade={l.trade} listingId={l.id} t={t} />}
      {l.unanswered > 0 && (
        <Link to="/market/$id" params={{ id: String(l.id) }} className="small">{t("mine_unanswered", { n: l.unanswered })}</Link>
      )}
      {live && (
        <div className="stack-tight">
          <h3 className="market-mine-sub">{t("mine_buyers")}</h3>
          {open.length === 0 ? (
            <p className="muted small">{t("mine_no_buyers")}</p>
          ) : (
            <ul className="rows">
              {open.map((c) => (
                <li key={c.id} className="row market-buyer" data-commitment={c.id}>
                  <span className="row-text">
                    <strong>{c.buyer.displayName}</strong>
                    <span className="muted small">{c.state === "confirmed" ? t("mine_confirmed") : c.currentTerms ? t("mine_wants") : t("mine_old_terms")}</span>
                  </span>
                  {c.state === "requested" ? (
                    <span className="actions">
                      {c.currentTerms && status === "active" && (
                        <button
                          type="button"
                          className="button button-primary button-small"
                          disabled={deciding}
                          onClick={() => ask({ text: t("mine_confirm_q", { name: c.buyer.displayName }), confirm: t("act_accept"), run: () => actions.confirm.mutate({ commitmentId: c.id, listingId: l.id }, done(t("done_accept"))) })}
                        >
                          {t("act_accept")}
                        </button>
                      )}
                      <button
                        type="button"
                        className="button button-small"
                        disabled={deciding}
                        onClick={() => ask({ text: t("mine_decline_q", { name: c.buyer.displayName }), confirm: t("act_decline"), danger: true, run: () => actions.decline.mutate({ commitmentId: c.id, listingId: l.id }, done(t("done_decline"))) })}
                      >
                        {t("act_decline")}
                      </button>
                    </span>
                  ) : (
                    <span className="actions">
                      <Link to="/market/$id" params={{ id: String(l.id) }} className="button button-primary button-small">{t("act_contact_buyer")}</Link>
                      <button
                        type="button"
                        className="button button-small"
                        onClick={() => ask({ text: t("mine_release_q", { name: c.buyer.displayName }), confirm: t("act_release"), danger: true, run: () => actions.release.mutate(l.id, done(t("done_release"))) })}
                      >
                        {t("act_release")}
                      </button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div className="actions">
        {(status === "active" || status === "expired") && !own?.hidden && (
          <Link to="/market/$id" params={{ id: String(l.id) }} search={{ edit: 1 } as never} className="button button-small">{t("act_edit")}</Link>
        )}
        {(status === "active" || status === "expired") && own && own.renewals < MARKET_LIMITS.renewals && !own.hidden && (
          <button type="button" className="button button-small" disabled={actions.renew.isPending} onClick={() => actions.renew.mutate(l.id, done(t("done_renew")))}>{t("act_renew")}</button>
        )}
        {live && !own?.hidden && (
          <button type="button" className="button button-small" onClick={() => {
            // Sold to the buyer they accepted: the buyer is asked to confirm, then the two rate each other. Sold with nobody accepted: no rating.
            const buyer = l.commitments.find((c) => c.state === "confirmed")?.buyer.displayName;
            ask({ text: buyer ? t("act_sold_confirm_buyer", { name: buyer }) : t("act_sold_confirm_nobody"), confirm: t("act_sold"), run: () => actions.sold.mutate(l.id, done(t(buyer ? "done_sold_buyer" : "done_sold"))) });
          }}>{t("act_sold")}</button>
        )}
        {status !== "removed" && (
          <button type="button" className="button button-quiet button-small" onClick={() => ask({ text: t("act_remove_confirm"), confirm: t("act_remove"), danger: true, run: () => actions.remove.mutate(l.id, done(t("done_remove"))) })}>{t("act_remove")}</button>
        )}
      </div>
    </article>
  );
}
