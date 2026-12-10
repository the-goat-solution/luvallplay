// The Marketplace (/market), Community's Marketplace tab (screens/community/Hub.tsx
// draws the title, the person's picture and the tabs): listings in the person's Marketplace clubs,
// newest first, as a grid of photo tiles (two columns on a phone, more with
// room). Above it: search, and the sport and category filters as rows of
// chips that scroll sideways. The filters live in the address, so Back and
// a shared link keep them. Empty, it says so for the sport chosen and offers
// the one thing that helps: listing something.
import { useEffect, useId, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { LoadError } from "../../components/LoadError.tsx";
import { HubHead, HubPanel } from "../community/Hub.tsx";
import { useBrowse } from "./data.ts";
import { PageSkeleton } from "../../components/Skeleton.tsx";
import { MarketGate } from "./Gate.tsx";
import { ListingCard } from "./ListingCard.tsx";
import { marketSearch, searchHasWords, sportName, type MarketMe, type MarketSearch } from "./logic.ts";
import { useMarketT } from "./words.ts";
import type { MarketKey } from "@luvallplay/i18n/market";

export default function BrowseScreen() {
  return (
    <MarketGate need="access" skeleton={<PageSkeleton />}>
      {(me) => <Browse me={me} />}
    </MarketGate>
  );
}

function Browse({ me }: { me: MarketMe }) {
  const { t, lang } = useMarketT();
  const search = marketSearch(useSearch({ strict: false }) as Record<string, unknown>);
  const navigate = useNavigate();
  const searchId = useId();
  const [text, setText] = useState(search.q ?? "");
  useEffect(() => setText(search.q ?? ""), [search.q]);
  const shortOnly = !!search.q && !searchHasWords(search.q);
  const browse = useBrowse(search, !shortOnly);
  const sports = [...new Set(me.clubs.flatMap((c) => c.sports))];
  const joined = me.member !== null && me.rulesCurrent;

  const go = (patch: MarketSearch) => void navigate({ to: "/market", search: { ...search, ...patch }, replace: true });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    go({ q: text.trim() || undefined });
  };

  const listings = browse.data?.pages.flatMap((p) => p.listings) ?? [];
  const category = search.category ? t(`category_${search.category}` as MarketKey) : null;
  const emptyText = search.q
    ? t("browse_empty_search", { text: search.q })
    : category
      ? search.sport
        ? t("browse_empty_category_sport", { category, sport: sportName(search.sport, lang) })
        : t("browse_empty_category", { category })
      : search.sport
        ? t("browse_empty", { sport: sportName(search.sport, lang) })
        : t("browse_empty_any");

  return (
    <section className="screen stack market" data-screen="nav_market" data-state={browse.data || shortOnly ? "ready" : browse.isError ? "error" : "loading"}>
      <HubHead tab="marketplace" />
      <HubPanel tab="marketplace">
      {/* The tab's own actions. Search, filters and the grid follow; what else the Marketplace gains goes below this row. */}
      <div className="market-head market-head-tab">
        <div className="actions">
          {joined && <Link to="/market/$id" params={{ id: "mine" }} className="button button-small">{t("my_listings")}</Link>}
          <Link to="/market/$id" params={{ id: "new" }} className="button button-primary button-small">{t("preview_sell")}</Link>
        </div>
      </div>

      <form className="market-search" role="search" onSubmit={submit}>
        <label className="visually-hidden" htmlFor={searchId}>{t("browse_search_label")}</label>
        <input id={searchId} type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={t("browse_search_label")} enterKeyHint="search" maxLength={100} aria-describedby={`${searchId}-hint`} />
        <button type="submit" className="button">{t("browse_search")}</button>
        <span className="visually-hidden" id={`${searchId}-hint`}>{t("browse_search_hint")}</span>
      </form>

      {sports.length > 1 && (
        <div className="club-filter market-filter" role="group" aria-label={t("browse_sport_label")}>
          <button type="button" className="chip-button" aria-pressed={!search.sport} onClick={() => go({ sport: undefined })}>{t("browse_all_sports")}</button>
          {sports.map((s) => (
            <button key={s} type="button" className="chip-button" aria-pressed={search.sport === s} onClick={() => go({ sport: s })}>{sportName(s, lang)}</button>
          ))}
        </div>
      )}
      <div className="club-filter market-filter" role="group" aria-label={t("browse_category_label")}>
        <button type="button" className="chip-button" aria-pressed={!search.category} onClick={() => go({ category: undefined })}>{t("browse_all")}</button>
        {me.categories.map((c) => (
          <button key={c} type="button" className="chip-button" aria-pressed={search.category === c} onClick={() => go({ category: c })}>
            {t(`category_${c}` as Parameters<typeof t>[0])}
          </button>
        ))}
      </div>

      {browse.isError && !browse.data ? (
        <LoadError onRetry={() => void browse.refetch()} />
      ) : !browse.data && !shortOnly ? (
        <>
          <p className="visually-hidden" role="status">{t("loading")}</p>
          <ul className="market-grid" aria-hidden="true">
            {Array.from({ length: 6 }, (_, i) => <li key={i} className="market-tile-skeleton skeleton" />)}
          </ul>
        </>
      ) : listings.length === 0 ? (
        <div className="card stack empty-state" data-testid="market-empty">
          <h2 className="title">{emptyText}</h2>
          {shortOnly && <p className="muted">{t("browse_search_hint")}</p>}
          <div>
            <Link to="/market/$id" params={{ id: "new" }} className="button button-primary">{t("preview_sell")}</Link>
          </div>
        </div>
      ) : (
        <>
          <ul className="market-grid" aria-label={t("browse_grid_label")}>
            {listings.map((l, i) => (
              <li key={l.id}>
                <ListingCard listing={l} t={t} eager={i < 4} />
              </li>
            ))}
          </ul>
          <div className="market-more">
            {browse.hasNextPage ? (
              <button type="button" className="button" disabled={browse.isFetchingNextPage} onClick={() => void browse.fetchNextPage()}>
                {browse.isFetchingNextPage ? t("browse_more_loading") : t("browse_more")}
              </button>
            ) : (
              <p className="muted small">{t("browse_end")}</p>
            )}
          </div>
        </>
      )}
      </HubPanel>
    </section>
  );
}
