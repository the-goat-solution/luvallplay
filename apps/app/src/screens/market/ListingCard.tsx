// One listing as a tile (Browse's grid, Home's row, a member's listings): the cover photo (with how many photos
// there are, when more than one), then price first, title, town, as the plan orders them; then who sells it in
// short: the seller's rating as a seller ("★ 4.8 (12)", or "No ratings yet") and the ways to get the item, as
// icons. A club's own listing carries the "Club" badge. After a search, the words found in the title and the
// town are marked, and a match in the description alone says so. The whole tile is one link, 44px and more.
import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Icon } from "../../components/Icon.tsx";
import { DeliveryIcons } from "./Delivery.tsx";
import { priceText, safePhoto, searchHighlights, type Card, type SearchEcho } from "./logic.ts";
import { RatingLine } from "./Stars.tsx";
import type { MarketT } from "./words.ts";

export { safePhoto };

/** A text with the searched words marked. */
export function Marked({ text, search }: { text: string; search: SearchEcho | undefined }): ReactNode {
  const ranges = searchHighlights(text, search);
  if (ranges.length === 0) return text;
  const out: ReactNode[] = [];
  let at = 0;
  for (const [start, end] of ranges) {
    if (start > at) out.push(text.slice(at, start));
    out.push(<mark key={start}>{text.slice(start, end)}</mark>);
    at = end;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}

export function ListingCard({ listing, t, lang = "en", eager = false, search, brief = false }: { listing: Card; t: MarketT; lang?: "en" | "vi"; eager?: boolean; search?: SearchEcho; /** Home's row: the photo, price, title and town only. */ brief?: boolean }) {
  const photo = safePhoto(listing.cover?.url ?? listing.photoUrl);
  const count = listing.photoCount ?? 0;
  const place = listing.club ? listing.club.name : listing.city;
  const inDescription = !!search && !!listing.matched && listing.matched.includes("description") && !listing.matched.includes("title") && !listing.matched.includes("city");
  return (
    <Link to="/market/$id" params={{ id: String(listing.id) }} className="market-tile" data-listing={listing.id}>
      <span className="market-photo">
        {photo ? <img src={photo} alt="" loading={eager ? "eager" : "lazy"} decoding="async" /> : <Icon name="image" size={28} />}
        {listing.club && <span className="market-club-badge">{t("club_badge")}</span>}
        {count > 1 && (
          <span className="market-photo-count">
            <Icon name="image" size={12} />
            <span aria-hidden="true">{count}</span>
            <span className="visually-hidden">{t("photos_n", { n: count })}</span>
          </span>
        )}
      </span>
      <span className="market-price">{priceText(listing.priceMinor, listing.currency, t)}</span>
      <span className="market-title"><Marked text={listing.title} search={search} /></span>
      {place && <span className="muted small market-place">{listing.club ? place : <Marked text={place} search={search} />}</span>}
      {inDescription && <span className="muted small market-found">{t("search_in_description")}</span>}
      {!brief && (
        <span className="market-tile-foot">
          {listing.seller ? <RatingLine rating={listing.seller.rating} t={t} lang={lang} /> : <span />}
          <DeliveryIcons options={listing.deliveryOptions} t={t} />
        </span>
      )}
    </Link>
  );
}
