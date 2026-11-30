// One listing as a tile (Browse's grid, Home's row): the cover photo, then
// price first, title, town, as the plan orders them. A club's own listing
// carries the "Club" badge; a player's doesn't name the seller here (that is
// the listing's page). The whole tile is one link, 44px and more.
import { Link } from "@tanstack/react-router";
import { Icon } from "../../components/Icon.tsx";
import { priceText, type Card } from "./logic.ts";
import type { MarketT } from "./words.ts";

/** A photo address only when it is https (the store's are): anything else shows the placeholder. */
export function safePhoto(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

export function ListingCard({ listing, t, eager = false }: { listing: Card; t: MarketT; eager?: boolean }) {
  const photo = safePhoto(listing.photoUrl);
  return (
    <Link to="/market/$id" params={{ id: String(listing.id) }} className="market-tile" data-listing={listing.id}>
      <span className="market-photo">
        {photo ? <img src={photo} alt="" loading={eager ? "eager" : "lazy"} decoding="async" /> : <Icon name="image" size={28} />}
        {listing.club && <span className="market-club-badge">{t("club_badge")}</span>}
      </span>
      <span className="market-price">{priceText(listing.priceMinor, listing.currency, t)}</span>
      <span className="market-title">{listing.title}</span>
      {(listing.city || listing.club) && <span className="muted small market-place">{listing.club ? listing.club.name : listing.city}</span>}
    </Link>
  );
}
