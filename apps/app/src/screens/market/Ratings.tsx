// A member's public trade ratings (Marketplace v2): what buyers said about them as a seller, and sellers as a
// buyer. Only ratings that are published (both sides rated, or the 30 days ended) and that no moderator hid.
// - RatingsSummary: the two averages side by side ("As a seller ★ 4.8, 12 ratings"), and how many sales completed.
// - RatingsList: the ratings themselves, newest first (stars, the comment, who wrote it as a first name and an
//   initial, the role, the day), filtered by role, a page at a time; each can be reported ("···").
// - MemberBlock: both, for one member by their Marketplace id (a seller's page in Browse, a Community profile).
// Loading, nothing yet, and a failure each have their own shape; someone who can't be seen reads as "This
// profile isn't available", whatever the reason.
import { useId, useState } from "react";
import { LoadError } from "../../components/LoadError.tsx";
import { OverflowMenu } from "../../components/OverflowMenu.tsx";
import { dayLabel } from "../../lib/format.ts";
import { useMember, useMemberRatings } from "./data.ts";
import type { MarketDialogs } from "./Dialogs.tsx";
import { averageText, localDay, ratingCountText, type MemberRatings, type PublicRating } from "./logic.ts";
import { Stars } from "./Stars.tsx";
import { useMarketT, type MarketT } from "./words.ts";
import "../../styles/market.css";

type Role = "seller" | "buyer";

function SummaryCell({ as, summary, t, lang }: { as: Role; summary: MemberRatings["asSeller"]; t: MarketT; lang: "en" | "vi" }) {
  const average = averageText(summary.average, lang);
  return (
    <div className="ratings-cell" data-as={as} data-count={summary.count}>
      <dt className="muted small">{t(as === "seller" ? "ratings_as_seller" : "ratings_as_buyer")}</dt>
      <dd>
        {average === null || summary.count === 0 ? (
          <span className="muted">{t("ratings_none")}</span>
        ) : (
          <>
            <span className="ratings-average">{average}</span>
            <Stars value={summary.average} size={16} />
            <span className="visually-hidden">{t("stars_of_5", { n: average })}</span>
            <span className="muted small">{ratingCountText(summary.count, t)}</span>
          </>
        )}
      </dd>
    </div>
  );
}

/** The two averages, as a seller and as a buyer, and how many sales completed (it can be more: not everyone rates). */
export function RatingsSummary({ ratings, completed, t, lang }: { ratings: MemberRatings; completed?: { asSeller: number; asBuyer: number }; t: MarketT; lang: "en" | "vi" }) {
  const trades = completed ? completed.asSeller + completed.asBuyer : 0;
  return (
    <div className="stack-tight ratings-summary" data-testid="ratings-summary">
      <dl className="ratings-cells">
        <SummaryCell as="seller" summary={ratings.asSeller} t={t} lang={lang} />
        <SummaryCell as="buyer" summary={ratings.asBuyer} t={t} lang={lang} />
      </dl>
      {completed && trades > 0 && <p className="muted small">{trades === 1 ? t("trades_done_one") : t("trades_done", { n: trades })}</p>}
    </div>
  );
}

/** How many of each star, five down to one, as bars. */
function Distribution({ summary, t }: { summary: MemberRatings["overall"]; t: MarketT }) {
  if (summary.count === 0) return null;
  return (
    <ul className="ratings-bars" aria-label={t("ratings_spread")}>
      {[5, 4, 3, 2, 1].map((n) => {
        const count = summary.distribution[n - 1] ?? 0;
        return (
          <li key={n}>
            <span className="small" aria-hidden="true">{n}</span>
            <span className="ratings-bar" aria-hidden="true"><span style={{ width: `${(count / summary.count) * 100}%` }} /></span>
            <span className="small muted" aria-hidden="true">{count}</span>
            <span className="visually-hidden">{t("ratings_spread_row", { stars: n, n: count })}</span>
          </li>
        );
      })}
    </ul>
  );
}

