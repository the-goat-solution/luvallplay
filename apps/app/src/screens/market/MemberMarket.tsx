// Another member's Marketplace side, for their Community profile's Listings tab (Marketplace v2): what they have
// for sale now (market.browse with their Marketplace id: exactly what this reader may see), then what people said
// about them after sales (Ratings.tsx; each rating can be reported). The summary of their ratings sits above the
// profile's tabs (MemberSummary). Self-contained: loading has its own shape, nothing for sale says so, a failure
// offers Try again, and a member who can't be seen any more reads as "This profile isn't available".
import { useId } from "react";
import { LoadError } from "../../components/LoadError.tsx";
import { useBrowse, useMember } from "./data.ts";
import { useMarketDialogs } from "./Dialogs.tsx";
import { ListingCard } from "./ListingCard.tsx";
import { RatingsList } from "./Ratings.tsx";
import { useMarketT } from "./words.ts";
import "../../styles/market.css";

export { MemberSummary } from "./Ratings.tsx";

export default function MemberMarket({ publicId, name }: { publicId: string; name: string }) {
  const { t, lang } = useMarketT();
  const titleId = useId();
  const member = useMember(publicId);
  const browse = useBrowse({ seller: publicId });
  const { dialogs, element } = useMarketDialogs();
  const gone = (member.error as { status?: number } | null)?.status === 404;
  if (gone) return <p className="muted" role="status" data-testid="member-missing">{t("seller_missing")}</p>;
  const listings = browse.data?.pages.flatMap((p) => p.listings) ?? [];
  return (
    <div className="stack member-market" data-testid="member-market" data-state={browse.data ? "ready" : browse.isError ? "error" : "loading"}>
      {element}
      <section className="stack-tight" aria-labelledby={titleId}>
        <h2 id={titleId} className="section-title">{browse.data ? t("seller_for_sale_n", { n: listings.length }) : t("seller_for_sale")}</h2>
        {browse.isError && !browse.data ? (
          <LoadError compact onRetry={() => void browse.refetch()} />
        ) : !browse.data ? (
          <div aria-busy="true">
            <p className="visually-hidden" role="status">{t("loading")}</p>
            <ul className="market-grid" aria-hidden="true">
              {Array.from({ length: 2 }, (_, i) => <li key={i} className="market-tile-skeleton skeleton" />)}
            </ul>
          </div>
        ) : listings.length === 0 ? (
          <p className="muted" data-testid="member-no-listings">{t("seller_nothing", { name })}</p>
        ) : (
          <>
            <ul className="market-grid" aria-label={t("seller_listings_of", { name })}>
              {listings.map((l) => (
                <li key={l.id}><ListingCard listing={l} t={t} lang={lang} /></li>
              ))}
            </ul>
            {browse.hasNextPage && (
              <div className="market-more">
                <button type="button" className="button" disabled={browse.isFetchingNextPage} onClick={() => void browse.fetchNextPage()}>
                  {browse.isFetchingNextPage ? t("browse_more_loading") : t("browse_more")}
                </button>
              </div>
            )}
          </>
        )}
      </section>
      <RatingsList publicId={publicId} summary={member.data?.ratings} dialogs={dialogs} />
    </div>
  );
}
