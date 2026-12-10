// A person's own listings as a list (docs/design/app-restructure), for their profile's Marketplace tab and Me's
// Listings tab: everything for sale now (active, and those a buyer is accepted for), each a row (photo, title, price,
// where it stands, and who is waiting: buyers to answer, questions to answer) that opens the listing; then what is
// over (sold, expired), quieter; and the way to "My listings", where a listing is managed (accept a buyer, renew,
// mark sold, remove). Self-contained:
// - no Marketplace: nothing (the caller shows no tab for it);
// - access, not joined: one sentence and Join the Marketplace;
// - joined, nothing listed: says so, and Sell something;
// - loading: its own shape; a failure: LoadError compact.
import { useId } from "react";
import { Link } from "@tanstack/react-router";
import { hub } from "@luvallplay/i18n/hub";
import type { MarketKey } from "@luvallplay/i18n/market";
import { Icon } from "../../components/Icon.tsx";
import { LoadError } from "../../components/LoadError.tsx";
import { useNs } from "../../lib/ns-words.ts";
import { useMarketMe, useMine } from "./data.ts";
import { groupMine, priceText, safePhoto, statusClass, type MineListing } from "./logic.ts";
import { Bought, MyRatings, tradeStatus } from "./Trades.tsx";
import { useMarketT, type MarketT } from "./words.ts";
import "../../styles/market.css";

type W = ReturnType<typeof useNs<"hub", keyof typeof hub.en>>;

export default function MineList() {
  const { t } = useMarketT();
  const w = useNs("hub", hub);
  const me = useMarketMe();
  const joined = me.state === "on";
  const mine = useMine(joined);
  const currentId = useId();
  const endedId = useId();

  if (me.state === "off") return null;
  if (me.state === "error") return <LoadError compact onRetry={me.retry} />;
  if (me.state === "join" || me.state === "rules") {
    return (
      <div className="card stack empty-state" data-testid="mine-list-join">
        <p className="muted">{w("listings_join")}</p>
        <div>
          <Link to="/market/$id" params={{ id: "join" }} className="button button-primary">{t(me.state === "rules" ? "preview_rules_open" : "preview_join")}</Link>
        </div>
      </div>
    );
  }
  // Paused by a moderator: "My listings" says so, and what to do.
  if (me.state === "suspended") return <Manage w={w} />;
  if (mine.isError && !mine.data) return <LoadError compact onRetry={() => void mine.refetch()} />;
  if (me.state === "loading" || !mine.data) {
    return (
      <div aria-busy="true">
        <p className="visually-hidden" role="status">{t("loading")}</p>
        <ul className="rows mine-rows" aria-hidden="true">
          {Array.from({ length: 3 }, (_, i) => <li key={i} className="skeleton mine-row-skeleton" />)}
        </ul>
      </div>
    );
  }

  const { current, ended } = groupMine(mine.data);
  return (
    <div className="stack mine-list" data-testid="mine-list">
      <MyRatings />
      <section className="stack-tight" aria-labelledby={currentId}>
        <div className="card-head mine-list-head">
          <h2 id={currentId} className="section-title">{w("listings_current_n", { n: current.length })}</h2>
          <Link to="/market/$id" params={{ id: "new" }} className="button button-primary button-small">{t("preview_sell")}</Link>
        </div>
        {current.length === 0 ? (
          <div className="stack-tight" data-testid="mine-list-empty">
            <p><strong>{w("listings_none")}</strong></p>
            <p className="muted">{w("listings_none_body")}</p>
          </div>
        ) : (
          <ul className="rows mine-rows">
            {current.map((l) => <Row key={l.id} listing={l} t={t} w={w} />)}
          </ul>
        )}
      </section>
      {ended.length > 0 && (
        <section className="stack-tight mine-ended" aria-labelledby={endedId}>
          <h2 id={endedId} className="section-title">{w("listings_ended_n", { n: ended.length })}</h2>
          <ul className="rows mine-rows">
            {ended.map((l) => <Row key={l.id} listing={l} t={t} w={w} />)}
          </ul>
        </section>
      )}
      <Bought />
      {mine.data.length > 0 && <Manage w={w} />}
    </div>
  );
}

function Manage({ w }: { w: W }) {
  return (
    <div>
      <Link to="/market/$id" params={{ id: "mine" }} className="button" data-testid="mine-list-manage">
        {w("listings_manage")}
        <Icon name="chevronRight" size={18} />
      </Link>
    </div>
  );
}

/** One listing: the whole row opens it. Who is waiting on the seller is said in words, not only as a number. */
function Row({ listing: l, t, w }: { listing: MineListing; t: MarketT; w: W }) {
  const status = l.own?.status ?? "active";
  const cover = safePhoto(l.photos[0]?.url);
  const buyers = l.commitments.filter((c) => c.state === "requested").length;
  const waiting = [
    buyers > 0 ? (buyers === 1 ? w("listings_buyers_one") : w("listings_buyers", { n: buyers })) : null,
    l.unanswered > 0 ? (l.unanswered === 1 ? w("listings_questions_one") : w("listings_questions", { n: l.unanswered })) : null,
  ].filter(Boolean);
  return (
    <li>
      <Link to="/market/$id" params={{ id: String(l.id) }} className="row mine-row" data-listing={l.id} data-status={status}>
        <span className="market-photo market-photo-small">{cover ? <img src={cover} alt="" loading="lazy" decoding="async" /> : <Icon name="image" size={20} />}</span>
        <span className="row-text">
          <strong className="mine-row-title">{l.title}</strong>
          <span className="market-price">{priceText(l.priceMinor, l.currency, t)}</span>
          {waiting.length > 0 && <span className="small mine-row-waiting">{waiting.join(" · ")}</span>}
          {l.trade && <span className="small mine-row-waiting" data-testid="mine-row-trade">{tradeStatus(l.trade, t)}</span>}
        </span>
        <span className={statusClass(status)}>{t(`status_${status}` as MarketKey)}</span>
        <Icon name="chevronRight" size={20} />
      </Link>
    </li>
  );
}