function RatingItem({ rating, t, locale, onReport }: { rating: PublicRating; t: MarketT; locale: string; onReport?: () => void }) {
  return (
    <li className="rating-item" data-rating={rating.id}>
      <div className="rating-item-head">
        <div className="stack-tight">
          <Stars value={rating.stars} size={16} label={t("stars_of_5", { n: rating.stars })} />
          <p className="muted small">
            {rating.by ?? t("former_member")} · {t(rating.as === "seller" ? "rated_as_seller" : "rated_as_buyer")} · <span className="keep-together">{dayLabel(localDay(rating.at), locale)}</span>
          </p>
        </div>
        {onReport && <OverflowMenu label={t("menu_label")} items={[{ label: t("menu_report_rating"), onSelect: onReport }]} />}
      </div>
      {rating.comment && <p className="rating-comment">{rating.comment}</p>}
    </li>
  );
}

/**
 * A member's ratings, newest first. `summary`, when given, draws the spread of stars above the list.
 * `dialogs` adds "Report rating" to each (left out where the reader can't report: nowhere, today).
 */
export function RatingsList({ publicId, summary, dialogs }: { publicId: string; summary?: MemberRatings; dialogs?: MarketDialogs }) {
  const { t, locale } = useMarketT();
  const titleId = useId();
  const [as, setAs] = useState<Role | undefined>(undefined);
  const ratings = useMemberRatings(publicId, as);
  const list = ratings.data?.pages.flatMap((p) => p.ratings) ?? [];
  const shown = summary ? (as === "seller" ? summary.asSeller : as === "buyer" ? summary.asBuyer : summary.overall) : null;
  return (
    <section className="card stack ratings-list" aria-labelledby={titleId} data-testid="ratings-list" data-state={ratings.data ? "ready" : ratings.isError ? "error" : "loading"}>
      <h2 id={titleId}>{t("ratings_title")}</h2>
      <div className="club-filter market-filter" role="group" aria-label={t("ratings_filter_label")}>
        <button type="button" className="chip-button" aria-pressed={!as} onClick={() => setAs(undefined)}>{t("ratings_all")}</button>
        <button type="button" className="chip-button" aria-pressed={as === "seller"} onClick={() => setAs("seller")}>{t("ratings_as_seller")}</button>
        <button type="button" className="chip-button" aria-pressed={as === "buyer"} onClick={() => setAs("buyer")}>{t("ratings_as_buyer")}</button>
      </div>
      {shown && <Distribution summary={shown} t={t} />}
      {ratings.isError && !ratings.data ? (
        <LoadError compact onRetry={() => void ratings.refetch()} />
      ) : !ratings.data ? (
        <div aria-busy="true">
          <p className="visually-hidden" role="status">{t("loading")}</p>
          <div className="skeleton rating-skeleton" aria-hidden="true" />
        </div>
      ) : list.length === 0 ? (
        <div className="stack-tight" data-testid="ratings-empty">
          <p><strong>{t(as === "seller" ? "ratings_empty_seller" : as === "buyer" ? "ratings_empty_buyer" : "ratings_none")}</strong></p>
          <p className="muted small">{t("ratings_blind")}</p>
        </div>
      ) : (
        <>
          <ul className="rating-items">
            {list.map((r) => (
              <RatingItem
                key={r.id}
                rating={r}
                t={t}
                locale={locale}
                onReport={dialogs ? () => dialogs.report({ type: "trade_rating", id: r.id, title: t("report_rating"), author: null }) : undefined}
              />
            ))}
          </ul>
          {ratings.hasNextPage && (
            <div className="market-more">
              <button type="button" className="button" disabled={ratings.isFetchingNextPage} onClick={() => void ratings.fetchNextPage()}>
                {ratings.isFetchingNextPage ? t("browse_more_loading") : t("browse_more")}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

/** A short line for a profile's head: the member's rating as a seller and as a buyer, or nothing while it loads. */
export function MemberSummary({ publicId }: { publicId: string }) {
  const { t, lang } = useMarketT();
  const titleId = useId();
  const member = useMember(publicId);
  if (!member.data) return null;
  return (
    <section className="card stack-tight" aria-labelledby={titleId} data-testid="member-summary">
      <h2 id={titleId} className="section-title">{t("ratings_market_title")}</h2>
      <RatingsSummary ratings={member.data.ratings} completed={member.data.completedTrades} t={t} lang={lang} />
    </section>
  );
}
