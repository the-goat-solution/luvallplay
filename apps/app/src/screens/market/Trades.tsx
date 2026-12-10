// The person's own side of trade ratings, for My listings, their profile's Listings tab and Me's (Marketplace v2):
// - MyRatings: their own public ratings, as a seller and as a buyer, and what people said (opened on demand);
// - Bought: what they bought from members (the only list of it: market.trades with their role "buyer"), each
//   with where it stands ("Did you get it?", "Rate the seller", "Rated") and the way to the listing, where it is done;
// - tradeStatus: the same few words for a sold listing's row.
import { useId, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Icon } from "../../components/Icon.tsx";
import { LoadError } from "../../components/LoadError.tsx";
import { useMyProfile, useTrades } from "./data.ts";
import type { MarketDialogs } from "./Dialogs.tsx";
import { priceText, safePhoto, tradeNeedsMe, tradeStep, type MarketT, type Trade } from "./logic.ts";
import { RatingsList, RatingsSummary } from "./Ratings.tsx";
import { useMarketT } from "./words.ts";

/** Where a trade stands for the person reading it, in a few words. */
export function tradeStatus(trade: Trade, t: MarketT): string {
  const step = tradeStep(trade);
  if (step === "confirm") return t("trade_status_confirm");
  if (step === "awaiting") return t("trade_status_awaiting");
  if (step === "disputed") return t("trade_status_disputed");
  if (step === "rate") return t(trade.role === "seller" ? "trade_status_rate_buyer" : "trade_status_rate_seller");
  if (step === "rated") return t("trade_status_rated");
  if (step === "done") return t("trade_status_done");
  if (step === "cancelled") return t("trade_status_cancelled");
  return t("trade_status_closed");
}

/** A sold listing's trade, as a line that opens the listing; marked when it waits on the person. */
export function TradeNote({ trade, listingId, t }: { trade: Trade; listingId: number; t: MarketT }) {
  const waits = tradeNeedsMe(trade);
  return (
    <Link to="/market/$id" params={{ id: String(listingId) }} className={`small trade-note${waits ? " trade-note-waits" : ""}`} data-testid="trade-note" data-step={tradeStep(trade)}>
      {waits && <Icon name="star" size={16} />}
      {tradeStatus(trade, t)}
    </Link>
  );
}

/** The person's own ratings, with the list on demand. Nothing while it loads or when they haven't joined. */
export function MyRatings({ dialogs }: { dialogs?: MarketDialogs }) {
  const { t, lang } = useMarketT();
  const titleId = useId();
  const listId = useId();
  const profile = useMyProfile();
  const [open, setOpen] = useState(false);
  if (!profile.data?.member) return null;
  const { member, ratings, completedTrades } = profile.data;
  const count = ratings.overall.count;
  return (
    <>
      <section className="card stack-tight my-ratings" aria-labelledby={titleId} data-testid="my-ratings">
        <h2 id={titleId} className="section-title">{t("ratings_mine_title")}</h2>
        <RatingsSummary ratings={ratings} completed={completedTrades} t={t} lang={lang} />
        {count === 0 ? (
          <p className="muted small">{t("ratings_mine_none")}</p>
        ) : (
          <div>
            <button type="button" className="button button-quiet button-small seller-head-more" aria-expanded={open} aria-controls={listId} onClick={() => setOpen(!open)} data-testid="my-ratings-toggle">
              {open ? t("ratings_hide") : t("ratings_show", { n: count })}
              <Icon name="chevronDown" size={18} className={open ? "turned" : undefined} />
            </button>
          </div>
        )}
      </section>
      <div id={listId} hidden={!open}>{open && <RatingsList publicId={member.publicId} summary={ratings} dialogs={dialogs} />}</div>
    </>
  );
}

/** What the person bought from members, newest first. Nothing at all when they bought nothing. */
export function Bought() {
  const { t } = useMarketT();
  const titleId = useId();
  const trades = useTrades();
  if (trades.isError && !trades.data) return <LoadError compact onRetry={() => void trades.refetch()} />;
  const bought = (trades.data ?? []).filter((x) => x.role === "buyer" && x.status !== "cancelled");
  if (bought.length === 0) return null;
  return (
    <section className="card stack-tight" aria-labelledby={titleId} data-testid="market-bought">
      <h2 id={titleId} className="section-title">{t("bought_title_n", { n: bought.length })}</h2>
      <ul className="rows mine-rows">
        {bought.map((trade) => {
          const cover = safePhoto(trade.listing?.cover?.url);
          const waits = tradeNeedsMe(trade);
          const inner = (
            <>
              <span className="market-photo market-photo-small">{cover ? <img src={cover} alt="" loading="lazy" decoding="async" /> : <Icon name="image" size={20} />}</span>
              <span className="row-text">
                <strong className="mine-row-title">{trade.listing?.title ?? t("notice_untitled")}</strong>
                {trade.listing && <span className="market-price">{priceText(trade.listing.priceMinor, trade.listing.currency, t)}</span>}
                <span className="small muted">{t("bought_from", { name: trade.other?.displayName ?? t("former_member") })}</span>
              </span>
              <span className={waits ? "status status-ending" : "status"}>{tradeStatus(trade, t)}</span>
            </>
          );
          return (
            <li key={trade.id}>
              {trade.listing ? (
                <Link to="/market/$id" params={{ id: String(trade.listing.id) }} className="row mine-row" data-trade={trade.id} data-step={tradeStep(trade)}>
                  {inner}
                  <Icon name="chevronRight" size={20} />
                </Link>
              ) : (
                <div className="row mine-row" data-trade={trade.id}>{inner}</div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
