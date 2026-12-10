// The Marketplace (/market), Community's Marketplace tab (screens/community/Hub.tsx
// draws the title, the person's picture and the tabs): listings in the person's Marketplace clubs,
// newest first, as a grid of photo tiles (two columns on a phone, more with
// room). Above it: ONE search field (an item's name, a price or a place, typed together: "yonex hamilton under
// 100"; the server reads which is which and says so, and this screen says it back), and the sport and category
// filters as rows of chips that scroll sideways. Typing searches by itself after a short pause (Enter at once),
// the ✕ clears it, and the list before stays on screen, dimmed, while the next loads. Search and filters live in
// the address, so Back and a shared link keep them. With ?seller=<Marketplace id>: one member's listings, under
// their name, their ratings and what people said about them (Ratings.tsx). Empty, it says what was searched,
// and offers what helps: clearing the search or the filters, or listing something.
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { LoadError } from "../../components/LoadError.tsx";
import { HubHead, HubPanel } from "../community/Hub.tsx";
import { Icon } from "../../components/Icon.tsx";
import { useBrowse, useDebounced, useMember } from "./data.ts";
import { useMarketDialogs, type MarketDialogs } from "./Dialogs.tsx";
import { RatingsList, RatingsSummary } from "./Ratings.tsx";
import { PageSkeleton } from "../../components/Skeleton.tsx";
import { MarketGate } from "./Gate.tsx";
import { ListingCard } from "./ListingCard.tsx";
import { marketSearch, searchHasWords, searchPriceText, sportName, type MarketMe, type MarketSearch } from "./logic.ts";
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
  const input = useRef<HTMLInputElement>(null);
  const { dialogs, element } = useMarketDialogs();
  // What this field last put in the address: a change of the address that isn't its own (Back, a link) fills the field.
  const pushed = useRef(search.q ?? "");
  useEffect(() => {
    if ((search.q ?? "") === pushed.current) return;
    pushed.current = search.q ?? "";
    setText(search.q ?? "");
  }, [search.q]);
  const shortOnly = !!search.q && !searchHasWords(search.q);
  const browse = useBrowse(search, !shortOnly);
  const sports = [...new Set(me.clubs.flatMap((c) => c.sports))];
  const joined = me.member !== null && me.rulesCurrent;
  const max = me.limits.search ?? 100;

  const go = (patch: MarketSearch) => void navigate({ to: "/market", search: { ...search, ...patch }, replace: true, resetScroll: false });
  const searchFor = (value: string) => {
    const q = value.trim().slice(0, max);
    if (q === pushed.current) return;
    pushed.current = q;
    go({ q: q || undefined });
  };
  // Typing searches after a pause (clearing the field, at once); Enter searches now and puts the keyboard away.
  const settled = useDebounced(text);
  useEffect(() => searchFor(settled), [settled]); // eslint-disable-line react-hooks/exhaustive-deps
  const submit = (e: FormEvent) => {
    e.preventDefault();
    searchFor(text);
    input.current?.blur();
  };
  const clear = () => {
    setText("");
    searchFor("");
    input.current?.focus();
  };

  const listings = browse.data?.pages.flatMap((p) => p.listings) ?? [];
  const category = search.category ? t(`category_${search.category}` as MarketKey) : null;
  // What the server read the text as (a price asked for is said back in words: "Under 100").
  const echo = search.q && !browse.isPlaceholderData ? (browse.data?.pages[0]?.search ?? null) : null;
  const priceSaid = searchPriceText(echo?.price, t);
  const filtered = !!search.sport || !!search.category;
  const waiting = !!search.q && !shortOnly && (browse.isPlaceholderData || (browse.isFetching && !browse.isFetchingNextPage && !browse.data));
  const emptyText = search.q
    ? t("search_none", { text: search.q })
    : search.seller
      ? t("seller_no_listings")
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

      {element}
      {search.seller && <SellerHead publicId={search.seller} dialogs={dialogs} onAll={() => go({ seller: undefined })} />}

      <form className="market-search" role="search" onSubmit={submit} data-testid="market-search">
        <label className="visually-hidden" htmlFor={searchId}>{t("browse_search_label")}</label>
        <span className="market-search-box">
          <Icon name="search" size={20} className="market-search-icon" />
          <input
            ref={input}
            id={searchId}
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={t("search_placeholder")}
            enterKeyHint="search"
            inputMode="search"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            maxLength={max}
            aria-describedby={`${searchId}-hint`}
          />
          {text !== "" && (
            <button type="button" className="icon-button market-search-clear" onClick={clear} aria-label={t("search_clear")} data-testid="market-search-clear">
              <Icon name="close" size={18} />
            </button>
          )}
        </span>
        <span className="visually-hidden" id={`${searchId}-hint`}>{t("search_hint")}</span>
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

      {/* What was searched, said back (and read aloud when the answer comes). */}
      <p className="small market-search-said" role="status" data-testid="market-search-said">
        {search.q && !shortOnly && browse.data && !waiting && listings.length > 0 && (
          <>
            {t("search_showing", { text: search.q })}
            {priceSaid && <span className="tag tag-quiet market-search-price">{priceSaid}</span>}
          </>
        )}
        {waiting && <span className="muted">{t("search_loading")}</span>}
      </p>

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
          {search.q ? (
            <>
              <p className="muted">
                {shortOnly ? t("browse_search_hint") : priceSaid ? t("search_none_price", { price: priceSaid }) : t("search_none_body")}
                {filtered && !shortOnly ? ` ${t("search_none_filters")}` : ""}
              </p>
              <div className="actions actions-center">
                <button type="button" className="button button-primary" onClick={clear} data-testid="market-empty-clear">{t("search_clear")}</button>
                {filtered && <button type="button" className="button" onClick={() => go({ sport: undefined, category: undefined })}>{t("search_all_filters")}</button>}
              </div>
            </>
          ) : search.seller ? (
            <div>
              <button type="button" className="button button-primary" onClick={() => go({ seller: undefined })}>{t("seller_all_listings")}</button>
            </div>
          ) : (
            <div>
              <Link to="/market/$id" params={{ id: "new" }} className="button button-primary">{t("preview_sell")}</Link>
            </div>
          )}
        </div>
      ) : (
        <>
          <ul className="market-grid" aria-label={t("browse_grid_label")} aria-busy={waiting || undefined} data-waiting={waiting || undefined}>
            {listings.map((l, i) => (
              <li key={l.id}>
                <ListingCard listing={l} t={t} lang={lang} eager={i < 4} search={echo} />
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

/**
 * One member's listings (?seller=): who they are, their ratings as a seller and as a buyer, what people said
 * (opened on demand), and the way back to everything. Someone who can't be seen (blocked, suspended, another
 * club's, a made-up id) reads the same: "This profile isn't available."
 */
function SellerHead({ publicId, dialogs, onAll }: { publicId: string; dialogs: MarketDialogs; onAll: () => void }) {
  const { t, lang, locale } = useMarketT();
  const member = useMember(publicId);
  const [open, setOpen] = useState(false);
  const listId = useId();
  const gone = (member.error as { status?: number } | null)?.status === 404;
  const all = (
    <button type="button" className="button button-small" onClick={onAll} data-testid="seller-all">{t("seller_all_listings")}</button>
  );
  if (gone) {
    return (
      <div className="card stack-tight seller-head" data-testid="seller-head" data-state="missing">
        <p role="status"><strong>{t("seller_missing")}</strong></p>
        <div>{all}</div>
      </div>
    );
  }
  if (member.isError && !member.data) return <LoadError compact onRetry={() => void member.refetch()} />;
  if (!member.data) return <div className="skeleton seller-head-skeleton" aria-hidden="true" />;
  const m = member.data;
  const count = m.ratings.overall.count;
  const joined = new Date(m.member.joinedAt).toLocaleDateString(locale, { month: "long", year: "numeric" });
  return (
    <>
      <div className="card card-pop stack seller-head" data-testid="seller-head" data-state="ready">
        <div className="card-head">
          <div className="stack-tight">
            <h2 className="seller-head-name">{t("seller_listings_of", { name: m.member.displayName })}</h2>
            <p className="muted small">{t("seller_since", { date: joined })}</p>
          </div>
          {all}
        </div>
        <RatingsSummary ratings={m.ratings} completed={m.completedTrades} t={t} lang={lang} />
        {count > 0 && (
          <div>
            <button type="button" className="button button-quiet button-small seller-head-more" aria-expanded={open} aria-controls={listId} onClick={() => setOpen(!open)} data-testid="seller-ratings-toggle">
              {open ? t("ratings_hide") : t("ratings_show", { n: count })}
              <Icon name="chevronDown" size={18} className={open ? "turned" : undefined} />
            </button>
          </div>
        )}
      </div>
      <div id={listId} hidden={!open}>{open && <RatingsList publicId={publicId} summary={m.ratings} dialogs={dialogs} />}</div>
    </>
  );
}
